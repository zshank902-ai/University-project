process.env.NODE_ENV = "test";
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const ExcelJS = require("exceljs");
const {
  computeDropPnL,
  generateMonthlyAccountantExcel,
} = require("../services/accountingService");
const {
  updateArtisanStock,
  getArtisanDashboard,
} = require("../controllers/ArtisanPortalController");
const {
  reviewStockRequest,
  refundAdminOrder,
} = require("../controllers/AdminDropController");
const { createAtomicTestModels } = require("./helpers/atomicTestDb");

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test("Artisan stock update applies immediately before freeze window and enforces ownership", async () => {
  const models = createAtomicTestModels();
  const artisanA = await models.Artisan.create({
    name: "Asha Studio",
    slug: "asha-studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@kilnandloom.shop",
  });
  const artisanB = await models.Artisan.create({
    name: "Meera Loom",
    slug: "meera-loom",
    craftType: "textiles",
    commissionRate: 75,
    email: "meera@kilnandloom.shop",
  });

  const futureStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const previewDrop = await models.Drop.create({
    dropNumber: 43,
    title: "Next Saturday Drop",
    slug: "drop-43",
    startsAt: futureStart,
    endsAt: new Date(futureStart.getTime() + 48 * 60 * 60 * 1000),
    freezeAt: new Date(futureStart.getTime() - 2 * 60 * 60 * 1000),
    status: "preview",
  });

  const productA = await models.Product.create({
    title: "Stoneware Mug",
    slug: "stoneware-mug",
    artisanId: artisanA._id,
    dropId: previewDrop._id,
    category: "ceramics",
    price: 1800,
    totalStock: 4,
    availableStock: 4,
    reservedStock: 0,
    status: "active",
  });

  // Artisan B cannot modify Artisan A's stock
  const forbiddenRes = mockRes();
  await updateArtisanStock(
    {
      user: { _id: new mongoose.Types.ObjectId(), role: "artisan", artisanId: artisanB._id },
      params: { productId: productA._id },
      body: { newTotalStock: 2, reason: "Wrong studio" },
      query: {},
    },
    forbiddenRes,
    models
  );
  assert.equal(forbiddenRes.statusCode, 404);

  // Artisan A updates cleanly before freezeAt
  const okRes = mockRes();
  await updateArtisanStock(
    {
      user: { _id: new mongoose.Types.ObjectId(), role: "artisan", artisanId: artisanA._id },
      params: { productId: productA._id },
      body: { newTotalStock: 6, reason: "Extra kiln shelf fired" },
      query: {},
    },
    okRes,
    models
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.pendingApproval, false);
  assert.equal(okRes.body.product.totalStock, 6);
  assert.equal(okRes.body.product.availableStock, 6);
  assert.equal(models.stores.auditLogs[0].status, "applied");
});

test("Artisan stock update during freeze/live drop queues pending_approval until admin approves", async () => {
  const models = createAtomicTestModels();
  const artisan = await models.Artisan.create({
    name: "Kabir Clay",
    slug: "kabir-clay",
    craftType: "ceramics",
    commissionRate: 70,
    email: "kabir@kilnandloom.shop",
  });

  const now = new Date();
  const liveDrop = await models.Drop.create({
    dropNumber: 42,
    title: "Live Drop",
    slug: "drop-42",
    startsAt: new Date(now.getTime() - 30 * 60 * 1000),
    endsAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
    freezeAt: new Date(now.getTime() - 150 * 60 * 1000),
    status: "live",
  });

  const prod = await models.Product.create({
    title: "Espresso Pair",
    slug: "espresso-pair",
    artisanId: artisan._id,
    dropId: liveDrop._id,
    category: "ceramics",
    price: 1950,
    totalStock: 5,
    availableStock: 4,
    reservedStock: 1,
    status: "active",
  });

  // Artisan tries to reduce totalStock to 3 while drop is live -> queued as pending_approval
  const reqRes = mockRes();
  await updateArtisanStock(
    {
      user: { _id: new mongoose.Types.ObjectId(), role: "artisan", artisanId: artisan._id },
      params: { productId: prod._id },
      body: { newTotalStock: 3, reason: "2 chipped during final inspection" },
      query: {},
    },
    reqRes,
    models
  );
  assert.equal(reqRes.statusCode, 202);
  assert.equal(reqRes.body.pendingApproval, true);

  // Stock remains unchanged before approval
  const unchanged = await models.Product.findById(prod._id);
  assert.equal(unchanged.totalStock, 5);
  assert.equal(unchanged.availableStock, 4);

  // Admin approves request -> stock updates preserving reservedStock = 1
  const logId = reqRes.body.auditLog._id;
  const approveRes = mockRes();
  await reviewStockRequest(
    {
      user: { _id: new mongoose.Types.ObjectId(), role: "admin" },
      params: { logId },
      body: { decision: "approve", reviewNotes: "Verified breakage" },
    },
    approveRes,
    models
  );
  assert.equal(approveRes.statusCode, 200);
  assert.equal(approveRes.body.log.status, "applied");

  const afterApprove = await models.Product.findById(prod._id);
  assert.equal(afterApprove.totalStock, 3);
  assert.equal(afterApprove.availableStock, 2);
  assert.equal(afterApprove.reservedStock, 1);

  // Artisan dashboard stays strictly scoped to own studio
  const dashRes = mockRes();
  await getArtisanDashboard(
    { user: { _id: new mongoose.Types.ObjectId(), role: "artisan", artisanId: artisan._id }, query: {} },
    dashRes,
    models
  );
  assert.equal(dashRes.statusCode, 200);
  assert.equal(dashRes.body.products.length, 1);
});

