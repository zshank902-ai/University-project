const defaultModels = require("../models");

/**
 * Lookup order confirmation & fulfillment timeline via orderNumber + lookupToken
 * (or authenticated owner / admin session).
 */
const lookupOrderStatus = async (req, res) => {
  try {
    const { Order } = req.models || defaultModels;
    const { orderNumber } = req.params;
    const token = req.query.token || req.headers["x-order-token"];

    const order = await Order.findOne({ orderNumber })
      .populate("dropId", "dropNumber title slug startsAt timezone")
      .populate("items.artisanId", "name slug location")
      .populate("items.productId", "slug images category")
      .lean();

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const isOwner =
      req.user?._id && order.userId && String(order.userId) === String(req.user._id);
    const isAdmin = req.user?.role === "admin" || req.user?.isAdmin;
    const hasValidToken = Boolean(token && token === order.lookupToken);

    if (!isOwner && !isAdmin && !hasValidToken) {
      return res.status(403).json({
        success: false,
        message: "Valid order lookup token or matching customer account is required",
      });
    }

    const { lookupToken, idempotencyKey, ...safeOrder } = order;
    return res.status(200).json({
      success: true,
      order: {
        ...safeOrder,
        lookupToken: isOwner || hasValidToken ? lookupToken : undefined,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to load order status" });
  }
};

const getUserOrder = async (req, res) => {
  try {
    const { Order } = req.models || defaultModels;
    const userId = req.user._id;
    const email = (req.user.email || "").toLowerCase();

    const filter = email
      ? { $or: [{ userId }, { customerEmail: email }] }
      : { userId };

    const orders = await Order.find(filter)
      .populate("dropId", "dropNumber title slug startsAt")
      .populate("items.artisanId", "name slug")
      .populate("items.productId", "slug images")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      orders,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch customer orders" });
  }
};

module.exports = {
  lookupOrderStatus,
  getUserOrder,
};
