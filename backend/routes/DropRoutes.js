const express = require("express");
const router = express.Router();
const { getServerTime, listDrops, getCurrentDrop, getDropBySlug, getProductBySlug, listArtisans } = require("../controllers/DropController");

router.get("/time", getServerTime);
router.get("/artisans", listArtisans);
router.get("/current", getCurrentDrop);
router.get("/products/:slug", getProductBySlug);
router.get("/", listDrops);
router.get("/:slug", getDropBySlug);

module.exports = router;
