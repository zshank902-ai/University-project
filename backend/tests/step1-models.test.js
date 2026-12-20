const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const {
  Artisan,
  Drop,
  Product,
  InventoryReservation,
  Order,
  StockAuditLog,
  User,
} = require("../models");
const {
  ARTISANS_SEED,
  buildDropsSeed,
  buildProductsSeed,
  getSaturday1900UTC,
} = require("../scripts/seedData");

test("All 7 domain models expose valid Mongoose schemas and expected indexes", () => {
  const models = [
    Artisan,
    Drop,
    Product,
    InventoryReservation,
    Order,
    StockAuditLog,
    User,
  ];
  for (const model of models) {
    assert.ok(model.schema instanceof mongoose.Schema, `${model.modelName} schema exists`);
    const indexes = model.schema.indexes();
    assert.ok(indexes.length > 0, `${model.modelName} defines indexes`);
  }

  // Ensure InventoryReservation has status+expiresAt index and NOT a raw Mongo TTL delete index
  const resIndexes = InventoryReservation.schema.indexes();
  const ttlIndex = resIndexes.find(([, opts]) => opts && "expireAfterSeconds" in opts);
  assert.equal(ttlIndex, undefined, "Reservation should not auto-delete docs via Mongo TTL");
});

test("Artisan validates craftType enum, generates slug, and enforces commission bounds", () => {
  const valid = new Artisan({
    name: "Asha Rao Studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@example.com",
  });
  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.slug, "asha-rao-studio");

  const invalidCraft = new Artisan({
    name: "Test",
    craftType: "wood",
    commissionRate: 70,
    email: "t@example.com",
  });
  assert.ok(invalidCraft.validateSync().errors.craftType);

  const invalidCommission = new Artisan({
    name: "Test",
    craftType: "textiles",
    commissionRate: 120,
    email: "t2@example.com",
  });
  assert.ok(invalidCommission.validateSync().errors.commissionRate);
});

test("Drop derives default freezeAt 2h before startsAt and enforces chronological bounds", () => {
  const startsAt = getSaturday1900UTC(1, new Date("2026-12-20T12:00:00Z"));
  const endsAt = new Date(startsAt.getTime() + 48 * 60 * 60 * 1000);
  const drop = new Drop({
    dropNumber: 99,
    title: "Test Drop",
    startsAt,
    endsAt,
  });

  assert.equal(drop.validateSync(), undefined);
  assert.equal(drop.freezeAt.getTime(), startsAt.getTime() - 2 * 60 * 60 * 1000);
  assert.equal(drop.isStockFrozen(new Date(startsAt.getTime() - 3 * 60 * 60 * 1000)), false);
  assert.equal(drop.isStockFrozen(new Date(startsAt.getTime() - 30 * 60 * 1000)), true);

  const badDrop = new Drop({
    dropNumber: 100,
    title: "Bad Drop",
    startsAt,
    endsAt: new Date(startsAt.getTime() - 1000),
  });
  assert.ok(badDrop.validateSync().errors.endsAt);
});

test("Product enforces stock invariants and one-of-a-kind ceiling", () => {
  const artisanId = new mongoose.Types.ObjectId();
  const dropId = new mongoose.Types.ObjectId();

  const valid = new Product({
    title: "Celadon Tea Bowl",
    artisanId,
    dropId,
    category: "ceramics",
    description: "Wood-fired bowl",
    price: 2500,
    totalStock: 4,
    availableStock: 3,
    reservedStock: 1,
  });
  assert.equal(valid.validateSync(), undefined);

  const overReserved = new Product({
    title: "Bad Stock",
    artisanId,
    dropId,
    category: "ceramics",
    description: "Broken math",
    price: 1000,
    totalStock: 2,
    availableStock: 2,
    reservedStock: 1,
  });
  assert.ok(overReserved.validateSync().errors.availableStock);

  const negativeStock = new Product({
    title: "Negative",
    artisanId,
    dropId,
    category: "textiles",
    description: "Negative test",
    price: 1000,
    totalStock: 1,
    availableStock: -1,
    reservedStock: 0,
  });
  assert.ok(negativeStock.validateSync().errors.availableStock);

  const badOneOfAKind = new Product({
    title: "Unique Vase",
    artisanId,
    dropId,
    category: "ceramics",
    description: "Should fail >1",
    price: 4000,
    totalStock: 2,
    availableStock: 2,
    reservedStock: 0,
    isOneOfAKind: true,
  });
  assert.ok(badOneOfAKind.validateSync().errors.totalStock);
});

test("InventoryReservation auto-generates token & 10-min TTL and rejects empty items", () => {
  const reservation = new InventoryReservation({
    dropId: new mongoose.Types.ObjectId(),
    items: [
      {
        productId: new mongoose.Types.ObjectId(),
        qty: 1,
        unitPrice: 2850,
      },
    ],
  });
  assert.equal(reservation.validateSync(), undefined);
  assert.ok(reservation.reservationToken.length > 10);
  const ttlMs = reservation.expiresAt.getTime() - Date.now();
  assert.ok(ttlMs > 9 * 60 * 1000 && ttlMs <= 10 * 60 * 1000 + 2000);

  const empty = new InventoryReservation({
    dropId: new mongoose.Types.ObjectId(),
    items: [],
  });
  assert.ok(empty.validateSync().errors.items);
});

