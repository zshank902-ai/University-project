const crypto = require("crypto");
const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    artisanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Artisan",
      required: true,
    },
    titleSnapshot: {
      type: String,
      required: true,
      trim: true,
    },
    qty: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Order item qty must be an integer >= 1",
      },
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    artisanPayoutAmount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const shippingAddressSnapshotSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phoneNumber: { type: String, default: "", trim: true },
    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, default: "", trim: true },
    postalCode: { type: String, required: true, trim: true },
    country: { type: String, default: "KR", trim: true },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      default: generateOrderNumber,
    },
    lookupToken: {
      type: String,
      required: true,
      trim: true,
      default: () => crypto.randomBytes(16).toString("hex"),
    },
    dropId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Drop",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: false,
    },
    customerEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    customerName: {
      type: String,
      default: "",
      trim: true,
    },
    shippingAddress: {
      type: shippingAddressSnapshotSchema,
      required: true,
    },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: "Order must contain at least one item",
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    shippingFee: {
      type: Number,
      default: 0,
      min: 0,
    },
    gatewayFee: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: function (v) {
          const gross = (this.subtotal || 0) + (this.shippingFee || 0);
          return (v || 0) <= gross;
        },
        message: "refundedAmount cannot exceed gross order total",
      },
    },
    // Net collected from customer after refunds: (subtotal + shippingFee) - refundedAmount
    netAmount: {
      type: Number,
      required: true,
      min: 0,
      default: function () {
        const gross = (this.subtotal || 0) + (this.shippingFee || 0);
        return Math.max(0, Number((gross - (this.refundedAmount || 0)).toFixed(2)));
      },
    },
    currency: {
      type: String,
      default: "KRW",
      uppercase: true,
      trim: true,
    },
    paymentGateway: {
      type: String,
      enum: ["razorpay", "stripe", "legacy", "manual"],
      default: "razorpay",
    },
    gatewayOrderId: {
      type: String,
      trim: true,
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      default: () => crypto.randomUUID(),
    },
    reservationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryReservation",
      required: false,
    },
    paymentLock: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: [
        "pending_payment",
        "confirmed",
        "packing",
        "shipped",
        "delivered",
        "expired",
        "refunded",
      ],
      default: "pending_payment",
    },
    trackingNumber: {
      type: String,
      default: "",
      trim: true,
    },
    carrier: {
      type: String,
      default: "",
      trim: true,
    },
    refundReason: {
      type: String,
      default: "",
      trim: true,
    },
    refundedAt: {
      type: Date,
    },
    legacyOrderId: {
      type: String,
      trim: true,
    },
    isLegacyImport: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

function generateOrderNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `KL-${datePart}-${randPart}`;
}

orderSchema.pre("validate", function (next) {
  if (!this.orderNumber) {
    this.orderNumber = generateOrderNumber();
  }
  if (!this.lookupToken) {
    this.lookupToken = crypto.randomBytes(16).toString("hex");
  }
  if (!this.idempotencyKey) {
    this.idempotencyKey = crypto.randomUUID();
  }

  const gross = (this.subtotal || 0) + (this.shippingFee || 0);
  if ((this.refundedAmount || 0) > gross) {
    this.invalidate("refundedAmount", "refundedAmount cannot exceed gross order total");
  }
  if (this.netAmount === undefined || this.netAmount === null) {
    this.netAmount = Math.max(0, Number((gross - (this.refundedAmount || 0)).toFixed(2)));
  }

  next();
});

orderSchema.index({ legacyOrderId: 1 }, { unique: true, sparse: true });
orderSchema.index({ gatewayOrderId: 1 }, { sparse: true });
orderSchema.index({ gatewayPaymentId: 1 }, { sparse: true });
orderSchema.index({ dropId: 1, status: 1, createdAt: -1 });
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ customerEmail: 1, orderNumber: 1 });

module.exports = mongoose.model("Order", orderSchema);
module.exports.generateOrderNumber = generateOrderNumber;