test("Drop P&L accounting, refunds, and monthly accountant Excel export calculate accurately", async () => {
  const models = createAtomicTestModels();
  const artisan = await models.Artisan.create({
    name: "Devika Porcelain",
    slug: "devika-porcelain",
    craftType: "ceramics",
    commissionRate: 70,
    email: "devika@kilnandloom.shop",
  });

  const dropDate = new Date("2026-12-19T13:30:00Z");
  const drop = await models.Drop.create({
    dropNumber: 42,
    title: "December Kiln Drop",
    slug: "drop-42-december",
    startsAt: dropDate,
    endsAt: new Date("2026-12-21T13:30:00Z"),
    freezeAt: new Date("2026-12-19T11:30:00Z"),
    status: "closed",
    expenses: {
      packaging: 500,
      shippingSubsidy: 200,
      marketing: 1000,
      hostingAllocation: 1200,
      otherAmount: 100,
      otherNotes: "Fragile tape",
    },
  });

  const prod = await models.Product.create({
    title: "Celadon Carafe",
    slug: "celadon-carafe",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "ceramics",
    price: 5000,
    totalStock: 2,
    availableStock: 0,
    reservedStock: 0,
    status: "sold_out",
  });

  // Order 1: Confirmed (5000 + 0 shipping, gatewayFee 118, artisan payout 3500)
  await models.Order.create({
    orderNumber: "KL-20261219-AAAAAA",
    dropId: drop._id,
    customerEmail: "c1@example.com",
    shippingAddress: { fullName: "C1", address: "1 Rd", city: "BLR", postalCode: "560001" },
    items: [
      {
        productId: prod._id,
        artisanId: artisan._id,
        titleSnapshot: prod.title,
        qty: 1,
        unitPrice: 5000,
        artisanPayoutAmount: 3500,
      },
    ],
    subtotal: 5000,
    shippingFee: 0,
    gatewayFee: 118,
    refundedAmount: 0,
    netAmount: 5000,
    paymentGateway: "razorpay",
    status: "confirmed",
  });

  // Order 2: Refunded fully -> payout ratio becomes 0, netCollected drops cleanly
  const order2 = await models.Order.create({
    orderNumber: "KL-20261219-BBBBBB",
    dropId: drop._id,
    customerEmail: "c2@example.com",
    shippingAddress: { fullName: "C2", address: "2 Rd", city: "BLR", postalCode: "560001" },
    items: [
      {
        productId: prod._id,
        artisanId: artisan._id,
        titleSnapshot: prod.title,
        qty: 1,
        unitPrice: 5000,
        artisanPayoutAmount: 3500,
      },
    ],
    subtotal: 5000,
    shippingFee: 0,
    gatewayFee: 118,
    refundedAmount: 0,
    netAmount: 5000,
    paymentGateway: "razorpay",
    status: "confirmed",
  });

  // Refund Order 2 via admin controller with stock restoration
  const refundRes = mockRes();
  await refundAdminOrder(
    {
      user: { _id: new mongoose.Types.ObjectId(), role: "admin" },
      params: { orderId: order2._id },
      body: { reason: "Customer cancelled before dispatch", restoreStock: true },
    },
    refundRes,
    models
  );
  assert.equal(refundRes.statusCode, 200);
  assert.equal(refundRes.body.order.status, "refunded");

  const updatedProd = await models.Product.findById(prod._id);
  assert.equal(updatedProd.availableStock, 1);

  const pnl = computeDropPnL(drop, models.stores.orders, [artisan], [updatedProd]);
  assert.equal(pnl.grossSales, 10000);
  assert.equal(pnl.refundsTotal, 5000);
  assert.equal(pnl.netCollected, 5000);
  assert.equal(pnl.gatewayFeesTotal, 236);
  assert.equal(pnl.artisanPayoutTotal, 3500);
  assert.equal(pnl.expenses.total, 3000);
  // Net profit = 5000 - 236 - 3500 - 3000 = -1736
  assert.equal(pnl.netProfit, -1736);

  const { buffer, report } = await generateMonthlyAccountantExcel({
    year: 2026,
    month: 12,
    models,
  });
  assert.equal(report.totals.dropsCount, 1);
  assert.equal(Buffer.isBuffer(buffer), true);
  // XLSX files are ZIP containers starting with PK header
  assert.equal(buffer[0], 0x50);
  assert.equal(buffer[1], 0x4b);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert.deepEqual(
    workbook.worksheets.map((ws) => ws.name),
    ["Executive Summary", "Drop P&L", "Artisan Payouts", "Order Ledger"]
  );

  const summarySheet = workbook.getWorksheet("Executive Summary");
  assert.match(String(summarySheet.getCell("C1").value), /Currency: KRW/);
  assert.match(String(summarySheet.getCell("C1").value), /Asia\/Seoul \(KST\)/);
  assert.equal(summarySheet.getCell("B10").value.result, 5000);
  assert.equal(summarySheet.getCell("B15").value.formula, "B10-B11-B12-B14");
  assert.equal(summarySheet.getCell("B15").value.result, -1736);

  const artisanSheet = workbook.getWorksheet("Artisan Payouts");
  assert.equal(artisanSheet.getCell("A5").value, "Devika Porcelain");
  assert.equal(artisanSheet.getCell("F5").value, 3500);

  const orderSheet = workbook.getWorksheet("Order Ledger");
  assert.equal(orderSheet.getCell("A4").value, "Order Number");
  assert.equal(orderSheet.getCell("B4").value, "Drop #");
  assert.equal(orderSheet.getCell("C4").value, "Date (KST)");
  assert.equal(orderSheet.getCell("A5").value, "KL-20261219-AAAAAA");
});

