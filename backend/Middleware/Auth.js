const jwt = require("jsonwebtoken");
const defaultModels = require("../models");

function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  return authHeader.split(" ")[1];
}

function getJwtSecret() {
  return process.env.JWT_SECRET || "dev_insecure_jwt_secret_change_me";
}

async function ensureAuthenticated(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res
      .status(401)
      .json({ success: false, message: "Unauthorized: Token not provided or malformed" });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = decoded;
    return next();
  } catch {
    return res
      .status(401)
      .json({ success: false, message: "Unauthorized: Invalid or expired token" });
  }
}

async function optionalAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next();
  }

  try {
    req.user = jwt.verify(token, getJwtSecret());
  } catch {
    req.user = null;
  }
  return next();
}

/**
 * Verifies role directly against DB so admin/artisan permission changes apply immediately.
 */
function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    try {
      if (!req.user || !req.user._id) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
      }
      const { User } = req.models || defaultModels;
      const user = await User.findById(req.user._id).select("role isAdmin artisanId email name");
      if (!user) {
        return res.status(404).json({ success: false, message: "User not found" });
      }

      const effectiveRole = user.isAdmin ? "admin" : user.role;
      if (!allowedRoles.includes(effectiveRole)) {
        return res.status(403).json({
          success: false,
          message: `Access denied: requires ${allowedRoles.join(" or ")} role`,
        });
      }

      req.authUser = user;
      req.user = {
        ...req.user,
        role: effectiveRole,
        isAdmin: effectiveRole === "admin",
        artisanId: user.artisanId ? String(user.artisanId) : null,
      };
      return next();
    } catch (error) {
      return res.status(500).json({ success: false, message: "Authorization check failed" });
    }
  };
}

module.exports = ensureAuthenticated;
module.exports.ensureAuthenticated = ensureAuthenticated;
module.exports.optionalAuth = optionalAuth;
module.exports.requireRole = requireRole;
module.exports.getJwtSecret = getJwtSecret;
