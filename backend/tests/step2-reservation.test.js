process.env.NODE_ENV = "test";
process.env.PAYMENT_PROVIDER = "mock";
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { BurstCacheService } = require("../services/cacheService");
const { createRateLimiter } = require("../Middleware/rateLimiter");
const {
  ReservationError,
  reserveCheckoutInventory,
  releaseReservation,
} = require("../services/reservationService");
const {
  calculateShippingFee,
  calculateGatewayFee,
  calculateItemPayout,
  computeRazorpayPaymentSignature,
  verifyRazorpayPaymentSignature,
  computeWebhookSignature,
  verifyWebhookSignature,
  createPaymentIntent,
  finalizePaidOrder,
} = require("../services/paymentService");
const { runSweepOnce } = require("../services/expirySweeper");
const { createApp } = require("../index");
const { createAtomicTestModels } = require("./helpers/atomicTestDb");

async function seedLiveFixture(models, { availableStock = 1, dropStatus = "live" } = {}) {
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
    title: "Earth & Indigo Weekend Drop",
    slug: "drop-42-earth-indigo",
    startsAt: new Date(now.getTime() - 60 * 60 * 1000),
    endsAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
    freezeAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
    status: dropStatus,
  });
  const product = await models.Product.create({
    title: "Wood-Ash Glazed Pouring Bowl",
    slug: "wood-ash-bowl",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "ceramics",
    price: 2850,
    totalStock: availableStock,
    availableStock,
    reservedStock: 0,
    isOneOfAKind: availableStock === 1,
    status: availableStock > 0 ? "active" : "sold_out",
  });
  return { artisan, drop, product, now };
}

test("BurstCacheService coalesces 25 concurrent misses into 1 DB load", async () => {
  const cache = new BurstCacheService();
  let loads = 0;

  const results = await Promise.all(
    Array.from({ length: 25 }, () =>
      cache.getOrLoad("drops:current", 5000, async () => {
        loads += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { dropNumber: 42 };
      })
    )
  );

  assert.equal(loads, 1);
  assert.equal(results.every((r) => r.value.dropNumber === 42), true);

  const hit = await cache.getOrLoad("drops:current", 5000, async () => {
    loads += 1;
    return { dropNumber: 99 };
  });
  assert.equal(hit.cacheHit, true);
  assert.equal(loads, 1);

  cache.invalidatePrefix("drops:");
  assert.equal(cache.get("drops:current"), undefined);
});

test("Rate limiter enforces max requests per IP and returns Retry-After", () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 2, keyPrefix: "test" });
  const makeRes = () => {
    const headers = {};
    return {
      statusCode: 200,
      body: null,
      headers,
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
  };

  let nextCount = 0;
  const req = { ip: "203.0.113.10", headers: {} };

  limiter(req, makeRes(), () => { nextCount += 1; });
  limiter(req, makeRes(), () => { nextCount += 1; });
  const thirdRes = makeRes();
  limiter(req, thirdRes, () => { nextCount += 1; });

  assert.equal(nextCount, 2);
  assert.equal(thirdRes.statusCode, 429);
  assert.equal(thirdRes.body.code, "RATE_LIMITED");
  assert.ok(Number(thirdRes.headers["Retry-After"]) >= 1);
});

test("Payment math and HMAC signatures validate cleanly", () => {
  assert.equal(calculateShippingFee(48000), 4000);
  assert.equal(calculateShippingFee(110000), 0);
  assert.equal(calculateGatewayFee(10000, "razorpay"), 236);
  assert.equal(calculateGatewayFee(10000, "legacy"), 0);
  assert.equal(calculateItemPayout(2850, 1, { payoutModel: "percentage", commissionRate: 72 }), 2052);
  assert.equal(calculateItemPayout(2850, 2, { payoutModel: "fixed", fixedPayoutAmount: 1900 }), 3800);

  const secret = "test_secret_123";
  const sig = computeRazorpayPaymentSignature({
    gatewayOrderId: "order_123",
    gatewayPaymentId: "pay_456",
    secret,
  });
  assert.equal(
    verifyRazorpayPaymentSignature({
      gatewayOrderId: "order_123",
      gatewayPaymentId: "pay_456",
      signature: sig,
      secret,
    }),
    true
  );
  assert.equal(
    verifyRazorpayPaymentSignature({
      gatewayOrderId: "order_123",
      gatewayPaymentId: "pay_456",
      signature: "tampered_sig",
      secret,
    }),
    false
  );

  const rawBody = JSON.stringify({ event: "payment.captured" });
  const whSig = computeWebhookSignature({ rawBody, secret });
  assert.equal(verifyWebhookSignature({ rawBody, signature: whSig, secret }), true);
  assert.equal(verifyWebhookSignature({ rawBody: rawBody + " ", signature: whSig, secret }), false);
});

