process.env.NODE_ENV = "test";
process.env.PAYMENT_PROVIDER = "mock";

const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");

const { createApp } = require("../index");
const { computeRazorpayPaymentSignature } = require("../services/paymentService");
const { cacheService } = require("../services/cacheService");
const { createAtomicTestModels } = require("./helpers/atomicTestDb");

async function setupScenarioServer() {
  cacheService.clear();
  const models = createAtomicTestModels();
  const passwordHash = await bcrypt.hash("KilnLoom2026!", 10);

  const artisan = await models.Artisan.create({
    name: "Asha Rao Studio",
    slug: "asha-rao-studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@kilnandloom.shop",
  });

  await models.User.create({
    name: "Shop Owner",
    email: "owner@kilnandloom.shop",
    password: passwordHash,
    role: "admin",
    isAdmin: true,
  });

  const now = new Date();
  // Start as "preview" with startsAt slightly in the past to test automatic opening at scheduled release time
  const drop = await models.Drop.create({
    dropNumber: 42,
    title: "Seoul Weekend Drop",
    slug: "drop-42-seoul-weekend",
    startsAt: new Date(now.getTime() - 1000),
    endsAt: new Date(now.getTime() + 48 * 3600 * 1000),
    freezeAt: new Date(now.getTime() - 7200 * 1000),
    timezone: "Asia/Seoul",
    status: "preview",
  });

  const limitedItem = await models.Product.create({
    title: "1-of-1 Celadon Bowl",
    slug: "one-of-one-celadon-bowl",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "ceramics",
    price: 49000,
    totalStock: 1,
    availableStock: 1,
    reservedStock: 0,
    isOneOfAKind: true,
    status: "active",
  });

  const batchItem = await models.Product.create({
    title: "Indigo Table Runner",
    slug: "indigo-table-runner",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "textiles",
    price: 58000,
    totalStock: 5,
    availableStock: 5,
    reservedStock: 0,
    isOneOfAKind: false,
    status: "active",
  });

  const app = createApp({ models, disableRateLimit: true });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "owner@kilnandloom.shop",
      password: "KilnLoom2026!",
      expectedRole: "admin",
    }),
  }).then((r) => r.json());

  return {
    models,
    drop,
    limitedItem,
    batchItem,
    baseUrl,
    adminToken: loginRes.token,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("Scenario 1 & 2: Preview drop auto-opens at release time, checkout never oversells, status updates reflect, and drop revenue matches", async () => {
  const ctx = await setupScenarioServer();
  try {
    // Scenario 1: Drop auto-opens from "preview" -> "live" when startsAt arrives
    const currentDropRes = await fetch(`${ctx.baseUrl}/api/drops/current`).then((r) => r.json());
    assert.equal(currentDropRes.drop.status, "live");

    // Shopper reserves limited 1-of-1 item
    const reserveRes = await fetch(`${ctx.baseUrl}/api/checkout/reserve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dropId: ctx.drop._id,
        customerEmail: "seoul.buyer@example.com",
        items: [{ productId: ctx.limitedItem._id, qty: 1 }],
      }),
    });
    assert.equal(reserveRes.status, 201);
    const reserveJson = await reserveRes.json();

    // Create payment intent & verify payment
    const intentJson = await fetch(`${ctx.baseUrl}/api/payments/create-intent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reservationToken: reserveJson.reservationToken,
        idempotencyKey: `idem-${reserveJson.reservationToken}`,
        customerEmail: "seoul.buyer@example.com",
        shippingAddress: {
          fullName: "Ji-yoon Park",
          phoneNumber: "010-5555-0099",
          address: "24 Dosan-daero, Gangnam-gu",
          city: "Seoul",
          postalCode: "06020",
          country: "KR",
        },
      }),
    }).then((r) => r.json());
    assert.equal(intentJson.currency, "KRW");

    const sig = computeRazorpayPaymentSignature({
      gatewayOrderId: intentJson.gatewayOrderId,
      gatewayPaymentId: "pay_seoul_01",
      secret: process.env.RAZORPAY_KEY_SECRET || "mock_razorpay_secret",
    });

    const verifyJson = await fetch(`${ctx.baseUrl}/api/payments/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gatewayOrderId: intentJson.gatewayOrderId,
        gatewayPaymentId: "pay_seoul_01",
        signature: sig,
      }),
    }).then((r) => r.json());
    assert.equal(verifyJson.status, "confirmed");

    // Admin verifies decremented stock and drop revenue in admin overview + stock monitor
    const stockMon = await fetch(`${ctx.baseUrl}/api/admin/drops/${ctx.drop._id}/stock`, {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
    }).then((r) => r.json());
    const soldBowl = stockMon.products.find((p) => String(p._id) === String(ctx.limitedItem._id));
    assert.equal(soldBowl.availableStock, 0);
    assert.equal(soldBowl.reservedStock, 0);
    assert.equal(soldBowl.status, "sold_out");

    const overview = await fetch(`${ctx.baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
    }).then((r) => r.json());
    assert.equal(overview.drops[0].metrics.orderCount, 1);
    assert.equal(overview.drops[0].metrics.netRevenue, 53000); // 49,000 + 4,000 KRW shipping

    // Scenario 2: Shopper checks order status, Admin ships with tracking, Shopper sees updated status & Drop P&L reflects revenue
    const orderStatus1 = await fetch(
      `${ctx.baseUrl}/api/orders/lookup/${intentJson.orderNumber}?token=${intentJson.lookupToken}`
    ).then((r) => r.json());
    assert.equal(orderStatus1.order.status, "confirmed");

    const adminOrders = await fetch(`${ctx.baseUrl}/api/admin/orders?dropId=${ctx.drop._id}`, {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
    }).then((r) => r.json());
    assert.equal(adminOrders.orders.length, 1);
    const orderId = adminOrders.orders[0]._id;

    const shipUpdate = await fetch(`${ctx.baseUrl}/api/admin/orders/${orderId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ctx.adminToken}`,
      },
      body: JSON.stringify({
        status: "shipped",
        trackingNumber: "CJ-KR-990123",
        carrier: "CJ Logistics",
      }),
    }).then((r) => r.json());
    assert.equal(shipUpdate.order.status, "shipped");

    const orderStatus2 = await fetch(
      `${ctx.baseUrl}/api/orders/lookup/${intentJson.orderNumber}?token=${intentJson.lookupToken}`
    ).then((r) => r.json());
    assert.equal(orderStatus2.order.status, "shipped");
    assert.equal(orderStatus2.order.trackingNumber, "CJ-KR-990123");

    const dropPnL = await fetch(`${ctx.baseUrl}/api/admin/accounting/drops/${ctx.drop._id}`, {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
    }).then((r) => r.json());
    assert.equal(dropPnL.report.grossSales, 53000);
    assert.equal(dropPnL.report.settledOrdersCount, 1);
  } finally {
    await ctx.close();
  }
});