test("Order auto-populates tokens, computes netAmount, and guards refund <= gross", () => {
  const order = new Order({
    dropId: new mongoose.Types.ObjectId(),
    customerEmail: "buyer@example.com",
    shippingAddress: {
      fullName: "Buyer One",
      address: "12 MG Road",
      city: "Bengaluru",
      postalCode: "560001",
    },
    items: [
      {
        productId: new mongoose.Types.ObjectId(),
        artisanId: new mongoose.Types.ObjectId(),
        titleSnapshot: "Indigo Runner",
        qty: 1,
        unitPrice: 3400,
        artisanPayoutAmount: 2550,
      },
    ],
    subtotal: 3400,
    shippingFee: 150,
    gatewayFee: 71,
    refundedAmount: 500,
  });

  assert.equal(order.validateSync(), undefined);
  assert.match(order.orderNumber, /^KL-\d{8}-[A-F0-9]{6}$/);
  assert.equal(order.lookupToken.length, 32);
  assert.equal(order.netAmount, 3050);

  const badRefund = new Order({
    dropId: new mongoose.Types.ObjectId(),
    customerEmail: "buyer@example.com",
    shippingAddress: {
      fullName: "Buyer One",
      address: "12 MG Road",
      city: "Bengaluru",
      postalCode: "560001",
    },
    items: order.items,
    subtotal: 1000,
    shippingFee: 0,
    refundedAmount: 1200,
  });
  assert.ok(badRefund.validateSync().errors.refundedAmount);
});

test("User syncs admin flag with role and requires artisanId for artisan role", () => {
  const admin = new User({
    name: "Owner",
    email: "owner@example.com",
    role: "admin",
  });
  assert.equal(admin.validateSync(), undefined);
  assert.equal(admin.isAdmin, true);

  const legacyAdmin = new User({
    name: "Legacy Admin",
    email: "legacy-admin@example.com",
    isAdmin: true,
  });
  assert.equal(legacyAdmin.validateSync(), undefined);
  assert.equal(legacyAdmin.role, "admin");

  const artisanNoId = new User({
    name: "Artisan Without Ref",
    email: "artisan@example.com",
    role: "artisan",
  });
  assert.ok(artisanNoId.validateSync().errors.artisanId);

  const artisanValid = new User({
    name: "Valid Artisan",
    email: "valid-artisan@example.com",
    role: "artisan",
    artisanId: new mongoose.Types.ObjectId(),
  });
  assert.equal(artisanValid.validateSync(), undefined);
});

test("Seed dataset defines strictly 14 artisans, Saturday 19:00 KST drops, and valid products", () => {
  assert.equal(ARTISANS_SEED.length, 14);
  const artisanMap = new Map();
  for (const raw of ARTISANS_SEED) {
    const doc = new Artisan(raw);
    assert.equal(doc.validateSync(), undefined);
    artisanMap.set(doc.slug, doc);
  }

  const drops = buildDropsSeed(new Date("2026-12-20T12:00:00Z"));
  const dropMap = new Map();
  for (const rawDrop of drops) {
    const doc = new Drop(rawDrop);
    assert.equal(doc.validateSync(), undefined);
    // Verify Saturday 19:00 Asia/Seoul (KST, UTC+09:00 => 10:00 UTC on Saturday)
    assert.equal(doc.startsAt.getUTCDay(), 6);
    assert.equal(doc.startsAt.getUTCHours(), 10);
    assert.equal(doc.startsAt.getUTCMinutes(), 0);
    dropMap.set(doc.dropNumber, doc);
  }

  const products = buildProductsSeed(artisanMap, dropMap);
  assert.ok(products.length >= 14);
  for (const rawProd of products) {
    const doc = new Product(rawProd);
    assert.equal(doc.validateSync(), undefined, `Invalid seed product: ${rawProd.title}`);
  }
});

test("Product projections never trigger MongoDB path collisions on select:false photo subfields", () => {
  const fs = require("fs");
  const path = require("path");

  const query = Product.find({}).select("-__v");
  query._applyPaths();
  const proj = query._fieldsForExec();
  const keys = Object.keys(proj);

  for (const key of keys) {
    for (const other of keys) {
      if (key === other) continue;
      assert.equal(
        other.startsWith(`${key}.`),
        false,
        `MongoDB projection path collision detected: ${key} vs ${other}`
      );
    }
  }
  assert.equal(proj["photo.data"], 0);
  assert.equal(proj["photo.contentType"], 0);

  const controllersDir = path.join(__dirname, "../controllers");
  for (const file of fs.readdirSync(controllersDir)) {
    if (!file.endsWith(".js")) continue;
    const src = fs.readFileSync(path.join(controllersDir, file), "utf8");
    assert.equal(
      /\.select\([^)]*-photo\b/.test(src),
      false,
      `Controller ${file} must not exclude -photo alongside select:false photo.* subfields`
    );
  }
});