test("50 concurrent reservation attempts on stock=1 allow strictly 1 winner and 0 oversells", async () => {
  const models = createAtomicTestModels();
  const { drop, product, now } = await seedLiveFixture(models, { availableStock: 1 });

  const outcomes = await Promise.allSettled(
    Array.from({ length: 50 }, (_, idx) =>
      reserveCheckoutInventory({
        items: [{ productId: product._id, qty: 1 }],
        dropId: drop._id,
        customerEmail: `buyer${idx}@example.com`,
        now,
        models,
        useTransaction: false,
      })
    )
  );

  const winners = outcomes.filter((o) => o.status === "fulfilled");
  const losers = outcomes.filter((o) => o.status === "rejected");

  assert.equal(winners.length, 1);
  assert.equal(losers.length, 49);
  for (const l of losers) {
    assert.ok(l.reason instanceof ReservationError);
    assert.equal(l.reason.code, "INSUFFICIENT_STOCK");
  }

  const latestProduct = await models.Product.findById(product._id);
  assert.equal(latestProduct.availableStock, 0);
  assert.equal(latestProduct.reservedStock, 1);
  assert.equal(models.stores.reservations.length, 1);
});

test("Multi-item reservation rolls back earlier item cleanly if second item is out of stock", async () => {
  const models = createAtomicTestModels();
  const { artisan, drop, product: p1, now } = await seedLiveFixture(models, { availableStock: 2 });
  const p2 = await models.Product.create({
    title: "Sold Out Textile",
    slug: "sold-out-textile",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "textiles",
    price: 3400,
    totalStock: 1,
    availableStock: 0,
    reservedStock: 0,
    status: "sold_out",
  });

  await assert.rejects(
    () =>
      reserveCheckoutInventory({
        items: [
          { productId: p1._id, qty: 1 },
          { productId: p2._id, qty: 1 },
        ],
        dropId: drop._id,
        customerEmail: "buyer@example.com",
        now,
        models,
        useTransaction: false,
      }),
    (err) => err instanceof ReservationError && err.code === "INSUFFICIENT_STOCK"
  );

  const p1After = await models.Product.findById(p1._id);
  assert.equal(p1After.availableStock, 2);
  assert.equal(p1After.reservedStock, 0);
});

test("Preview drops reject reservation until Saturday 19:00", async () => {
  const models = createAtomicTestModels();
  const { drop, product, now } = await seedLiveFixture(models, {
    availableStock: 2,
    dropStatus: "preview",
  });
  await models.Drop.updateOne(
    { _id: drop._id },
    { $set: { startsAt: new Date(now.getTime() + 2 * 60 * 60 * 1000) } }
  );

  await assert.rejects(
    () =>
      reserveCheckoutInventory({
        items: [{ productId: product._id, qty: 1 }],
        dropId: drop._id,
        customerEmail: "eager@example.com",
        now,
        models,
        useTransaction: false,
      }),
    (err) => err instanceof ReservationError && err.code === "DROP_NOT_LIVE"
  );
});