test("Scenario 3: Admin updates available stock before/during drop and shoppers cannot buy beyond updated stock", async () => {
  const ctx = await setupScenarioServer();
  try {
    // Ensure drop is live
    await fetch(`${ctx.baseUrl}/api/drops/current`);

    // Shopper views product page and sees 5 available
    const beforeProd = await fetch(
      `${ctx.baseUrl}/api/drops/products/${ctx.batchItem.slug}`
    ).then((r) => r.json());
    assert.equal(beforeProd.product.availableStock, 5);

    // Admin reduces available stock to 2 directly from Admin view
    const stockPatch = await fetch(
      `${ctx.baseUrl}/api/admin/products/${ctx.batchItem._id}/stock`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ctx.adminToken}`,
        },
        body: JSON.stringify({
          newAvailableStock: 2,
          reason: "3 pieces held for studio quality inspection",
        }),
      }
    );
    assert.equal(stockPatch.status, 200);

    // Shopper views product page again and immediately sees 2 available (cache invalidated)
    const afterProd = await fetch(
      `${ctx.baseUrl}/api/drops/products/${ctx.batchItem.slug}`
    ).then((r) => r.json());
    assert.equal(afterProd.product.availableStock, 2);

    // Shopper tries to buy qty 3 (beyond updated stock 2) -> blocked with 409 and availableStock: 2
    const overBuyRes = await fetch(`${ctx.baseUrl}/api/checkout/reserve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dropId: ctx.drop._id,
        customerEmail: "overbuyer@example.com",
        items: [{ productId: ctx.batchItem._id, qty: 3 }],
      }),
    });
    assert.equal(overBuyRes.status, 409);
    const overBuyBody = await overBuyRes.json();
    assert.equal(overBuyBody.code, "INSUFFICIENT_STOCK");
    assert.equal(overBuyBody.details.availableStock, 2);

    // Shopper buys qty 2 -> succeeds cleanly
    const validBuyRes = await fetch(`${ctx.baseUrl}/api/checkout/reserve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dropId: ctx.drop._id,
        customerEmail: "validbuyer@example.com",
        items: [{ productId: ctx.batchItem._id, qty: 2 }],
      }),
    });
    assert.equal(validBuyRes.status, 201);
  } finally {
    await ctx.close();
  }
});
