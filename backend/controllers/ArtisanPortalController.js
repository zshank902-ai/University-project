const defaultModels = require("../models");
const { invalidateCatalogCache } = require("../services/reservationService");
const { SETTLED_ORDER_STATUSES } = require("../services/accountingService");

function resolveScopedArtisanId(req) {
  if (req.user.role === "admin" && req.query.artisanId) {
    return req.query.artisanId;
  }
  return req.user.artisanId;
}

function isDropFrozenAt(drop, now = new Date()) {
  if (!drop) return true;
  if (drop.status === "live" || drop.status === "closed") return true;
  return drop.freezeAt ? now >= new Date(drop.freezeAt) : false;
}

async function getArtisanDashboard(req, res, models = defaultModels) {
  try {
    const artisanId = resolveScopedArtisanId(req);
    if (!artisanId) {
      return res.status(403).json({ success: false, message: "No artisan studio linked to account" });
    }

    const { Artisan, Drop, Product, Order, StockAuditLog } = models;
    const [artisan, drops, products, orders, auditLogs] = await Promise.all([
      Artisan.findById(artisanId).lean(),
      Drop.find({}).sort({ startsAt: -1 }).lean(),
      Product.find({ artisanId }).select("-__v").sort({ createdAt: -1 }).lean(),
      Order.find({
        "items.artisanId": artisanId,
        status: { $in: SETTLED_ORDER_STATUSES },
      })
        .sort({ createdAt: -1 })
        .lean(),
      StockAuditLog.find({ artisanId })
        .populate("productId", "title slug")
        .sort({ createdAt: -1 })
        .limit(40)
        .lean(),
    ]);

    if (!artisan) {
      return res.status(404).json({ success: false, message: "Artisan studio not found" });
    }

    const now = new Date();
    const dropMap = new Map(
      drops.map((d) => [
        String(d._id),
        { ...d, stockFrozen: isDropFrozenAt(d, now) },
      ])
    );

    const enrichedProducts = products.map((p) => ({
      ...p,
      drop: dropMap.get(String(p.dropId)) || null,
    }));

    let totalUnitsSold = 0;
    let totalPayoutEarned = 0;
    for (const order of orders) {
      const gross = (order.subtotal || 0) + (order.shippingFee || 0);
      const ratio = gross > 0 ? Math.max(0, (gross - (order.refundedAmount || 0)) / gross) : 0;
      for (const item of order.items || []) {
        if (String(item.artisanId) === String(artisanId)) {
          if (ratio > 0) totalUnitsSold += item.qty || 0;
          totalPayoutEarned += (item.artisanPayoutAmount || 0) * ratio;
        }
      }
    }

    return res.status(200).json({
      success: true,
      serverNow: now.toISOString(),
      artisan,
      drops: Array.from(dropMap.values()),
      products: enrichedProducts,
      auditLogs,
      payoutSummary: {
        totalUnitsSold,
        totalPayoutEarned: Number(totalPayoutEarned.toFixed(2)),
      },
    });
  } catch (error) {
    console.error("getArtisanDashboard error:", error);
    return res.status(500).json({ success: false, message: "Failed to load artisan dashboard" });
  }
}

