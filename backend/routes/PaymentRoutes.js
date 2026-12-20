const express = require("express");
const router = express.Router();
const { optionalAuth } = require("../Middleware/Auth");
const paymentController = require("../controllers/paymentController");

router.post("/create-intent", optionalAuth, paymentController.createPaymentIntentController);
router.post("/verify", optionalAuth, paymentController.verifyPaymentController);
router.post("/webhook", paymentController.handlePaymentWebhook);

// Backwards-compatible paths
router.post("/orders", optionalAuth, paymentController.createOrder);
router.get("/payment/:paymentId", paymentController.getPaymentDetails);

module.exports = router;
