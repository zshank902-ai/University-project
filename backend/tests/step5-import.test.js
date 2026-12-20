process.env.NODE_ENV = "test";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const bcrypt = require("bcrypt");

const { loadRecordsFromFile, parseCsv } = require("../scripts/import/importUtils");
const { importProducts } = require("../scripts/import/importProducts");
const { importCustomers } = require("../scripts/import/importCustomers");
const { importOrders } = require("../scripts/import/importOrders");
const { createAtomicTestModels } = require("./helpers/atomicTestDb");

test("RFC-4180 CSV parser preserves quoted commas and strips BOM", () => {
  const rows = parseCsv('\uFEFFid,title,notes\n1,"Bowl, Wood Ash","Line ""A"""\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Bowl, Wood Ash");
  assert.equal(rows[0].notes, 'Line "A"');
});

test("Legacy import pipeline supports --dry-run, idempotency, and leaves live stock untouched", async () => {
  const models = createAtomicTestModels();
  await models.Artisan.create({
    name: "Asha Rao Studio",
    slug: "asha-rao-studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@kilnandloom.shop",
  });
  await models.Artisan.create({
    name: "Meera Handloom",
    slug: "meera-handloom",
    craftType: "textiles",
    commissionRate: 75,
    email: "meera@kilnandloom.shop",
  });
  const drop41 = await models.Drop.create({
    dropNumber: 41,
    title: "Solstice Drop",
    slug: "drop-41",
    startsAt: new Date("2026-12-12T13:30:00Z"),
    endsAt: new Date("2026-12-14T13:30:00Z"),
    freezeAt: new Date("2026-12-12T11:30:00Z"),
    status: "closed",
  });

  // Live product that MUST remain untouched by historical order imports
  const liveProd = await models.Product.create({
    title: "Live Bowl",
    slug: "live-bowl",
    artisanId: models.stores.artisans[0]._id,
    dropId: drop41._id,
    category: "ceramics",
    price: 2500,
    totalStock: 5,
    availableStock: 5,
    reservedStock: 0,
    legacyId: "LIVE-KEEP-5",
    status: "active",
  });

  const prodRows = loadRecordsFromFile(
    path.join(__dirname, "../scripts/import/fixtures/products.csv")
  );
  const custRows = loadRecordsFromFile(
    path.join(__dirname, "../scripts/import/fixtures/customers.csv")
  );
  const orderRows = loadRecordsFromFile(
    path.join(__dirname, "../scripts/import/fixtures/orders.json")
  );

  // 1) Dry-run writes 0 records
  const dryProd = await importProducts(prodRows, { dryRun: true, models });
  assert.equal(dryProd.created, 2);
  assert.equal(models.stores.products.length, 1);

  // 2) Live import products + rerun idempotency
  const prodRun1 = await importProducts(prodRows, { dryRun: false, models });
  assert.equal(prodRun1.created, 2);
  assert.equal(models.stores.products.length, 3);

  const prodRun2 = await importProducts(prodRows, { dryRun: false, models });
  assert.equal(prodRun2.created, 0);
  assert.equal(prodRun2.updated, 2);
  assert.equal(models.stores.products.length, 3);

  // 3) Customers import deduplicates emails and sets requiresPasswordReset: true
  const custRun1 = await importCustomers(custRows, { dryRun: false, models });
  assert.equal(custRun1.created, 2);
  assert.equal(custRun1.skipped, 1);
  assert.equal(models.stores.users[0].requiresPasswordReset, true);

  // Simulate Riya activating her account; re-running import must NOT wipe her password
  const activeHash = await bcrypt.hash("MySecretPass1!", 10);
  await models.User.updateOne(
    { email: "riya.sen@example.com" },
    { $set: { password: activeHash, requiresPasswordReset: false } }
  );
  await importCustomers(custRows, { dryRun: false, models });
  const riyaAfter = await models.User.findOne({ email: "riya.sen@example.com" });
  assert.equal(riyaAfter.requiresPasswordReset, false);
  assert.equal(riyaAfter.password, activeHash);

  // 4) Orders import links user & product, skips duplicates on re-run, and leaves live stock unchanged
  const orderRun1 = await importOrders(orderRows, { dryRun: false, models });
  assert.equal(orderRun1.created, 1);
  assert.equal(models.stores.orders[0].isLegacyImport, true);
  assert.equal(String(models.stores.orders[0].userId), String(riyaAfter._id));

  const orderRun2 = await importOrders(orderRows, { dryRun: false, models });
  assert.equal(orderRun2.created, 0);
  assert.equal(orderRun2.skipped, 1);

  const liveProdAfter = await models.Product.findById(liveProd._id);
  assert.equal(liveProdAfter.availableStock, 5);
});
