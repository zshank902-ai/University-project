const defaultModels = require("../models");
const {
  ReservationError,
  reserveCheckoutInventory,
  releaseReservation,
} = require("../services/reservationService");
const { calculateShippingFee } = require("../services/paymentService");

async function reserveCheckout(req, res) {
  try {
    const models = req.models || defaultModels;
    const { items, dropId, customerEmail } = req.body;
    const userId = req.user?._id || null;
    const effectiveEmail = customerEmail || req.user?.email || "";

    const { reservation, drop, reservedProducts } = await reserveCheckoutInventory({
      items,
      dropId,
      userId,
      customerEmail: effectiveEmail,
      models,
      ...(req.models ? { useTransaction: false } : {}),
    });

    const subtotal = reservedProducts.reduce(
      (sum, entry) => sum + entry.product.price * entry.qty,
      0
    );
    const shippingFee = calculateShippingFee(subtotal);

    return res.status(201).json({
      success: true,
      reservationToken: reservation.reservationToken,
      expiresAt: reservation.expiresAt,
      serverNow: new Date().toISOString(),
      drop: {
        _id: drop._id,
        dropNumber: drop.dropNumber,
        title: drop.title,
        slug: drop.slug,
      },
      items: reservedProducts.map(({ product, qty }) => ({
        productId: product._id,
        slug: product.slug,
        title: product.title,
        price: product.price,
        qty,
        image: product.images?.[0]?.url || "",
      })),
      subtotal,
      shippingFee,
      grossTotal: Number((subtotal + shippingFee).toFixed(2)),
    });
  } catch (error) {
    if (error instanceof ReservationError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
        details: error.details,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to reserve inventory for checkout",
    });
  }
}

async function getReservationStatus(req, res) {
  try {
    const { token } = req.params;
    const { InventoryReservation: ResModel } = req.models || defaultModels;
    const reservation = await ResModel.findOne({ reservationToken: token })
      .populate("items.productId", "title slug price images")
      .lean();

    if (!reservation) {
      return res.status(404).json({ success: false, message: "Reservation not found" });
    }

    const now = new Date();
    const isExpired = reservation.status === "active" && new Date(reservation.expiresAt) <= now;

    return res.status(200).json({
      success: true,
      serverNow: now.toISOString(),
      reservation: {
        reservationToken: reservation.reservationToken,
        status: isExpired ? "expired" : reservation.status,
        expiresAt: reservation.expiresAt,
        dropId: reservation.dropId,
        items: reservation.items,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to inspect reservation" });
  }
}

async function releaseCheckoutReservation(req, res) {
  try {
    const { reservationToken } = req.body;
    const result = await releaseReservation({
      reservationToken,
      models: req.models || defaultModels,
    });
    return res.status(200).json({
      success: true,
      released: result.released,
      alreadyClosed: result.alreadyClosed,
      status: result.reservation.status,
    });
  } catch (error) {
    if (error instanceof ReservationError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({ success: false, message: "Failed to release reservation" });
  }
}

module.exports = {
  reserveCheckout,
  getReservationStatus,
  releaseCheckoutReservation,
};
