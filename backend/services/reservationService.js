const mongoose = require("mongoose");
const { supportsTransactions } = require("../config/db");
const defaultModels = require("../models");
const { cacheService } = require("./cacheService");

class ReservationError extends Error {
  constructor(message, statusCode = 400, code = "RESERVATION_ERROR", details = null) {
    super(message);
    this.name = "ReservationError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function invalidateCatalogCache() {
  cacheService.invalidatePrefix("drops:");
  cacheService.invalidatePrefix("products:");
}

function aggregateCartItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new ReservationError("Cart items are required", 400, "EMPTY_CART");
  }

  const byProductId = new Map();
  for (const item of rawItems) {
    const productId = String(item.productId || item._id || "").trim();
    const qty = Number(item.qty ?? item.quantity ?? 1);
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      throw new ReservationError("Invalid productId in cart", 400, "INVALID_PRODUCT_ID");
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new ReservationError(
        "Item quantity must be an integer between 1 and 20",
        400,
        "INVALID_QUANTITY"
      );
    }
    byProductId.set(productId, (byProductId.get(productId) || 0) + qty);
  }

  return Array.from(byProductId.entries()).map(([productId, qty]) => ({
    productId,
    qty,
  }));
}

/**
 * Releases expired active reservations back to Product.availableStock atomically.
 * Claims status transition ("active" -> "expired") before restoring stock so concurrent
 * sweepers or release requests can never double-increment availableStock.
 */
async function expireStaleReservations({
  now = new Date(),
  productIds = null,
  models = defaultModels,
} = {}) {
  const { InventoryReservation, Product, Order, StockAuditLog } = models;
  const query = {
    status: "active",
    expiresAt: { $lte: now },
  };
  if (Array.isArray(productIds) && productIds.length > 0) {
    query["items.productId"] = { $in: productIds };
  }

  const candidates = await InventoryReservation.find(query).select("_id").lean();
  if (!candidates.length) {
    return { expiredCount: 0, restoredUnits: 0 };
  }

  let expiredCount = 0;
  let restoredUnits = 0;

  for (const candidate of candidates) {
    const claimed = await InventoryReservation.findOneAndUpdate(
      { _id: candidate._id, status: "active", expiresAt: { $lte: now } },
      { $set: { status: "expired", releasedAt: now } },
      { new: true }
    );
    if (!claimed) continue;

    expiredCount += 1;
    for (const item of claimed.items) {
      const updatedProduct = await Product.findOneAndUpdate(
        { _id: item.productId, reservedStock: { $gte: item.qty } },
        { $inc: { reservedStock: -item.qty, availableStock: item.qty } },
        { new: true }
      );
      if (updatedProduct) {
        if (updatedProduct.status === "sold_out" && updatedProduct.availableStock > 0) {
          await Product.updateOne(
            { _id: updatedProduct._id, status: "sold_out" },
            { $set: { status: "active" } }
          );
        }
        restoredUnits += item.qty;
        await StockAuditLog.create({
          productId: updatedProduct._id,
          artisanId: updatedProduct.artisanId,
          dropId: updatedProduct.dropId,
          actorRole: "system",
          previousStock: updatedProduct.availableStock - item.qty,
          newStock: updatedProduct.availableStock,
          reason: `Checkout hold ${claimed.reservationToken} expired`,
          status: "applied",
        });
      }
    }

    await Order.updateMany(
      { reservationId: claimed._id, status: "pending_payment" },
      { $set: { status: "expired" } }
    );
  }

  if (expiredCount > 0) {
    invalidateCatalogCache();
  }

  return { expiredCount, restoredUnits };
}

/**
 * Atomically reserves stock across items using MongoDB transactions when supported,
 * or sequential atomic conditional updates with compensating rollbacks on standalone Mongo.
 */
async function acquireStockForItems({
  normalizedItems,
  dropId,
  models = defaultModels,
  useTransaction = null,
}) {
  const { Product } = models;
  const shouldUseTx =
    useTransaction !== null ? useTransaction : await supportsTransactions();

  if (shouldUseTx) {
    const session = await mongoose.startSession();
    try {
      let reservedProducts = [];
      await session.withTransaction(async () => {
        reservedProducts = [];
        for (const item of normalizedItems) {
          const updated = await Product.findOneAndUpdate(
            {
              _id: item.productId,
              dropId,
              status: "active",
              availableStock: { $gte: item.qty },
            },
            {
              $inc: { availableStock: -item.qty, reservedStock: item.qty },
            },
            { new: true, session }
          );
          if (!updated) {
            const currentDoc = await Product.findById(item.productId).select("availableStock status").lean();
            throw new ReservationError(
              "One or more items just sold out or exceed updated available stock.",
              409,
              "INSUFFICIENT_STOCK",
              {
                failedProductId: item.productId,
                requestedQty: item.qty,
                availableStock: currentDoc?.availableStock ?? 0,
              }
            );
          }
          reservedProducts.push({ product: updated, qty: item.qty });
        }
      });
      return { reservedProducts, sessionUsed: true };
    } finally {
      await session.endSession();
    }
  }

  // Fallback for standalone MongoDB or atomic-CAS test adapters: sequential conditional
  // updates with guaranteed compensating rollback if any item fails to reserve.
  const acquired = [];
  try {
    for (const item of normalizedItems) {
      const updated = await Product.findOneAndUpdate(
        {
          _id: item.productId,
          dropId,
          status: "active",
          availableStock: { $gte: item.qty },
        },
        {
          $inc: { availableStock: -item.qty, reservedStock: item.qty },
        },
        { new: true }
      );
      if (!updated) {
        const currentDoc = await Product.findById(item.productId).select("availableStock status").lean();
        throw new ReservationError(
          "One or more items just sold out or exceed updated available stock.",
          409,
          "INSUFFICIENT_STOCK",
          {
            failedProductId: item.productId,
            requestedQty: item.qty,
            availableStock: currentDoc?.availableStock ?? 0,
          }
        );
      }
      acquired.push({ product: updated, qty: item.qty });
    }
    return { reservedProducts: acquired, sessionUsed: false };
  } catch (err) {
    for (const entry of acquired) {
      await Product.findOneAndUpdate(
        { _id: entry.product._id, reservedStock: { $gte: entry.qty } },
        { $inc: { availableStock: entry.qty, reservedStock: -entry.qty } },
        { new: true }
      );
    }
    throw err;
  }
}

