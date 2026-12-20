/**
 * First-10-Minutes Saturday 19:00 Drop Burst Load Test (zero external dependencies).
 *
 * Usage:
 *   node scripts/loadTestDrop.js                    # Spawns isolated local test server + runs burst
 *   TARGET_URL=http://127.0.0.1:4000 node scripts/loadTestDrop.js
 */

process.env.NODE_ENV = "test";
process.env.PAYMENT_PROVIDER = "mock";

const { createApp } = require("../index");
const { createAtomicTestModels } = require("../tests/helpers/atomicTestDb");

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function runBurst() {
  const models = createAtomicTestModels();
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
    title: "Saturday 19:00 Burst Test",
    slug: "drop-42-burst",
    startsAt: new Date(now.getTime() - 60000),
    endsAt: new Date(now.getTime() + 48 * 3600 * 1000),
    freezeAt: new Date(now.getTime() - 2 * 3600 * 1000),
    status: "live",
  });
  const hotPiece = await models.Product.create({
    title: "Limited Celadon Bowl",
    slug: "limited-celadon-bowl",
    artisanId: artisan._id,
    dropId: drop._id,
    category: "ceramics",
    price: 2900,
    totalStock: 5,
    availableStock: 5,
    reservedStock: 0,
    status: "active",
  });

  // Add lightweight aggregate shim for /api/drops under atomicTestModels
  models.Product.aggregate = async () => [
    { _id: drop._id, totalPieces: 1, availableUnits: 5, totalUnits: 5 },
  ];

  const app = createApp({ models, disableRateLimit: true });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", 1024, () => resolve(s));
  });

  const { port } = server.address();
  const baseUrl = process.env.TARGET_URL || `http://127.0.0.1:${port}`;

  try {
    const readLatencies = [];
    const writeLatencies = [];
    let readHits = 0;
    let readErrors = 0;

    // 1) Simulate 500 storefront / countdown reads across 50 concurrent shoppers at 19:00:00
    const readStart = performance.now();
    const totalReads = 500;
    const readConcurrency = 50;
    let nextReadIdx = 0;
    await Promise.all(
      Array.from({ length: readConcurrency }, async () => {
        while (nextReadIdx < totalReads) {
          const idx = nextReadIdx;
          nextReadIdx += 1;
          const t0 = performance.now();
          const url =
            idx % 4 === 0
              ? `${baseUrl}/api/drops/time`
              : `${baseUrl}/api/drops/products/${hotPiece.slug}`;
          const res = await fetch(url);
          readLatencies.push(performance.now() - t0);
          if (res.headers.get("x-cache") === "HIT") readHits += 1;
          if (res.status >= 500) readErrors += 1;
        }
      })
    );
    const readWallMs = performance.now() - readStart;

    // 2) Simulate 100 concurrent checkout reservation attempts for 5 available units (50 VUs)
    const checkoutOutcomes = [];
    const totalCheckouts = 100;
    let nextCheckoutIdx = 0;
    await Promise.all(
      Array.from({ length: 50 }, async () => {
        while (nextCheckoutIdx < totalCheckouts) {
          const idx = nextCheckoutIdx;
          nextCheckoutIdx += 1;
          const t0 = performance.now();
          const res = await fetch(`${baseUrl}/api/checkout/reserve`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dropId: drop._id,
              customerEmail: `burst${idx}@example.com`,
              items: [{ productId: hotPiece._id, qty: 1 }],
            }),
          });
          writeLatencies.push(performance.now() - t0);
          checkoutOutcomes.push(res.status);
        }
      })
    );

    const winners = checkoutOutcomes.filter((s) => s === 201).length;
    const conflicts = checkoutOutcomes.filter((s) => s === 409).length;
    const serverErrors = checkoutOutcomes.filter((s) => s >= 500).length;

    readLatencies.sort((a, b) => a - b);
    writeLatencies.sort((a, b) => a - b);

    const report = {
      reads: {
        total: totalReads,
        concurrency: readConcurrency,
        wallMs: Number(readWallMs.toFixed(1)),
        cacheHits: readHits,
        serverErrors: readErrors,
        p50Ms: percentile(readLatencies, 50),
        p95Ms: percentile(readLatencies, 95),
        p99Ms: percentile(readLatencies, 99),
      },
      checkoutBurst: {
        totalAttempts: 100,
        initialStock: 5,
        winners201: winners,
        cleanConflicts409: conflicts,
        serverErrors,
        oversold: winners > 5,
        p50Ms: percentile(writeLatencies, 50),
        p95Ms: percentile(writeLatencies, 95),
      },
    };

    console.log(JSON.stringify(report, null, 2));
    if (readErrors > 0 || serverErrors > 0 || winners !== 5 || conflicts !== 95) {
      process.exitCode = 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runBurst().catch((err) => {
  console.error(err);
  process.exit(1);
});
