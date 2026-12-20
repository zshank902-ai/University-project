/**
 * In-memory demo server for previewing the complete platform immediately when no
 * external MongoDB instance is reachable.
 *
 * Pre-seeds 14 artisans, 3 drops (#41 closed, #42 live, #43 preview), 19 products,
 * sample settled orders (so Drop P&L & Accountant CSV show real figures), and user accounts.
 */

process.env.PAYMENT_PROVIDER = "mock";
require("dotenv").config();

const bcrypt = require("bcrypt");
const { createApp } = require("../index");
const { createAtomicTestModels } = require("../tests/helpers/atomicTestDb");
const {
  ARTISANS_SEED,
  buildDropsSeed,
  buildProductsSeed,
} = require("./seedData");
const { startExpirySweeper } = require("../services/expirySweeper");

async function startDemo() {
  const models = createAtomicTestModels();

  const artisanBySlug = new Map();
  for (const raw of ARTISANS_SEED) {
    const doc = await models.Artisan.create(raw);
    artisanBySlug.set(doc.slug, doc);
  }

  const passwordHash = await bcrypt.hash("KilnLoom2026!", 10);
  const adminUser = await models.User.create({
    name: "Ananya Verma (Owner)",
    email: "owner@kilnandloom.shop",
    password: passwordHash,
    phone: "9800000001",
    role: "admin",
    isAdmin: true,
  });

  for (const artisan of artisanBySlug.values()) {
    await models.User.create({
      name: artisan.name,
      email: artisan.email,
      password: passwordHash,
      role: "artisan",
      isAdmin: false,
      artisanId: artisan._id,
    });
  }

  const customerUser = await models.User.create({
    name: "Ji-yoon Park",
    email: "maya@example.com",
    password: passwordHash,
    phone: "010-5555-0099",
    address: "24 Dosan-daero, Gangnam-gu, Seoul",
    role: "customer",
    isAdmin: false,
  });

  await models.User.create({
    name: "Min-seo Kim (Imported)",
    email: "riya.sen@example.com",
    phone: "010-4444-2222",
    address: "18 Bukchon-ro, Jongno-gu, Seoul",
    role: "customer",
    isAdmin: false,
    requiresPasswordReset: true,
    legacyCustomerId: "CUST-101",
  });

  const dropsSeed = buildDropsSeed();
  const dropByNumber = new Map();
  for (const rawDrop of dropsSeed) {
    const drop = await models.Drop.create({ ...rawDrop, createdBy: adminUser._id });
    dropByNumber.set(drop.dropNumber, drop);
  }

  const productsSeed = buildProductsSeed(artisanBySlug, dropByNumber);
  const seededProducts = [];
  for (const rawProd of productsSeed) {
    const p = await models.Product.create(rawProd);
    seededProducts.push(p);
  }

  // Seed settled orders on Drop #42 & #41 so Admin Order & P&L screens show realistic KRW numbers
  const drop42 = dropByNumber.get(42);
  const drop41 = dropByNumber.get(41);
  const liveSample = seededProducts.find((p) => String(p.dropId) === String(drop42._id));
  const pastSample = seededProducts.find((p) => String(p.dropId) === String(drop41._id));

  if (liveSample) {
    await models.Order.create({
      orderNumber: "KL-20261220-DEMO01",
      dropId: drop42._id,
      userId: customerUser._id,
      customerEmail: customerUser.email,
      customerName: customerUser.name,
      shippingAddress: {
        fullName: customerUser.name,
        phoneNumber: customerUser.phone,
        address: customerUser.address,
        city: "Seoul",
        state: "Seoul",
        postalCode: "06020",
        country: "KR",
      },
      items: [
        {
          productId: liveSample._id,
          artisanId: liveSample.artisanId,
          titleSnapshot: liveSample.title,
          qty: 1,
          unitPrice: liveSample.price,
          artisanPayoutAmount: Number((liveSample.price * 0.72).toFixed(2)),
        },
      ],
      subtotal: liveSample.price,
      shippingFee: 4000,
      gatewayFee: Math.round((liveSample.price + 4000) * 0.0236),
      refundedAmount: 0,
      netAmount: liveSample.price + 4000,
      currency: "KRW",
      paymentGateway: "razorpay",
      status: "confirmed",
    });
  }

  if (pastSample) {
    await models.Order.create({
      orderNumber: "KL-20261213-PAST01",
      dropId: drop41._id,
      userId: customerUser._id,
      customerEmail: customerUser.email,
      customerName: customerUser.name,
      shippingAddress: {
        fullName: customerUser.name,
        phoneNumber: customerUser.phone,
        address: customerUser.address,
        city: "Seoul",
        state: "Seoul",
        postalCode: "06020",
        country: "KR",
      },
      items: [
        {
          productId: pastSample._id,
          artisanId: pastSample.artisanId,
          titleSnapshot: pastSample.title,
          qty: 1,
          unitPrice: pastSample.price,
          artisanPayoutAmount: Number((pastSample.price * 0.7).toFixed(2)),
        },
      ],
      subtotal: pastSample.price,
      shippingFee: 4000,
      gatewayFee: Math.round((pastSample.price + 4000) * 0.0236),
      refundedAmount: 0,
      netAmount: pastSample.price + 4000,
      currency: "KRW",
      paymentGateway: "razorpay",
      status: "delivered",
      trackingNumber: "CJ-KR-884210",
      carrier: "CJ Logistics",
    });
  }

  const app = createApp({ models, disableRateLimit: false });
  const PORT = process.env.PORT || 4000;
  startExpirySweeper({ intervalMs: 30000, models });

  const server = app.listen(PORT, () => {
    console.log(
      `Kiln & Loom Demo API running on http://localhost:${PORT} (14 artisans, 3 drops, ${seededProducts.length} products in memory)`
    );
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
}

startDemo().catch((err) => {
  console.error("Demo server failed:", err);
  process.exit(1);
});
