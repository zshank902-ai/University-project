const express = require("express");
const router = express.Router();

const { ensureAuthenticated, requireRole } = require("../Middleware/Auth");
const { signupValidation, loginValidation } = require("../Middleware/AuthValidation");
const {
  signUp,
  login,
  requestPasswordReset,
  resetPassword,
} = require("../controllers/AuthController");

router.post("/signup", signupValidation, signUp);
router.post("/login", loginValidation, login);
router.post("/request-reset", requestPasswordReset);
router.post("/reset-password", resetPassword);

router.post("/admin", ensureAuthenticated, requireRole("admin"), (req, res) => {
  res.status(200).json({ success: true, user: req.user });
});

router.post("/artisan", ensureAuthenticated, requireRole("artisan", "admin"), (req, res) => {
  res.status(200).json({ success: true, user: req.user });
});

module.exports = router;
