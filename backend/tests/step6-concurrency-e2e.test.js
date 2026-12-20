process.env.NODE_ENV = "test";
process.env.PAYMENT_PROVIDER = "mock";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../index");
const {
  computeRazorpayPaymentSignature,
  computeWebhookSignature,
} = require("../services/paymentService");
const { createAtomicTestModels } = require("./helpers/atomicTestDb");

async function seedHttpDropFixture(models, { stock = 1 } = {}) {
  const now = new Date();
  const artisan = await models.Artisan.create({
    name: "Asha Rao Studio",
    slug: "asha-rao-studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@kilnandloom.shop",
  });
  const drop = await models.Drop.create({
    dropNumber: 42,
    title: "Saturday 19:00 Drop",
    slug: "drop-42-saturday",
    startsAt: new Date(now.getTime() - 60000),
    endsAt: new Date(now.getTime() + 48 * 3600 * 1000),
    freezeAt: new Date(now.getTime() - 2 * 3600 * 1000),
    status: "live",
  });
  const product = await models.Product.create({
    title: "Unique Wood-Ash Bowl",
    slug: "unique-wood-ash-bowl",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "ceramics",
    price: 2850,
    totalStock: stock,
    availableStock: stock,
    reservedStock: 0,
    isOneOfAKind: stock === 1,
    status: "active",
  });
  return { artisan, drop, product };
}

test("HTTP 50-parallel checkout race allows strictly 1 winner (201) and 49 clean rejections (409), followed by idempotent webhook + order lookup", async () => {
  const models = createAtomicTestModels();
  const { drop, product } = await seedHttpDropFixture(models, { stock: 1 });

  const app = createApp({ models, disableRateLimit: true });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1) Fire 50 simultaneous HTTP POST /api/checkout/reserve calls for stock=1
    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, idx) =>
        fetch(`${baseUrl}/api/checkout/reserve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dropId: drop._id,
            customerEmail: `shopper${idx}@example.com`,
            items: [{ productId: product._id, qty: 1 }],
          }),
        }).then(async (r) => ({ status: r.status, body: await r.json() }))
      )
    );

    const winners = responses.filter((r) => r.status === 201);
    const losers = responses.filter((r) => r.status === 409);

    assert.equal(winners.length, 1);
    assert.equal(losers.length, 49);
    assert.equal(
      losers.every((l) => l.body.code === "INSUFFICIENT_STOCK"),
      true
    );

    const midProduct = await models.Product.findById(product._id);
    assert.equal(midProduct.availableStock, 0);
    assert.equal(midProduct.reservedStock, 1);

    // 2) Winner creates payment intent (idempotent)
    const winnerRes = winners[0].body;
    const intentResp = await fetch(`${baseUrl}/api/payments/create-intent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reservationToken: winnerRes.reservationToken,
        idempotencyKey: `idem-${winnerRes.reservationToken}`,
        customerEmail: "shopper-winner@example.com",
        shippingAddress: {
          fullName: "Winner Shopper",
          phoneNumber: "9876543210",
          address: "12 Kiln Street",
          city: "Jaipur",
          state: "RJ",
          postalCode: "302001",
        },
      }),
    });
    assert.equal(intentResp.status, 201);
    const intent = await intentResp.json();
    assert.ok(intent.orderNumber);
    assert.ok(intent.lookupToken);
    assert.ok(intent.gatewayOrderId);

    // 3) Send signed webhook + signed frontend verify concurrently over HTTP
    const gatewayPaymentId = "pay_http_test_001";
    const webhookPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: gatewayPaymentId,
            order_id: intent.gatewayOrderId,
          },
        },
      },
    });
    const webhookSecret =
      process.env.RAZORPAY_WEBHOOK_SECRET ||
      process.env.RAZORPAY_KEY_SECRET ||
      "mock_webhook_secret";
    const webhookSig = computeWebhookSignature({
      rawBody: webhookPayload,
      secret: webhookSecret,
    });

    const verifySig = computeRazorpayPaymentSignature({
      gatewayOrderId: intent.gatewayOrderId,
      gatewayPaymentId,
      secret: process.env.RAZORPAY_KEY_SECRET || "mock_razorpay_secret",
    });

    const [whHttp, verHttp] = await Promise.all([
      fetch(`${baseUrl}/api/payments/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": webhookSig,
        },
        body: webhookPayload,
      }).then(async (r) => ({ status: r.status, body: await r.json() })),
      fetch(`${baseUrl}/api/payments/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gatewayOrderId: intent.gatewayOrderId,
          gatewayPaymentId,
          signature: verifySig,
        }),
      }).then(async (r) => ({ status: r.status, body: await r.json() })),
    ]);

    assert.equal(whHttp.status, 200);
    assert.equal(verHttp.status, 200);
    assert.equal(whHttp.body.status, "confirmed");
    assert.equal(verHttp.body.status, "confirmed");
    assert.notEqual(whHttp.body.alreadyConfirmed, verHttp.body.alreadyConfirmed);

    // 4) Final stock invariants
    const finalProd = await models.Product.findById(product._id);
    assert.equal(finalProd.availableStock, 0);
    assert.equal(finalProd.reservedStock, 0);
    assert.equal(models.stores.orders.length, 1);

    // 5) Order confirmation / status lookup via lookupToken
    const forbiddenLookup = await fetch(
      `${baseUrl}/api/orders/lookup/${intent.orderNumber}`
    );
    assert.equal(forbiddenLookup.status, 403);

    const statusLookup = await fetch(
      `${baseUrl}/api/orders/lookup/${intent.orderNumber}?token=${intent.lookupToken}`
    );
    assert.equal(statusLookup.status, 200);
    const statusJson = await statusLookup.json();
    assert.equal(statusJson.order.status, "confirmed");
    assert.equal(statusJson.order.orderNumber, intent.orderNumber);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("HTTP release endpoint restores stock cleanly when shopper cancels checkout", async () => {
  const models = createAtomicTestModels();
  const { drop, product } = await seedHttpDropFixture(models, { stock: 2 });

  const app = createApp({ models, disableRateLimit: true });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const reserveRes = await fetch(`${baseUrl}/api/checkout/reserve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dropId: drop._id,
        customerEmail: "canceller@example.com",
        items: [{ productId: product._id, qty: 2 }],
      }),
    }).then((r) => r.json());

    const lockedProd = await models.Product.findById(product._id);
    assert.equal(lockedProd.availableStock, 0);
    assert.equal(lockedProd.reservedStock, 2);

    const releaseRes = await fetch(`${baseUrl}/api/checkout/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reservationToken: reserveRes.reservationToken }),
    }).then((r) => r.json());

    assert.equal(releaseRes.released, true);
    const restoredProd = await models.Product.findById(product._id);
    assert.equal(restoredProd.availableStock, 2);
    assert.equal(restoredProd.reservedStock, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