test("Expiry sweeper restores expired holds atomically and is idempotent on repeat runs", async () => {
  const models = createAtomicTestModels();
  const { drop, product, now } = await seedLiveFixture(models, { availableStock: 1 });

  const { reservation } = await reserveCheckoutInventory({
    items: [{ productId: product._id, qty: 1 }],
    dropId: drop._id,
    customerEmail: "slow@example.com",
    now,
    ttlMs: 10 * 60 * 1000,
    models,
    useTransaction: false,
  });

  const beforeSweep = await models.Product.findById(product._id);
  assert.equal(beforeSweep.availableStock, 0);
  assert.equal(beforeSweep.reservedStock, 1);

  const after11Min = new Date(now.getTime() + 11 * 60 * 1000);
  const firstSweep = await runSweepOnce({ now: after11Min, models });
  assert.equal(firstSweep.expiredCount, 1);
  assert.equal(firstSweep.restoredUnits, 1);

  const afterSweep = await models.Product.findById(product._id);
  assert.equal(afterSweep.availableStock, 1);
  assert.equal(afterSweep.reservedStock, 0);

  const resDoc = await models.InventoryReservation.findById(reservation._id);
  assert.equal(resDoc.status, "expired");
  assert.equal(models.stores.auditLogs.length, 1);
  assert.equal(models.stores.auditLogs[0].actorRole, "system");

  const secondSweep = await runSweepOnce({ now: after11Min, models });
  assert.equal(secondSweep.expiredCount, 0);
  assert.equal(secondSweep.restoredUnits, 0);
});

test("Duplicate payment confirmation & webhook calls are idempotent and prevent oversell on late settlement", async () => {
  const models = createAtomicTestModels();
  const { drop, product, now } = await seedLiveFixture(models, { availableStock: 1 });

  const { reservation } = await reserveCheckoutInventory({
    items: [{ productId: product._id, qty: 1 }],
    dropId: drop._id,
    customerEmail: "winner@example.com",
    now,
    models,
    useTransaction: false,
  });

  const intent1 = await createPaymentIntent({
    reservationToken: reservation.reservationToken,
    idempotencyKey: "idem-key-1",
    shippingAddress: {
      fullName: "Winner",
      address: "10 Craft Lane",
      city: "Jaipur",
      postalCode: "302001",
    },
    customerEmail: "winner@example.com",
    now,
    models,
  });

  // Duplicate create-intent with same idempotencyKey reuses the exact same order & gatewayOrderId
  const intent2 = await createPaymentIntent({
    reservationToken: reservation.reservationToken,
    idempotencyKey: "idem-key-1",
    shippingAddress: {
      fullName: "Winner",
      address: "10 Craft Lane",
      city: "Jaipur",
      postalCode: "302001",
    },
    customerEmail: "winner@example.com",
    now,
    models,
  });
  assert.equal(intent2.reused, true);
  assert.equal(intent2.gatewayOrderId, intent1.gatewayOrderId);

  // Concurrent verify + webhook
  const [r1, r2] = await Promise.all([
    finalizePaidOrder({
      gatewayOrderId: intent1.gatewayOrderId,
      gatewayPaymentId: "pay_mock_001",
      now,
      models,
    }),
    finalizePaidOrder({
      gatewayOrderId: intent1.gatewayOrderId,
      gatewayPaymentId: "pay_mock_001",
      now,
      models,
    }),
  ]);

  assert.equal(r1.order.status, "confirmed");
  assert.equal(r2.order.status, "confirmed");
  assert.notEqual(r1.alreadyConfirmed, r2.alreadyConfirmed);

  const finalProd = await models.Product.findById(product._id);
  assert.equal(finalProd.availableStock, 0);
  assert.equal(finalProd.reservedStock, 0);
  assert.equal(finalProd.status, "sold_out");

  // Release on already-converted reservation does not restore stock
  const rel = await releaseReservation({
    reservationToken: reservation.reservationToken,
    now,
    models,
  });
  assert.equal(rel.released, false);
  assert.equal(rel.alreadyClosed, true);
});

