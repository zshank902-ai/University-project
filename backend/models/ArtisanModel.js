const mongoose = require("mongoose");
const slugify = require("slugify");

const artisanSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Artisan name is required"],
      trim: true,
      maxlength: 120,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      default: function () {
        return this.name ? slugify(this.name, { lower: true, strict: true }) : undefined;
      },
    },
    bio: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
    craftType: {
      type: String,
      enum: ["ceramics", "textiles", "both"],
      required: [true, "Craft type is required"],
    },
    // Percentage (0-100) of item revenue paid out to the artisan when payoutModel is "percentage"
    commissionRate: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      default: 70,
    },
    payoutModel: {
      type: String,
      enum: ["percentage", "fixed"],
      default: "percentage",
    },
    fixedPayoutAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    email: {
      type: String,
      required: [true, "Artisan email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    location: {
      type: String,
      default: "",
      trim: true,
    },
    avatarUrl: {
      type: String,
      default: "",
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

artisanSchema.pre("validate", function (next) {
  if (!this.slug && this.name) {
    this.slug = slugify(this.name, { lower: true, strict: true });
  }
  next();
});

artisanSchema.index({ isActive: 1, craftType: 1 });

module.exports = mongoose.model("Artisan", artisanSchema);