test("Login portal enforcement rejects cross-portal sign-ins with 403 WRONG_PORTAL and issues no token", async () => {
  const bcrypt = require("bcrypt");
  const { createApp } = require("../index");
  const models = createAtomicTestModels();
  const artisan = await models.Artisan.create({
    name: "Asha Studio",
    slug: "asha-studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@kilnandloom.shop",
  });
  const passwordHash = await bcrypt.hash("KilnLoom2026!", 10);

  await models.User.create({
    name: "Maya",
    email: "maya@example.com",
    password: passwordHash,
    role: "customer",
    isAdmin: false,
  });
  await models.User.create({
    name: "Asha",
    email: "asha@kilnandloom.shop",
    password: passwordHash,
    role: "artisan",
    isAdmin: false,
    artisanId: artisan._id,
  });
  await models.User.create({
    name: "Owner",
    email: "owner@kilnandloom.shop",
    password: passwordHash,
    role: "admin",
    isAdmin: true,
  });

  const app = createApp({ models, disableRateLimit: true });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const postLogin = (body) =>
      fetch(`http://127.0.0.1:${port}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).then(async (r) => ({ status: r.status, body: await r.json() }));

    // Customer cannot log into Admin or Artisan portals
    const custToAdmin = await postLogin({
      email: "maya@example.com",
      password: "KilnLoom2026!",
      expectedRole: "admin",
    });
    assert.equal(custToAdmin.status, 403);
    assert.equal(custToAdmin.body.code, "WRONG_PORTAL");
    assert.equal(custToAdmin.body.token, undefined);

    const custToArtisan = await postLogin({
      email: "maya@example.com",
      password: "KilnLoom2026!",
      expectedRole: "artisan",
    });
    assert.equal(custToArtisan.status, 403);
    assert.equal(custToArtisan.body.code, "WRONG_PORTAL");

    // Artisan cannot log into Admin or Customer portals
    const artToAdmin = await postLogin({
      email: "asha@kilnandloom.shop",
      password: "KilnLoom2026!",
      expectedRole: "admin",
    });
    assert.equal(artToAdmin.status, 403);

    // Matching portal succeeds
    const artOk = await postLogin({
      email: "asha@kilnandloom.shop",
      password: "KilnLoom2026!",
      expectedRole: "artisan",
    });
    assert.equal(artOk.status, 200);
    assert.equal(artOk.body.role, "artisan");

    const adminOk = await postLogin({
      email: "owner@kilnandloom.shop",
      password: "KilnLoom2026!",
      expectedRole: "admin",
    });
    assert.equal(adminOk.status, 200);
    assert.equal(adminOk.body.role, "admin");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
