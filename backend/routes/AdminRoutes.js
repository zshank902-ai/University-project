const express = require("express");
const router = express.Router();
const { ensureAuthenticated, requireRole } = require("../Middleware/Auth");
const {
  getAdminOverview,
  listAdminDrops,
  createDrop,
  updateDrop,
  getDropStockMonitor,
  listStockRequests,
  reviewStockRequest,
  updateAdminProductStock,
  listAdminOrders,
  updateAdminOrderStatus,
  refundAdminOrder,
  getDropAccounting,
  getMonthlyAccounting,
  exportMonthlyAccountantExcel,
} = require("../controllers/AdminDropController");

router.use(ensureAuthenticated, requireRole("admin"));

router.get("/overview", (req, res) => getAdminOverview(req, res, req.models));
router.get("/drops", (req, res) => listAdminDrops(req, res, req.models));
router.post("/drops", (req, res) => createDrop(req, res, req.models));
router.patch("/drops/:dropId", (req, res) => updateDrop(req, res, req.models));
router.get("/drops/:dropId/stock", (req, res) => getDropStockMonitor(req, res, req.models));

router.get("/stock-requests", (req, res) => listStockRequests(req, res, req.models));
router.post("/stock-requests/:logId/review", (req, res) => reviewStockRequest(req, res, req.models));
router.patch("/products/:productId/stock", (req, res) => updateAdminProductStock(req, res, req.models));

router.get("/orders", (req, res) => listAdminOrders(req, res, req.models));
router.patch("/orders/:orderId/status", (req, res) => updateAdminOrderStatus(req, res, req.models));
router.post("/orders/:orderId/refund", (req, res) => refundAdminOrder(req, res, req.models));

router.get("/accounting/drops/:dropId", (req, res) => getDropAccounting(req, res, req.models));
router.get("/accounting/monthly", (req, res) => getMonthlyAccounting(req, res, req.models));
router.get("/accounting/export.xlsx", (req, res) => exportMonthlyAccountantExcel(req, res, req.models));

module.exports = router;