test("Late webhook after hold expiry refunds instead of overselling if item was sold to another buyer", async () => {
  const models = createAtomicTestModels();
  const { drop, product, now } = await seedLiveFixture(models, { availableStock: 1 });

  const { reservation: rSlow } = await reserveCheckoutInventory({
    items: [{ productId: product._id, qty: 1 }],
    dropId: drop._id,
    customerEmail: "slow@example.com",
    now,
    ttlMs: 1000,
    models,
    useTransaction: false,
  });

  const slowIntent = await createPaymentIntent({
    reservationToken: rSlow.reservationToken,
    idempotencyKey: "slow-intent",
    shippingAddress: {
      fullName: "Slow Buyer",
      address: "22 Silk St",
      city: "Mumbai",
      postalCode: "400001",
    },
    customerEmail: "slow@example.com",
    now,
    models,
  });

  // Hold expires -> fast buyer reserves & completes purchase
  const afterExpiry = new Date(now.getTime() + 2000);
  const { reservation: rFast } = await reserveCheckoutInventory({
    items: [{ productId: product._id, qty: 1 }],
    dropId: drop._id,
    customerEmail: "fast@example.com",
    now: afterExpiry,
    models,
    useTransaction: false,
  });
  const fastIntent = await createPaymentIntent({
    reservationToken: rFast.reservationToken,
    idempotencyKey: "fast-intent",
    shippingAddress: {
      fullName: "Fast Buyer",
      address: "99 Clay Rd",
      city: "Delhi",
      postalCode: "110001",
    },
    customerEmail: "fast@example.com",
    now: afterExpiry,
    models,
  });
  await finalizePaidOrder({
    gatewayOrderId: fastIntent.gatewayOrderId,
    gatewayPaymentId: "pay_fast",
    now: afterExpiry,
    models,
  });

  // Now slow buyer's webhook arrives late — must NEVER oversell!
  const slowFinalize = await finalizePaidOrder({
    gatewayOrderId: slowIntent.gatewayOrderId,
    gatewayPaymentId: "pay_slow",
    now: afterExpiry,
    models,
  });
  assert.equal(slowFinalize.oversellPreventedRefund, true);
  assert.equal(slowFinalize.order.status, "refunded");
  assert.equal(slowFinalize.order.netAmount, 0);

  const prod = await models.Product.findById(product._id);
  assert.equal(prod.availableStock, 0);
  assert.equal(prod.reservedStock, 0);
});

test("Express app boots cleanly and serves /health and /api/drops/time over HTTP", async () => {
  const app = createApp({ disableRateLimit: true });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const timeRes = await fetch(`http://127.0.0.1:${port}/api/drops/time`);
    assert.equal(timeRes.status, 200);
    const timeJson = await timeRes.json();
    assert.equal(timeJson.success, true);
    assert.ok(typeof timeJson.epochMs === "number");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Production sandbox mode without Razorpay keys returns signed demoPaymentPayload and confirms order", async () => {
  const {
    createPaymentIntentController,
    verifyPaymentController,
  } = require("../controllers/paymentController");
  const models = createAtomicTestModels();
  const { drop, product, now } = await seedLiveFixture(models, { availableStock: 1 });

  const { reservation } = await reserveCheckoutInventory({
    items: [{ productId: product._id, qty: 1 }],
    dropId: drop._id,
    customerEmail: "sandbox@example.com",
    now,
    models,
    useTransaction: false,
  });

  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  };

  process.env.NODE_ENV = "production";
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;

  const mockRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(p) {
      this.body = p;
      return this;
    },
  });

  try {
    const intentRes = mockRes();
    await createPaymentIntentController(
      {
        models,
        body: {
          reservationToken: reservation.reservationToken,
          idempotencyKey: "prod-sandbox-idem-1",
          shippingAddress: {
            fullName: "Test Buyer",
            address: "123 Road",
            city: "Seoul",
            postalCode: "04524",
          },
          customerEmail: "sandbox@example.com",
          customerName: "Test Buyer",
        },
      },
      intentRes
    );

    assert.equal(intentRes.statusCode, 201);
    assert.equal(intentRes.body.gatewayProvider, "mock");
    assert.ok(intentRes.body.demoPaymentPayload, "Expected demoPaymentPayload in mock mode");

    const verifyRes = mockRes();
    await verifyPaymentController(
      { models, body: intentRes.body.demoPaymentPayload },
      verifyRes
    );
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.status, "confirmed");
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