async function reserveCheckoutInventory({
  items,
  dropId,
  userId = null,
  customerEmail = "",
  now = new Date(),
  ttlMs = defaultModels.InventoryReservation.RESERVATION_TTL_MS || 10 * 60 * 1000,
  models = defaultModels,
  useTransaction = null,
}) {
  const { Drop, Product, InventoryReservation } = models;
  const normalizedItems = aggregateCartItems(items);
  const productIds = normalizedItems.map((i) => i.productId);

  // Free any expired holds on these products right before checking live availability
  await expireStaleReservations({ now, productIds, models });

  // Resolve drop either explicitly or from the first product
  let targetDropId = dropId;
  const productDocs = await Product.find({ _id: { $in: productIds } }).lean();
  if (productDocs.length !== normalizedItems.length) {
    throw new ReservationError("One or more products no longer exist", 404, "PRODUCT_NOT_FOUND");
  }

  const dropIdsInCart = new Set(productDocs.map((p) => String(p.dropId)));
  if (dropIdsInCart.size > 1) {
    throw new ReservationError(
      "All items in a checkout must belong to the same weekend drop",
      400,
      "MIXED_DROPS_NOT_ALLOWED"
    );
  }
  targetDropId = targetDropId || String(productDocs[0].dropId);

  let drop = await Drop.findById(targetDropId).lean();
  if (!drop) {
    throw new ReservationError("Drop not found", 404, "DROP_NOT_FOUND");
  }
  const startsAt = new Date(drop.startsAt);
  const endsAt = new Date(drop.endsAt);

  // Auto-open preview drops once the scheduled release time arrives
  if (drop.status === "preview" && now >= startsAt && now <= endsAt) {
    const promoted = await Drop.findOneAndUpdate(
      { _id: drop._id, status: "preview" },
      { $set: { status: "live" } },
      { new: true }
    );
    if (promoted) {
      drop = promoted;
      invalidateCatalogCache();
    }
  }

  if (drop.status !== "live" || now < startsAt || now > endsAt) {
    throw new ReservationError(
      drop.status === "preview" || now < startsAt
        ? "This drop has not opened yet. Check back Saturday at 19:00."
        : "This drop is no longer open for checkout.",
      409,
      "DROP_NOT_LIVE",
      { dropStatus: drop.status, startsAt: drop.startsAt }
    );
  }

  const { reservedProducts } = await acquireStockForItems({
    normalizedItems,
    dropId: drop._id,
    models,
    useTransaction,
  });

  const expiresAt = new Date(now.getTime() + ttlMs);
  const reservationItems = reservedProducts.map(({ product, qty }) => ({
    productId: product._id,
    qty,
    unitPrice: product.price,
  }));

  try {
    const reservation = await InventoryReservation.create({
      userId: userId || undefined,
      customerEmail: (customerEmail || "").toLowerCase().trim(),
      dropId: drop._id,
      items: reservationItems,
      status: "active",
      expiresAt,
    });

    invalidateCatalogCache();

    return {
      reservation,
      drop,
      reservedProducts,
    };
  } catch (err) {
    // Roll back acquired stock if creating the reservation document failed
    for (const entry of reservedProducts) {
      await Product.findOneAndUpdate(
        { _id: entry.product._id, reservedStock: { $gte: entry.qty } },
        { $inc: { availableStock: entry.qty, reservedStock: -entry.qty } }
      );
    }
    throw err;
  }
}

async function releaseReservation({
  reservationToken,
  now = new Date(),
  models = defaultModels,
}) {
  const { InventoryReservation, Product, Order } = models;
  if (!reservationToken) {
    throw new ReservationError("reservationToken is required", 400, "MISSING_TOKEN");
  }

  const claimed = await InventoryReservation.findOneAndUpdate(
    { reservationToken, status: "active" },
    { $set: { status: "released", releasedAt: now } },
    { new: true }
  );

  if (!claimed) {
    const existing = await InventoryReservation.findOne({ reservationToken }).lean();
    if (!existing) {
      throw new ReservationError("Reservation not found", 404, "NOT_FOUND");
    }
    return { released: false, alreadyClosed: true, reservation: existing };
  }

  for (const item of claimed.items) {
    const updated = await Product.findOneAndUpdate(
      { _id: item.productId, reservedStock: { $gte: item.qty } },
      { $inc: { reservedStock: -item.qty, availableStock: item.qty } },
      { new: true }
    );
    if (updated && updated.status === "sold_out" && updated.availableStock > 0) {
      await Product.updateOne(
        { _id: updated._id, status: "sold_out" },
        { $set: { status: "active" } }
      );
    }
  }

  await Order.updateMany(
    { reservationId: claimed._id, status: "pending_payment" },
    { $set: { status: "expired" } }
  );

  invalidateCatalogCache();

  return { released: true, alreadyClosed: false, reservation: claimed };
}

module.exports = {
  ReservationError,
  aggregateCartItems,
  expireStaleReservations,
  reserveCheckoutInventory,
  releaseReservation,
  invalidateCatalogCache,
};
