/**
 * Live MongoDB integration & 50-parallel concurrency check.
 * Runs against TEST_MONGO_URI (replica set or standalone local MongoDB).
 * Usage:
 *   TEST_MONGO_URI=mongodb://127.0.0.1:27017/kiln_loom_test node scripts/verifyRealMongo.js
 */

const mongoose = require("mongoose");
const { connectDB, disconnectDB } = require("../config/db");
const models = require("../models");
const {
  reserveCheckoutInventory,
  ReservationError,
} = require("../services/reservationService");
const { runSweepOnce } = require("../services/expirySweeper");

async function main() {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri) {
    console.error("Set TEST_MONGO_URI to run live MongoDB concurrency verification.");
    process.exit(1);
  }

  await connectDB(uri);
  try {
    await Promise.all([
      models.Product.deleteMany({ slug: /^mongo-verify-/ }),
      models.Drop.deleteMany({ slug: /^mongo-verify-/ }),
      models.Artisan.deleteMany({ slug: /^mongo-verify-/ }),
      models.InventoryReservation.deleteMany({ customerEmail: /@mongo-verify\.test$/ }),
    ]);

    const artisan = await models.Artisan.create({
      name: "Verify Studio",
      slug: `mongo-verify-${Date.now()}`,
      craftType: "ceramics",
      commissionRate: 72,
      email: `verify-${Date.now()}@mongo-verify.test`,
    });
    const now = new Date();
    const drop = await models.Drop.create({
      dropNumber: 9000 + Math.floor(Math.random() * 900),
      title: "Mongo Concurrency Verify",
      slug: `mongo-verify-drop-${Date.now()}`,
      startsAt: new Date(now.getTime() - 60000),
      endsAt: new Date(now.getTime() + 3600000),
      freezeAt: new Date(now.getTime() - 7200000),
      status: "live",
    });
    const product = await models.Product.create({
      title: "Verify 1-of-1 Vase",
      slug: `mongo-verify-vase-${Date.now()}`,
      artisanId: artisan._id,
      dropId: drop._id,
      category: "ceramics",
      description: "Live Mongo concurrency verification item",
      price: 3500,
      totalStock: 1,
      availableStock: 1,
      reservedStock: 0,
      isOneOfAKind: true,
      status: "active",
    });

    const outcomes = await Promise.allSettled(
      Array.from({ length: 50 }, (_, idx) =>
        reserveCheckoutInventory({
          items: [{ productId: product._id, qty: 1 }],
          dropId: drop._id,
          customerEmail: `buyer${idx}@mongo-verify.test`,
          ttlMs: 100,
        })
      )
    );

    const winners = outcomes.filter((o) => o.status === "fulfilled");
    const losers = outcomes.filter(
      (o) => o.status === "rejected" && o.reason instanceof ReservationError
    );

    if (winners.length !== 1 || losers.length !== 49) {
      throw new Error(`Expected 1 winner & 49 conflicts; got ${winners.length}/${losers.length}`);
    }

    await new Promise((r) => setTimeout(r, 150));
    const sweep = await runSweepOnce();
    const restored = await models.Product.findById(product._id).lean();
    if (restored.availableStock !== 1 || restored.reservedStock !== 0) {
      throw new Error(`Expected restored stock 1/0, got ${restored.availableStock}/${restored.reservedStock}`);
    }

    console.log(
      JSON.stringify({
        ok: true,
        winners: winners.length,
        conflicts: losers.length,
        sweptExpired: sweep.expiredCount,
        restoredAvailableStock: restored.availableStock,
      })
    );
  } finally {
    await disconnectDB();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
