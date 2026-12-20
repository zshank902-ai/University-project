require("dotenv").config();
const mongoose = require("mongoose");
const defaultModels = require("../../models");
const { calculateItemPayout } = require("../../services/paymentService");
const {
  createReport,
  ensureLegacyHistoryDrop,
  loadRecordsFromFile,
  parseCliArgs,
} = require("./importUtils");

const ALLOWED_STATUSES = new Set([
  "pending_payment",
  "confirmed",
  "packing",
  "shipped",
  "delivered",
  "expired",
  "refunded",
]);

/**
 * Idempotently imports historical orders without ever mutating live Product stock.
 */
async function importOrders(records, { dryRun = false, models = defaultModels } = {}) {
  const { Order, Product, Artisan, Drop, User } = models;
  const report = createReport("orders", dryRun);

  const [products, artisans, drops, users] = await Promise.all([
    Product.find({}).lean(),
    Artisan.find({}).lean(),
    Drop.find({}).lean(),
    User.find({}).lean(),
  ]);

  const productByLegacyId = new Map(
    products.filter((p) => p.legacyId).map((p) => [p.legacyId, p])
  );
  const productBySlug = new Map(products.map((p) => [p.slug, p]));
  const artisanMap = new Map(artisans.map((a) => [String(a._id), a]));
  const dropByNumber = new Map(drops.map((d) => [Number(d.dropNumber), d]));
  const userByEmail = new Map(users.map((u) => [u.email?.toLowerCase(), u]));
  const userByLegacyId = new Map(
    users.filter((u) => u.legacyCustomerId).map((u) => [u.legacyCustomerId, u])
  );

  let fallbackDrop = null;

  for (const row of records) {
    const legacyOrderId = String(row.legacyOrderId || "").trim();
    const customerEmail = String(row.customerEmail || "").toLowerCase().trim();
    const rawItems = Array.isArray(row.items) ? row.items : [];

    if (!legacyOrderId || !customerEmail || rawItems.length === 0) {
      report.validationErrors.push({
        row: row.__row,
        legacyOrderId,
        reason: "legacyOrderId, customerEmail, and non-empty items array are required",
      });
      report.skipped += 1;
      continue;
    }

    const existing = await Order.findOne({ legacyOrderId }).lean();
    if (existing) {
      report.skipped += 1;
      continue;
    }

    const mappedItems = [];
    let itemError = null;
    let computedSubtotal = 0;

    for (const rawItem of rawItems) {
      const product =
        productByLegacyId.get(String(rawItem.legacyProductId || "").trim()) ||
        productBySlug.get(String(rawItem.productSlug || "").trim());

      if (!product) {
        itemError = `Unknown product (${rawItem.legacyProductId || rawItem.productSlug || "missing"})`;
        break;
      }

      const artisan = artisanMap.get(String(product.artisanId));
      const qty = Number(rawItem.qty || 1);
      const unitPrice = Number(rawItem.unitPrice ?? product.price);
      if (!Number.isInteger(qty) || qty < 1 || Number.isNaN(unitPrice) || unitPrice < 0) {
        itemError = `Invalid qty or unitPrice for ${product.title}`;
        break;
      }

      computedSubtotal += unitPrice * qty;
      mappedItems.push({
        productId: product._id,
        artisanId: product.artisanId,
        titleSnapshot: rawItem.titleSnapshot || product.title,
        qty,
        unitPrice,
        artisanPayoutAmount:
          rawItem.artisanPayoutAmount !== undefined
            ? Number(rawItem.artisanPayoutAmount)
            : calculateItemPayout(unitPrice, qty, artisan || { commissionRate: 70 }),
      });
    }

    if (itemError) {
      report.validationErrors.push({
        row: row.__row,
        legacyOrderId,
        reason: itemError,
      });
      report.skipped += 1;
      continue;
    }

    let drop = dropByNumber.get(Number(row.dropNumber));
    if (!drop) {
      if (!fallbackDrop) {
        fallbackDrop = await ensureLegacyHistoryDrop(Drop, dryRun);
      }
      drop = fallbackDrop;
    }

    const user =
      userByLegacyId.get(String(row.legacyCustomerId || "").trim()) ||
      userByEmail.get(customerEmail) ||
      null;

    const subtotal = row.subtotal !== undefined ? Number(row.subtotal) : computedSubtotal;
    const shippingFee = Number(row.shippingFee || 0);
    const gatewayFee = Number(row.gatewayFee || 0);
    const refundedAmount = Number(row.refundedAmount || 0);
    const gross = subtotal + shippingFee;
    const netAmount = Math.max(0, Number((gross - refundedAmount).toFixed(2)));
    const status = ALLOWED_STATUSES.has(row.status) ? row.status : "delivered";

    if (dryRun) {
      report.created += 1;
      continue;
    }

    await Order.create({
      orderNumber: row.orderNumber || `KL-LEG-${legacyOrderId}`,
      dropId: drop._id,
      userId: user?._id || undefined,
      customerEmail,
      customerName: row.customerName || user?.name || "Imported Customer",
      shippingAddress: row.shippingAddress || {
        fullName: row.customerName || user?.name || "Imported Customer",
        phoneNumber: row.phone || user?.phone || "",
        address: row.address || user?.address || "Imported legacy address",
        city: row.city || "Bengaluru",
        state: row.state || "",
        postalCode: row.postalCode || "560001",
      },
      items: mappedItems,
      subtotal,
      shippingFee,
      gatewayFee,
      refundedAmount,
      netAmount,
      paymentGateway: "legacy",
      idempotencyKey: `legacy_${legacyOrderId}`,
      legacyOrderId,
      isLegacyImport: true,
      status,
      trackingNumber: row.trackingNumber || "",
      carrier: row.carrier || "",
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
    });

    report.created += 1;
  }

  return report;
}

if (require.main === module) {
  (async () => {
    const args = parseCliArgs();
    if (!args.file) throw new Error("--file <path.json> is required");
    const dbUrl = process.env.TEST_MONGO_URI || process.env.DB_URL;
    if (!dbUrl) throw new Error("DB_URL or TEST_MONGO_URI required");
    if (!/localhost|127\.0\.0\.1/.test(dbUrl) && !args.allowRemote && !args.dryRun) {
      throw new Error("Pass --allow-remote to write to non-local DB (or use --dry-run)");
    }
    await mongoose.connect(dbUrl);
    try {
      const records = loadRecordsFromFile(args.file);
      const report = await importOrders(records, { dryRun: args.dryRun });
      console.log(JSON.stringify(report, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error("importOrders failed:", err.message);
    process.exit(1);
  });
}

module.exports = { importOrders };
