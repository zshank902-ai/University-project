/**
 * Idempotent database seed script for Kiln & Loom (14 artisans + weekly drops + sample products/users).
 *
 * Safety guard: refuses to run against non-local MongoDB URIs unless --allow-remote is passed.
 * Usage:
 *   node scripts/seed.js
 *   node scripts/seed.js --reset --allow-remote
 */

require("dotenv").config();
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const {
  Artisan,
  Drop,
  Product,
  User,
} = require("../models");
const {
  ARTISANS_SEED,
  buildDropsSeed,
  buildProductsSeed,
} = require("./seedData");

async function runSeed() {
  const args = new Set(process.argv.slice(2));
  const shouldReset = args.has("--reset");
  const allowRemote = args.has("--allow-remote");

  const dbUrl = process.env.TEST_MONGO_URI || process.env.DB_URL;
  if (!dbUrl) {
    throw new Error("DB_URL or TEST_MONGO_URI is required");
  }

  const isLocal = /localhost|127\.0\.0\.1/.test(dbUrl);
  if (!isLocal && !allowRemote) {
    throw new Error(
      "Refusing to seed a non-local database without --allow-remote flag."
    );
  }

  await mongoose.connect(dbUrl);

  try {
    if (shouldReset) {
      await Promise.all([
        Product.deleteMany({}),
        Drop.deleteMany({}),
        Artisan.deleteMany({}),
        User.deleteMany({}),
      ]);
    }

    const artisanBySlug = new Map();
    for (const artisanData of ARTISANS_SEED) {
      const artisan = await Artisan.findOneAndUpdate(
        { slug: artisanData.slug },
        { $set: artisanData },
        { upsert: true, new: true, runValidators: true }
      );
      artisanBySlug.set(artisan.slug, artisan);
    }

    const defaultPasswordHash = await bcrypt.hash("KilnLoom2026!", 10);

    const adminUser = await User.findOneAndUpdate(
      { email: "owner@kilnandloom.shop" },
      {
        $setOnInsert: {
          name: "Ananya Verma (Owner)",
          email: "owner@kilnandloom.shop",
          password: defaultPasswordHash,
          phone: "9800000001",
          role: "admin",
          isAdmin: true,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    for (const artisan of artisanBySlug.values()) {
      await User.findOneAndUpdate(
        { email: artisan.email },
        {
          $setOnInsert: {
            name: artisan.name,
            email: artisan.email,
            password: defaultPasswordHash,
            role: "artisan",
            isAdmin: false,
            artisanId: artisan._id,
          },
        },
        { upsert: true, new: true, runValidators: true }
      );
    }

    await User.findOneAndUpdate(
      { email: "maya@example.com" },
      {
        $setOnInsert: {
          name: "Maya Kapoor",
          email: "maya@example.com",
          password: defaultPasswordHash,
          phone: "9800000099",
          address: "14 Indiranagar, Bengaluru",
          role: "customer",
          isAdmin: false,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    const dropsSeed = buildDropsSeed();
    const dropByNumber = new Map();
    for (const dropData of dropsSeed) {
      const drop = await Drop.findOneAndUpdate(
        { dropNumber: dropData.dropNumber },
        { $set: { ...dropData, createdBy: adminUser._id } },
        { upsert: true, new: true, runValidators: true }
      );
      dropByNumber.set(drop.dropNumber, drop);
    }

    const productsSeed = buildProductsSeed(artisanBySlug, dropByNumber);
    for (const productData of productsSeed) {
      await Product.findOneAndUpdate(
        { slug: productData.slug },
        { $set: productData },
        { upsert: true, new: true, runValidators: true }
      );
    }

    console.log(
      `Seed complete: ${artisanBySlug.size} artisans, ${dropByNumber.size} drops, ${productsSeed.length} products.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  runSeed().catch((err) => {
    console.error("Seed failed:", err.message);
    process.exit(1);
  });
}

module.exports = { runSeed };
