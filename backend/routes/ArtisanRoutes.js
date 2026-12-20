const express = require("express");
const router = express.Router();
const { ensureAuthenticated, requireRole } = require("../Middleware/Auth");
const {
  getArtisanDashboard,
  updateArtisanStock,
  createArtisanProduct,
} = require("../controllers/ArtisanPortalController");

router.use(ensureAuthenticated, requireRole("artisan", "admin"));

router.get("/dashboard", (req, res) => getArtisanDashboard(req, res, req.models));
router.post("/products", (req, res) => createArtisanProduct(req, res, req.models));
router.patch("/products/:productId/stock", (req, res) => updateArtisanStock(req, res, req.models));

module.exports = router;
