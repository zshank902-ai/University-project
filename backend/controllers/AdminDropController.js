const defaultModels = require("../models");
const { invalidateCatalogCache } = require("../services/reservationService");
const {
  SETTLED_ORDER_STATUSES,
  computeDropPnL,
  computeMonthlyReport,
  generateMonthlyAccountantExcel,
} = require("../services/accountingService");

async function attachDropMetrics(drops, OrderModel) {
  const dropIds = drops.map((d) => d._id);
  const orders = await OrderModel.find({
    dropId: { $in: dropIds },
    status: { $in: SETTLED_ORDER_STATUSES },
  })
    .select("dropId netAmount refundedAmount status")
    .lean();

  const metricsByDrop = new Map();
  for (const o of orders) {
    const key = String(o.dropId);
    if (!metricsByDrop.has(key)) {
      metricsByDrop.set(key, { orderCount: 0, netRevenue: 0 });
    }
    const entry = metricsByDrop.get(key);
    entry.orderCount += 1;
    entry.netRevenue = Number((entry.netRevenue + (o.netAmount || 0)).toFixed(2));
  }

  return drops.map((d) => ({
    ...d,
    metrics: metricsByDrop.get(String(d._id)) || { orderCount: 0, netRevenue: 0 },
  }));
}

async function getAdminOverview(req, res, models = defaultModels) {
  try {
    const { Drop, Artisan, Order, InventoryReservation, StockAuditLog } = models;
    const now = new Date();
    const [drops, artisansCount, pendingStockRequests, activeHolds, monthlyReport] = await Promise.all([
      Drop.find({}).sort({ startsAt: -1 }).lean(),
      Artisan.countDocuments({ isActive: true }),
      StockAuditLog.countDocuments({ status: "pending_approval" }),
      InventoryReservation.countDocuments({ status: "active", expiresAt: { $gt: now } }),
      computeMonthlyReport({
        year: now.getUTCFullYear(),
        month: now.getUTCMonth() + 1,
        models,
      }),
    ]);

    const dropsWithMetrics = await attachDropMetrics(drops, Order);

    const recentOrders = await Order.find({})
      .populate("dropId", "dropNumber title")
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    return res.status(200).json({
      success: true,
      serverNow: now.toISOString(),
      stats: {
        artisansCount,
        dropsCount: drops.length,
        pendingStockRequests,
        activeHolds,
        monthlyTotals: monthlyReport.totals,
      },
      drops: dropsWithMetrics,
      recentOrders,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to load admin overview" });
  }
}

async function listAdminDrops(req, res, models = defaultModels) {
  try {
    const { Drop, Order } = models;
    const rawDrops = await Drop.find({}).sort({ startsAt: -1 }).lean();
    const drops = await attachDropMetrics(rawDrops, Order);
    return res.status(200).json({ success: true, drops });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch drops" });
  }
}

async function createDrop(req, res, models = defaultModels) {
  try {
    const { Drop } = models;
    const { dropNumber, title, description = "", startsAt, endsAt, freezeAt, status = "draft", expenses = {} } = req.body;
    if (!dropNumber || !title || !startsAt || !endsAt) {
      return res.status(400).json({
        success: false,
        message: "dropNumber, title, startsAt, and endsAt are required",
      });
    }

    const start = new Date(startsAt);
    const drop = await Drop.create({
      dropNumber: Number(dropNumber),
      title,
      description,
      startsAt: start,
      endsAt: new Date(endsAt),
      freezeAt: freezeAt ? new Date(freezeAt) : new Date(start.getTime() - 2 * 60 * 60 * 1000),
      status,
      expenses,
      createdBy: req.user._id,
    });

    invalidateCatalogCache();
    return res.status(201).json({ success: true, drop });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Failed to create drop" });
  }
}

async function updateDrop(req, res, models = defaultModels) {
  try {
    const { Drop } = models;
    const { dropId } = req.params;
    const allowedFields = ["title", "description", "startsAt", "endsAt", "freezeAt", "status", "expenses"];
    const updates = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    const drop = await Drop.findByIdAndUpdate(dropId, { $set: updates }, { new: true, runValidators: true });
    if (!drop) {
      return res.status(404).json({ success: false, message: "Drop not found" });
    }

    invalidateCatalogCache();
    return res.status(200).json({ success: true, drop });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Failed to update drop" });
  }
}

async function getDropStockMonitor(req, res, models = defaultModels) {
  try {
    const { dropId } = req.params;
    const { Drop, Product, InventoryReservation } = models;
    const [drop, products, activeReservations] = await Promise.all([
      Drop.findById(dropId).lean(),
      Product.find({ dropId })
        .select("-__v")
        .populate("artisanId", "name slug craftType")
        .sort({ createdAt: 1 })
        .lean(),
      InventoryReservation.find({ dropId, status: "active", expiresAt: { $gt: new Date() } })
        .sort({ expiresAt: 1 })
        .lean(),
    ]);

    if (!drop) {
      return res.status(404).json({ success: false, message: "Drop not found" });
    }

    return res.status(200).json({
      success: true,
      drop,
      products,
      activeReservations,
    });
  } catch (error) {
    console.error("getDropStockMonitor error:", error);
    return res.status(500).json({ success: false, message: "Failed to load drop stock monitor" });
  }
}

async function listStockRequests(req, res, models = defaultModels) {
  try {
    const { StockAuditLog } = models;
    const statusFilter = req.query.status;
    const filter = statusFilter ? { status: statusFilter } : {};
    const logs = await StockAuditLog.find(filter)
      .populate("productId", "title slug totalStock availableStock reservedStock")
      .populate("artisanId", "name slug")
      .populate("dropId", "dropNumber title status")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.status(200).json({ success: true, logs });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to load stock audit logs" });
  }
}

async function reviewStockRequest(req, res, models = defaultModels) {
  try {
    const { logId } = req.params;
    const { decision, reviewNotes = "" } = req.body;
    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({ success: false, message: "decision must be approve or reject" });
    }

    const { StockAuditLog, Product } = models;
    const log = await StockAuditLog.findById(logId).lean();
    if (!log) {
      return res.status(404).json({ success: false, message: "Stock request not found" });
    }
    if (log.status !== "pending_approval") {
      return res.status(409).json({ success: false, message: "Stock request already reviewed" });
    }

    if (decision === "reject") {
      const updatedLog = await StockAuditLog.findOneAndUpdate(
        { _id: logId, status: "pending_approval" },
        {
          $set: {
            status: "rejected",
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
            reviewNotes,
          },
        },
        { new: true }
      );
      if (!updatedLog) {
        return res.status(409).json({ success: false, message: "Stock request already reviewed" });
      }
      return res.status(200).json({ success: true, log: updatedLog });
    }

    const product = await Product.findById(log.productId).lean();
    if (!product) {
      return res.status(404).json({ success: false, message: "Product no longer exists" });
    }
    if (log.newStock < (product.reservedStock || 0)) {
      return res.status(409).json({
        success: false,
        message: `Cannot approve stock below active reserved units (${product.reservedStock})`,
      });
    }

    const updatedLog = await StockAuditLog.findOneAndUpdate(
      { _id: logId, status: "pending_approval" },
      {
        $set: {
          status: "applied",
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
          reviewNotes,
        },
      },
      { new: true }
    );
    if (!updatedLog) {
      return res.status(409).json({ success: false, message: "Stock request already reviewed" });
    }

    const newAvailable = log.newStock - (product.reservedStock || 0);
    await Product.updateOne(
      { _id: product._id },
      {
        $set: {
          totalStock: log.newStock,
          availableStock: newAvailable,
          status: newAvailable === 0 && (product.reservedStock || 0) === 0 ? "sold_out" : "active",
        },
      }
    );

    invalidateCatalogCache();
    return res.status(200).json({ success: true, log: updatedLog });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to review stock request" });
  }
}

/**
 * Direct admin stock adjustment before or during a drop without exceeding reserved holds.
 */
async function updateAdminProductStock(req, res, models = defaultModels) {
  try {
    const { Product, StockAuditLog } = models;
    const { productId } = req.params;
    const { newAvailableStock, newTotalStock, reason = "Admin inventory adjustment" } = req.body;

    const product = await Product.findById(productId).lean();
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const reserved = product.reservedStock || 0;
    const soldUnits = Math.max(0, (product.totalStock || 0) - (product.availableStock || 0) - reserved);

    let nextAvailable;
    let nextTotal;

    if (newAvailableStock !== undefined && newAvailableStock !== "") {
      nextAvailable = Number(newAvailableStock);
      if (!Number.isInteger(nextAvailable) || nextAvailable < 0) {
        return res.status(400).json({
          success: false,
          message: "newAvailableStock must be a non-negative integer",
        });
      }
      nextTotal = soldUnits + reserved + nextAvailable;
    } else {
      nextTotal = Number(newTotalStock);
      if (!Number.isInteger(nextTotal) || nextTotal < 0) {
        return res.status(400).json({
          success: false,
          message: "newAvailableStock or newTotalStock must be a non-negative integer",
        });
      }
      if (nextTotal < soldUnits + reserved) {
        return res.status(409).json({
          success: false,
          message: `Cannot lower total stock below ${soldUnits + reserved} (sold + held in checkout)`,
        });
      }
      nextAvailable = nextTotal - soldUnits - reserved;
    }

    if (product.isOneOfAKind && nextTotal > 1) {
      return res.status(400).json({
        success: false,
        message: "One-of-a-kind pieces cannot exceed total stock of 1",
      });
    }

    const nextStatus =
      product.status === "archived"
        ? "archived"
        : nextAvailable === 0 && reserved === 0
        ? "sold_out"
        : "active";

    const updatedProduct = await Product.findOneAndUpdate(
      { _id: product._id, reservedStock: reserved },
      {
        $set: {
          totalStock: nextTotal,
          availableStock: nextAvailable,
          status: nextStatus,
        },
      },
      { new: true }
    );

    if (!updatedProduct) {
      return res.status(409).json({
        success: false,
        message: "Stock changed concurrently in an active checkout; please retry.",
      });
    }

    const auditLog = await StockAuditLog.create({
      productId: product._id,
      artisanId: product.artisanId,
      dropId: product.dropId,
      actorId: req.user._id,
      actorRole: "admin",
      previousStock: product.availableStock,
      newStock: nextAvailable,
      reason,
      status: "applied",
    });

    invalidateCatalogCache();
    return res.status(200).json({
      success: true,
      product: updatedProduct,
      auditLog,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to update product stock" });
  }
}

async function listAdminOrders(req, res, models = defaultModels) {
  try {
    const { Order } = models;
    const { dropId, artisanId, status, search } = req.query;
    const filter = {};
    if (dropId) filter.dropId = dropId;
    if (artisanId) filter["items.artisanId"] = artisanId;
    if (status) filter.status = status;
    if (search) {
      filter.$or = [
        { orderNumber: { $regex: search, $options: "i" } },
        { customerEmail: { $regex: search, $options: "i" } },
      ];
    }

    const orders = await Order.find(filter)
      .populate("dropId", "dropNumber title")
      .populate("items.artisanId", "name slug")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    return res.status(200).json({ success: true, orders });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch orders" });
  }
}

async function updateAdminOrderStatus(req, res, models = defaultModels) {
  try {
    const { Order } = models;
    const { orderId } = req.params;
    const { status, trackingNumber, carrier } = req.body;

    const updates = {};
    if (status) updates.status = status;
    if (trackingNumber !== undefined) updates.trackingNumber = trackingNumber;
    if (carrier !== undefined) updates.carrier = carrier;

    const order = await Order.findByIdAndUpdate(
      orderId,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }
    return res.status(200).json({ success: true, order });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Failed to update order" });
  }
}

async function refundAdminOrder(req, res, models = defaultModels) {
  try {
    const { Order, Product, StockAuditLog } = models;
    const { orderId } = req.params;
    const { refundAmount, reason = "Admin refund", restoreStock = false } = req.body;

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const gross = Number(((order.subtotal || 0) + (order.shippingFee || 0)).toFixed(2));
    const amount = refundAmount !== undefined ? Number(refundAmount) : gross;
    if (Number.isNaN(amount) || amount <= 0 || amount > gross) {
      return res.status(400).json({ success: false, message: "Invalid refund amount" });
    }

    const nextRefunded = Math.min(gross, Number(((order.refundedAmount || 0) + amount).toFixed(2)));
    const nextNet = Math.max(0, Number((gross - nextRefunded).toFixed(2)));
    const isFullRefund = nextRefunded >= gross;

    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      {
        $set: {
          refundedAmount: nextRefunded,
          netAmount: nextNet,
          refundReason: reason,
          refundedAt: new Date(),
          ...(isFullRefund ? { status: "refunded" } : {}),
        },
      },
      { new: true }
    );

    if (restoreStock && isFullRefund) {
      for (const item of order.items) {
        const updated = await Product.findOneAndUpdate(
          { _id: item.productId },
          { $inc: { availableStock: item.qty }, $set: { status: "active" } },
          { new: true }
        );
        if (updated) {
          await StockAuditLog.create({
            productId: updated._id,
            artisanId: updated.artisanId,
            dropId: updated.dropId,
            actorId: req.user._id,
            actorRole: "admin",
            previousStock: updated.availableStock - item.qty,
            newStock: updated.availableStock,
            reason: `Restored stock from refunded order ${order.orderNumber}`,
            status: "applied",
          });
        }
      }
      invalidateCatalogCache();
    }

    return res.status(200).json({ success: true, order: updatedOrder });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to refund order" });
  }
}

async function getDropAccounting(req, res, models = defaultModels) {
  try {
    const { dropId } = req.params;
    const { Drop, Order, Artisan, Product } = models;
    const [drop, orders, artisans, products] = await Promise.all([
      Drop.findById(dropId).lean(),
      Order.find({ dropId }).lean(),
      Artisan.find({}).sort({ name: 1 }).lean(),
      Product.find({ dropId }).lean(),
    ]);

    if (!drop) {
      return res.status(404).json({ success: false, message: "Drop not found" });
    }

    const report = computeDropPnL(drop, orders, artisans, products);
    return res.status(200).json({ success: true, report });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to compute drop P&L" });
  }
}

async function getMonthlyAccounting(req, res, models = defaultModels) {
  try {
    const now = new Date();
    const year = Number(req.query.year || now.getUTCFullYear());
    const month = Number(req.query.month || now.getUTCMonth() + 1);
    const report = await computeMonthlyReport({ year, month, models });
    return res.status(200).json({ success: true, report });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to compute monthly report" });
  }
}

async function exportMonthlyAccountantExcel(req, res, models = defaultModels) {
  try {
    const now = new Date();
    const year = Number(req.query.year || now.getUTCFullYear());
    const month = Number(req.query.month || now.getUTCMonth() + 1);
    const { buffer } = await generateMonthlyAccountantExcel({ year, month, models });
    const filename = `kiln-loom-accountant-${year}-${String(month).padStart(2, "0")}.xlsx`;

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.status(200).send(buffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to export accountant Excel workbook" });
  }
}

module.exports = {
  getAdminOverview,
  listAdminDrops,
  createDrop,
  updateDrop,
  getDropStockMonitor,
  listStockRequests,
  reviewStockRequest,
  updateAdminProductStock,
  listAdminOrders,
  updateAdminOrderStatus,
  refundAdminOrder,
  getDropAccounting,
  getMonthlyAccounting,
  exportMonthlyAccountantExcel,
};
