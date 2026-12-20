const mongoose = require("mongoose");
const slugify = require("slugify");

const dropExpensesSchema = new mongoose.Schema(
  {
    packaging: { type: Number, min: 0, default: 0 },
    shippingSubsidy: { type: Number, min: 0, default: 0 },
    marketing: { type: Number, min: 0, default: 0 },
    hostingAllocation: { type: Number, min: 0, default: 0 },
    otherAmount: { type: Number, min: 0, default: 0 },
    otherNotes: { type: String, default: "", trim: true, maxlength: 1000 },
  },
  { _id: false }
);

const dropSchema = new mongoose.Schema(
  {
    dropNumber: {
      type: Number,
      required: [true, "Drop number is required"],
      unique: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "dropNumber must be an integer",
      },
    },
    title: {
      type: String,
      required: [true, "Drop title is required"],
      trim: true,
      maxlength: 160,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      default: function () {
        if (!this.title) return undefined;
        const prefix = this.dropNumber ? `drop-${this.dropNumber}-` : "";
        return slugify(`${prefix}${this.title}`, { lower: true, strict: true });
      },
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
    startsAt: {
      type: Date,
      required: [true, "Drop start time (Saturday 19:00) is required"],
    },
    endsAt: {
      type: Date,
      required: [true, "Drop end time is required"],
      validate: {
        validator: function (v) {
          return !this.startsAt || !v || v > this.startsAt;
        },
        message: "Drop endsAt must be after startsAt",
      },
    },
    freezeAt: {
      type: Date,
      required: true,
      default: function () {
        return this.startsAt
          ? new Date(this.startsAt.getTime() - 2 * 60 * 60 * 1000)
          : undefined;
      },
      validate: {
        validator: function (v) {
          return !this.startsAt || !v || v <= this.startsAt;
        },
        message: "Drop freezeAt must be on or before startsAt",
      },
    },
    timezone: {
      type: String,
      default: process.env.SHOP_TIMEZONE || "Asia/Seoul",
      trim: true,
    },
    status: {
      type: String,
      enum: ["draft", "preview", "live", "closed"],
      default: "draft",
    },
    expenses: {
      type: dropExpensesSchema,
      default: () => ({}),
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: false,
    },
  },
  { timestamps: true }
);

dropSchema.pre("validate", function (next) {
  if (!this.slug && this.title) {
    const prefix = this.dropNumber ? `drop-${this.dropNumber}-` : "";
    this.slug = slugify(`${prefix}${this.title}`, { lower: true, strict: true });
  }
  if (this.startsAt && !this.freezeAt) {
    // Default stock freeze window starts 2 hours before the Saturday 19:00 drop
    this.freezeAt = new Date(this.startsAt.getTime() - 2 * 60 * 60 * 1000);
  }
  if (this.startsAt && this.endsAt && this.endsAt <= this.startsAt) {
    this.invalidate("endsAt", "Drop endsAt must be after startsAt");
  }
  if (this.startsAt && this.freezeAt && this.freezeAt > this.startsAt) {
    this.invalidate("freezeAt", "Drop freezeAt must be on or before startsAt");
  }
  next();
});

dropSchema.methods.isStockFrozen = function (at = new Date()) {
  if (this.status === "live" || this.status === "closed") {
    return true;
  }
  return this.freezeAt ? at >= this.freezeAt : false;
};

dropSchema.index({ status: 1, startsAt: 1 });

module.exports = mongoose.model("Drop", dropSchema);
