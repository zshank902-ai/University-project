require("dotenv").config();
const mongoose = require("mongoose");
const defaultModels = require("../../models");
const {
  createReport,
  ensureLegacyHistoryDrop,
  loadRecordsFromFile,
  makeSlug,
  parseCliArgs,
} = require("./importUtils");

async function importProducts(records, { dryRun = false, models = defaultModels } = {}) {
  const { Artisan, Drop, Product } = models;
  const report = createReport("products", dryRun);

  const [artisans, drops] = await Promise.all([
    Artisan.find({}).lean(),
    Drop.find({}).lean(),
  ]);
  const artisanBySlug = new Map(artisans.map((a) => [a.slug, a]));
  const artisanByEmail = new Map(artisans.map((a) => [a.email?.toLowerCase(), a]));
  const dropByNumber = new Map(drops.map((d) => [Number(d.dropNumber), d]));
  const dropBySlug = new Map(drops.map((d) => [d.slug, d]));

  let fallbackDrop = null;

  for (const row of records) {
    const rowLabel = `row ${row.__row ?? "?"}`;
    const legacyId = String(row.legacyId || "").trim();
    const title = String(row.title || row.name || "").trim();
    const category = String(row.category || "").toLowerCase().trim();
    const price = Number(row.price);
    const totalStock = Number(row.totalStock ?? row.stock ?? 0);

    if (!legacyId || !title || !["ceramics", "textiles"].includes(category) || Number.isNaN(price) || price < 0 || !Number.isInteger(totalStock) || totalStock < 0) {
      report.validationErrors.push({
        row: row.__row,
        legacyId,
        reason: "Missing or invalid legacyId, title, category (ceramics|textiles), price, or integer totalStock",
      });
      report.skipped += 1;
      continue;
    }

    const artisan =
      artisanBySlug.get(String(row.artisanSlug || "").toLowerCase().trim()) ||
      artisanByEmail.get(String(row.artisanEmail || "").toLowerCase().trim());

    if (!artisan) {
      report.validationErrors.push({
        row: row.__row,
        legacyId,
        reason: `Unknown artisan (${row.artisanSlug || row.artisanEmail || "missing"})`,
      });
      report.skipped += 1;
      continue;
    }

    let drop =
      dropByNumber.get(Number(row.dropNumber)) ||
      dropBySlug.get(String(row.dropSlug || "").trim());
    if (!drop) {
      if (!fallbackDrop) {
        fallbackDrop = await ensureLegacyHistoryDrop(Drop, dryRun);
      }
      drop = fallbackDrop;
    }

    const availableStock =
      row.availableStock !== undefined && row.availableStock !== ""
        ? Number(row.availableStock)
        : totalStock;

    if (!Number.isInteger(availableStock) || availableStock < 0 || availableStock > totalStock) {
      report.validationErrors.push({
        row: row.__row,
        legacyId,
        reason: "availableStock must be an integer between 0 and totalStock",
      });
      report.skipped += 1;
      continue;
    }

    const isOneOfAKind = String(row.isOneOfAKind).toLowerCase() === "true" || row.isOneOfAKind === true;
    const status = row.status && ["draft", "active", "sold_out", "archived"].includes(row.status)
      ? row.status
      : drop.status === "closed"
      ? "archived"
      : availableStock === 0
      ? "sold_out"
      : "active";

    const existing = await Product.findOne({ legacyId }).lean();
    const payload = {
      title,
      slug: row.slug ? String(row.slug).toLowerCase().trim() : makeSlug(title, legacyId),
      artisanId: artisan._id,
      dropId: drop._id,
      category,
      description: String(row.description || title).trim(),
      dimensions: String(row.dimensions || "").trim(),
      materials: String(row.materials || "").trim(),
      careInstructions: String(row.careInstructions || "").trim(),
      price,
      totalStock,
      availableStock,
      reservedStock: existing ? existing.reservedStock || 0 : 0,
      isOneOfAKind,
      images: row.imageUrl
        ? [{ url: String(row.imageUrl).trim(), alt: title }]
        : [{ url: category === "ceramics" ? "/craft/ceramic-bowl.svg" : "/craft/textile-runner.svg", alt: title }],
      legacyId,
      status,
    };

    if (dryRun) {
      if (existing) report.updated += 1;
      else report.created += 1;
      continue;
    }

    if (existing) {
      await Product.updateOne({ _id: existing._id }, { $set: payload });
      report.updated += 1;
    } else {
      await Product.create(payload);
      report.created += 1;
    }
  }

  return report;
}

if (require.main === module) {
  (async () => {
    const args = parseCliArgs();
    if (!args.file) throw new Error("--file <path.csv|json> is required");
    const dbUrl = process.env.TEST_MONGO_URI || process.env.DB_URL;
    if (!dbUrl) throw new Error("DB_URL or TEST_MONGO_URI required");
    if (!/localhost|127\.0\.0\.1/.test(dbUrl) && !args.allowRemote && !args.dryRun) {
      throw new Error("Pass --allow-remote to write to non-local DB (or use --dry-run)");
    }
    await mongoose.connect(dbUrl);
    try {
      const records = loadRecordsFromFile(args.file);
      const report = await importProducts(records, { dryRun: args.dryRun });
      console.log(JSON.stringify(report, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error("importProducts failed:", err.message);
    process.exit(1);
  });
}

module.exports = { importProducts };
