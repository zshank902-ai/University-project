const crypto = require("crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const defaultModels = require("../models");
const { getJwtSecret } = require("../Middleware/Auth");

function signAuthToken(user) {
  return jwt.sign(
    {
      _id: user._id,
      email: user.email,
      role: user.isAdmin ? "admin" : user.role || "customer",
      isAdmin: Boolean(user.isAdmin || user.role === "admin"),
      artisanId: user.artisanId ? String(user.artisanId) : null,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

const signUp = async (req, res) => {
  try {
    const { User } = req.models || defaultModels;
    const { name, email, password, phone = "", address = "" } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email, and password are required",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: existing.requiresPasswordReset
          ? "Account migrated from our previous store — please reset your password to activate."
          : "User already exists",
        requiresPasswordReset: Boolean(existing.requiresPasswordReset),
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    // Always register public signups strictly as customer (never honor client-supplied isAdmin)
    const user = await User.create({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      phone: String(phone || ""),
      address: address || "",
      role: "customer",
      isAdmin: false,
    });

    const token = signAuthToken(user);

    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      token,
      userId: user._id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      address: user.address,
      role: user.role,
      isAdmin: false,
      artisanId: null,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const login = async (req, res) => {
  try {
    const { User } = req.models || defaultModels;
    const { email, password, expectedRole } = req.body;
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    if (user.requiresPasswordReset || !user.password) {
      return res.status(403).json({
        success: false,
        code: "PASSWORD_RESET_REQUIRED",
        requiresPasswordReset: true,
        message:
          "Your account was imported from our previous store. Please set a new password to activate your login.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    const effectiveRole = user.isAdmin ? "admin" : user.role || "customer";

    if (expectedRole) {
      const roleAllowed =
        expectedRole === "artisan"
          ? effectiveRole === "artisan" || effectiveRole === "admin"
          : effectiveRole === expectedRole;

      if (!roleAllowed) {
        const portalLabels = {
          customer: "Customer Storefront (/login)",
          artisan: "Artisan Studio Portal (/artisan/login)",
          admin: "Owner Console (/admin/login)",
        };
        return res.status(403).json({
          success: false,
          code: "WRONG_PORTAL",
          actualRole: effectiveRole,
          expectedRole,
          message: `This account belongs to ${portalLabels[effectiveRole] || effectiveRole}. Please sign in through the matching portal.`,
        });
      }
    }

    const token = signAuthToken(user);

    return res.status(200).json({
      success: true,
      message: "User logged in successfully",
      token,
      userId: user._id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      address: user.address,
      role: effectiveRole,
      isAdmin: effectiveRole === "admin",
      artisanId: user.artisanId ? String(user.artisanId) : null,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const requestPasswordReset = async (req, res) => {
  try {
    const { User } = req.models || defaultModels;
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      // Avoid enumerating users publicly
      return res.status(200).json({
        success: true,
        message: "If an account exists for that email, a reset token has been generated.",
      });
    }

    const rawToken = crypto.randomBytes(24).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await User.updateOne(
      { _id: user._id },
      { $set: { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: expiresAt } }
    );

    return res.status(200).json({
      success: true,
      message: "Password reset token issued.",
      // Returned in dev/test mode so migrated shoppers/tests can complete reset without SMTP
      resetToken: process.env.NODE_ENV === "production" ? undefined : rawToken,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to create reset token" });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { email, token, newPassword } = req.body;
    if (!email || !token || !newPassword || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Email, reset token, and password (min 6 chars) are required",
      });
    }

    const { User } = req.models || defaultModels;
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const user = await User.findOne({
      email: email.toLowerCase().trim(),
      passwordResetTokenHash: tokenHash,
    }).select("+passwordResetTokenHash +passwordResetExpiresAt");

    if (!user || !user.passwordResetExpiresAt || new Date(user.passwordResetExpiresAt) <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired password reset token",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          password: hashedPassword,
          requiresPasswordReset: false,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
        },
      }
    );

    const updatedUser = await User.findById(user._id).lean();
    const authToken = signAuthToken(updatedUser);
    return res.status(200).json({
      success: true,
      message: "Password updated and account activated.",
      token: authToken,
      email: updatedUser.email,
      name: updatedUser.name,
      role: updatedUser.role,
      isAdmin: Boolean(updatedUser.isAdmin || updatedUser.role === "admin"),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to reset password" });
  }
};

const isAdmin = async (req, res, next) => {
  try {
    const { User } = req.models || defaultModels;
    const user = await User.findById(req.user?._id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    if (!user.isAdmin && user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied: Admins only",
      });
    }
    return next();
  } catch (error) {
    return res.status(500).json({ success: false, message: "Internal Server Error" });
  }
};

module.exports = {
  signUp,
  login,
  requestPasswordReset,
  resetPassword,
  isAdmin,
};
