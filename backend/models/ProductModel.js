const mongoose = require("mongoose");
const slugify = require("slugify");

const productImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    alt: { type: String, default: "", trim: true },
    width: { type: Number, min: 1 },
    height: { type: Number, min: 1 },
  },
  { _id: false }
);

const isNonNegativeInt = {
  validator: (v) => Number.isInteger(v) && v >= 0,
  message: "{PATH} must be a non-negative integer",
};

const productSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Product title is required"],
      trim: true,
      maxlength: 180,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      default: function () {
        return this.title ? slugify(this.title, { lower: true, strict: true }) : undefined;
      },
    },
    artisanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Artisan",
      required: [true, "Artisan reference is required"],
    },
    dropId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Drop",
      required: [true, "Drop reference is required"],
    },
    category: {
      type: String,
      enum: ["ceramics", "textiles"],
      required: [true, "Category must be ceramics or textiles"],
    },
    // Optional reference to legacy Category collection if retained during migration
    legacyCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: false,
    },
    description: {
      type: String,
      required: [true, "Product description is required"],
      trim: true,
      maxlength: 4000,
    },
    dimensions: {
      type: String,
      default: "",
      trim: true,
    },
    materials: {
      type: String,
      default: "",
      trim: true,
    },
    careInstructions: {
      type: String,
      default: "",
      trim: true,
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: 0,
    },
    totalStock: {
      type: Number,
      required: true,
      min: 0,
      validate: [
        isNonNegativeInt,
        {
          validator: function (v) {
            return !this.isOneOfAKind || v <= 1;
          },
          message: "One-of-a-kind pieces cannot have totalStock greater than 1",
        },
      ],
    },
    availableStock: {
      type: Number,
      required: true,
      min: 0,
      default: function () {
        return this.totalStock;
      },
      validate: [
        isNonNegativeInt,
        {
          validator: function (v) {
            if (!Number.isInteger(this.totalStock)) return true;
            const reserved = Number.isInteger(this.reservedStock) ? this.reservedStock : 0;
            return v + reserved <= this.totalStock;
          },
          message: "availableStock + reservedStock cannot exceed totalStock",
        },
      ],
    },
    reservedStock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: isNonNegativeInt,
    },
    isOneOfAKind: {
      type: Boolean,
      default: false,
    },
    images: {
      type: [productImageSchema],
      default: [],
    },
    // Retained only as lazy-excluded fallback for legacy Binary records
    photo: {
      data: { type: Buffer, select: false },
      contentType: { type: String, select: false },
    },
    legacyId: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ["draft", "active", "sold_out", "archived"],
      default: "draft",
    },
  },
  { timestamps: true }
);

productSchema.pre("validate", function (next) {
  if (!this.slug && this.title) {
    this.slug = slugify(this.title, { lower: true, strict: true });
  }
  if (this.availableStock === undefined || this.availableStock === null) {
    this.availableStock = this.totalStock;
  }
  if (this.reservedStock === undefined || this.reservedStock === null) {
    this.reservedStock = 0;
  }

  if (
    Number.isInteger(this.totalStock) &&
    Number.isInteger(this.availableStock) &&
    Number.isInteger(this.reservedStock)
  ) {
    if (this.availableStock + this.reservedStock > this.totalStock) {
      this.invalidate(
        "availableStock",
        "availableStock + reservedStock cannot exceed totalStock"
      );
    }
  }

  if (this.isOneOfAKind && Number.isInteger(this.totalStock) && this.totalStock > 1) {
    this.invalidate(
      "totalStock",
      "One-of-a-kind pieces cannot have totalStock greater than 1"
    );
  }

  next();
});

productSchema.index({ legacyId: 1 }, { unique: true, sparse: true });
productSchema.index({ dropId: 1, status: 1, category: 1 });
productSchema.index({ artisanId: 1, dropId: 1 });

module.exports = mongoose.model("Product", productSchema);