async function updateArtisanStock(req, res, models = defaultModels) {
  try {
    const artisanId = resolveScopedArtisanId(req);
    const { productId } = req.params;
    const { newTotalStock, reason = "Studio stock update" } = req.body;
    const nextStock = Number(newTotalStock);

    if (!Number.isInteger(nextStock) || nextStock < 0) {
      return res.status(400).json({
        success: false,
        message: "newTotalStock must be a non-negative integer",
      });
    }

    const { Product, Drop, StockAuditLog } = models;
    const product = await Product.findOne({ _id: productId, artisanId });
    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found in your artisan catalog",
      });
    }

    if (product.isOneOfAKind && nextStock > 1) {
      return res.status(400).json({
        success: false,
        message: "One-of-a-kind pieces cannot exceed stock of 1",
      });
    }

    if (nextStock < (product.reservedStock || 0)) {
      return res.status(409).json({
        success: false,
        message: `Cannot reduce total stock below ${product.reservedStock} currently reserved in active checkouts`,
      });
    }

    const drop = await Drop.findById(product.dropId);
    const now = new Date();
    const frozen = isDropFrozenAt(drop, now);

    if (frozen) {
      const pendingRequest = await StockAuditLog.create({
        productId: product._id,
        artisanId: product.artisanId,
        dropId: product.dropId,
        actorId: req.user._id,
        actorRole: "artisan",
        previousStock: product.totalStock,
        newStock: nextStock,
        reason: `${reason} (submitted during drop freeze window)`,
        status: "pending_approval",
      });

      return res.status(202).json({
        success: true,
        pendingApproval: true,
        message:
          "Drop is frozen or live. Stock change request submitted for owner approval.",
        auditLog: pendingRequest,
      });
    }

    const previousTotal = product.totalStock;
    const newAvailable = nextStock - (product.reservedStock || 0);
    const nextStatus =
      newAvailable === 0 && (product.reservedStock || 0) === 0
        ? "sold_out"
        : product.status === "sold_out" && newAvailable > 0
        ? "active"
        : product.status;

    const updatedProduct = await Product.findOneAndUpdate(
      { _id: product._id, artisanId, reservedStock: { $lte: nextStock } },
      {
        $set: {
          totalStock: nextStock,
          availableStock: newAvailable,
          status: nextStatus,
        },
      },
      { new: true }
    );

    const auditLog = await StockAuditLog.create({
      productId: product._id,
      artisanId: product.artisanId,
      dropId: product.dropId,
      actorId: req.user._id,
      actorRole: "artisan",
      previousStock: previousTotal,
      newStock: nextStock,
      reason,
      status: "applied",
    });

    invalidateCatalogCache();

    return res.status(200).json({
      success: true,
      pendingApproval: false,
      message: "Stock updated cleanly",
      product: updatedProduct,
      auditLog,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to update artisan stock" });
  }
}

async function createArtisanProduct(req, res, models = defaultModels) {
  try {
    const artisanId = resolveScopedArtisanId(req);
    const {
      title,
      dropId,
      category,
      description,
      price,
      totalStock,
      isOneOfAKind = false,
      dimensions = "",
      materials = "",
      careInstructions = "",
      imageUrl = "",
    } = req.body;

    if (!title || !dropId || !category || !description || price === undefined || totalStock === undefined) {
      return res.status(400).json({
        success: false,
        message: "title, dropId, category, description, price, and totalStock are required",
      });
    }

    const { Drop, Product, StockAuditLog } = models;
    const drop = await Drop.findById(dropId);
    if (!drop) {
      return res.status(404).json({ success: false, message: "Target drop not found" });
    }
    if (isDropFrozenAt(drop)) {
      return res.status(409).json({
        success: false,
        message: "Target drop is frozen or closed; ask the owner to add late pieces.",
      });
    }

    const stockNum = Number(totalStock);
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString(36)}`;
    const product = await Product.create({
      title,
      slug,
      artisanId,
      dropId: drop._id,
      category,
      description,
      dimensions,
      materials,
      careInstructions,
      price: Number(price),
      totalStock: stockNum,
      availableStock: stockNum,
      reservedStock: 0,
      isOneOfAKind: Boolean(isOneOfAKind),
      images: imageUrl
        ? [{ url: imageUrl, alt: title }]
        : [{ url: category === "ceramics" ? "/craft/ceramic-bowl.svg" : "/craft/textile-runner.svg", alt: title }],
      status: stockNum > 0 ? "active" : "draft",
    });

    await StockAuditLog.create({
      productId: product._id,
      artisanId,
      dropId: drop._id,
      actorId: req.user._id,
      actorRole: "artisan",
      previousStock: 0,
      newStock: stockNum,
      reason: "Initial submission by artisan studio",
      status: "applied",
    });

    invalidateCatalogCache();

    return res.status(201).json({
      success: true,
      product,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to submit artisan piece" });
  }
}

module.exports = {
  isDropFrozenAt,
  getArtisanDashboard,
  updateArtisanStock,
  createArtisanProduct,
};
