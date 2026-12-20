const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: false,
    },
    phone: {
      type: String,
      default: "",
      trim: true,
    },
    address: {
      type: String,
      required: false,
      default: "",
      trim: true,
    },
    role: {
      type: String,
      enum: ["customer", "artisan", "admin"],
      default: function () {
        return this.isAdmin ? "admin" : "customer";
      },
    },
    isAdmin: {
      type: Boolean,
      default: function () {
        return this.role === "admin";
      },
    },
    artisanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Artisan",
      default: null,
      validate: {
        validator: function (v) {
          return this.role !== "artisan" || Boolean(v);
        },
        message: "artisanId is required when role is artisan",
      },
    },
    requiresPasswordReset: {
      type: Boolean,
      default: false,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetExpiresAt: {
      type: Date,
      select: false,
    },
    legacyCustomerId: {
      type: String,
      trim: true,
    },
    createdOn: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

userSchema.pre("validate", function (next) {
  if (this.isAdmin && this.role === "customer") {
    this.role = "admin";
  }
  this.isAdmin = this.role === "admin";

  if (this.role === "artisan" && !this.artisanId) {
    this.invalidate("artisanId", "artisanId is required when role is artisan");
  }
  if (this.role !== "artisan" && this.artisanId) {
    this.artisanId = null;
  }
  next();
});

userSchema.index({ legacyCustomerId: 1 }, { unique: true, sparse: true });
userSchema.index({ role: 1, artisanId: 1 });

module.exports = mongoose.model("user", userSchema);
