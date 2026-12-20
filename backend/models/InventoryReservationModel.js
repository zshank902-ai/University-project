const crypto = require("crypto");
const mongoose = require("mongoose");

const RESERVATION_TTL_MS = 10 * 60 * 1000;

const reservationItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    qty: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "qty must be a positive integer",
      },
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const inventoryReservationSchema = new mongoose.Schema(
  {
    reservationToken: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      default: () => crypto.randomUUID(),
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: false,
    },
    customerEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: "",
    },
    dropId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Drop",
      required: true,
    },
    items: {
      type: [reservationItemSchema],
      required: true,
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: "Reservation must contain at least one item",
      },
    },
    status: {
      type: String,
      enum: ["active", "converted", "expired", "released"],
      default: "active",
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + RESERVATION_TTL_MS),
    },
    paymentOrderId: {
      type: String,
      default: null,
      trim: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    convertedAt: {
      type: Date,
    },
    releasedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

inventoryReservationSchema.pre("validate", function (next) {
  if (!this.reservationToken) {
    this.reservationToken = crypto.randomUUID();
  }
  if (!this.expiresAt) {
    this.expiresAt = new Date(Date.now() + RESERVATION_TTL_MS);
  }
  next();
});

// Sweeper queries active holds whose TTL elapsed; never auto-delete docs via Mongo TTL index
// so reservedStock is guaranteed to be restored before transitioning status to "expired".
inventoryReservationSchema.index({ status: 1, expiresAt: 1 });
inventoryReservationSchema.index({ userId: 1, status: 1 });
inventoryReservationSchema.index({ paymentOrderId: 1 }, { sparse: true });

module.exports = mongoose.model("InventoryReservation", inventoryReservationSchema);
module.exports.RESERVATION_TTL_MS = RESERVATION_TTL_MS;
