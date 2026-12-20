const mongoose = require("mongoose");

const stockAuditLogSchema = new mongoose.Schema(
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
    dropId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Drop",
      required: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: false,
    },
    actorRole: {
      type: String,
      enum: ["artisan", "admin", "system"],
      required: true,
    },
    previousStock: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "previousStock must be an integer",
      },
    },
    newStock: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "newStock must be an integer",
      },
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ["applied", "pending_approval", "rejected"],
      default: "applied",
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
    },
    reviewedAt: {
      type: Date,
    },
    reviewNotes: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

stockAuditLogSchema.index({ dropId: 1, status: 1, createdAt: -1 });
stockAuditLogSchema.index({ artisanId: 1, createdAt: -1 });
stockAuditLogSchema.index({ productId: 1, createdAt: -1 });

module.exports = mongoose.model("StockAuditLog", stockAuditLogSchema);
