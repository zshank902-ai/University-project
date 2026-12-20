const express = require("express");
const router = express.Router();
const { ensureAuthenticated, optionalAuth } = require("../Middleware/Auth");
const { lookupOrderStatus, getUserOrder } = require("../controllers/OrderController");

router.get("/my-orders", ensureAuthenticated, getUserOrder);
router.get("/lookup/:orderNumber", optionalAuth, lookupOrderStatus);

module.exports = router;
