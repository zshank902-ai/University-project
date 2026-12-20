const express = require("express");
const router = express.Router();
const { optionalAuth } = require("../Middleware/Auth");
const {
  reserveCheckout,
  getReservationStatus,
  releaseCheckoutReservation,
} = require("../controllers/CheckoutController");

router.post("/reserve", optionalAuth, reserveCheckout);
router.get("/reservation/:token", optionalAuth, getReservationStatus);
router.post("/release", optionalAuth, releaseCheckoutReservation);

module.exports = router;
