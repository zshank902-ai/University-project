require("dotenv").config();
const mongoose = require("mongoose");
const defaultModels = require("../../models");
const {
  createReport,
  loadRecordsFromFile,
  parseCliArgs,
} = require("./importUtils");

async function importCustomers(records, { dryRun = false, models = defaultModels } = {}) {
  const { User } = models;
  const report = createReport("customers", dryRun);
  const seenEmails = new Set();

  for (const row of records) {
    const email = String(row.email || "").toLowerCase().trim();
    const name = String(row.name || "").trim();
    const legacyCustomerId = String(row.legacyCustomerId || "").trim();

    if (!email || !email.includes("@") || !name) {
      report.validationErrors.push({
        row: row.__row,
        email,
        reason: "Valid email and name are required",
      });
      report.skipped += 1;
      continue;
    }

    if (seenEmails.has(email)) {
      report.skipped += 1;
      continue;
    }
    seenEmails.add(email);

    const existing = await User.findOne({ email }).lean();

    if (dryRun) {
      if (existing) report.updated += 1;
      else report.created += 1;
      continue;
    }

    if (existing) {
      // Never overwrite an activated user's password or requiresPasswordReset=false state
      await User.updateOne(
        { _id: existing._id },
        {
          $set: {
            name: existing.name || name,
            phone: String(row.phone || existing.phone || ""),
            address: String(row.address || existing.address || ""),
            legacyCustomerId: existing.legacyCustomerId || legacyCustomerId || undefined,
          },
        }
      );
      report.updated += 1;
    } else {
      await User.create({
        name,
        email,
        phone: String(row.phone || "").trim(),
        address: String(row.address || "").trim(),
        role: "customer",
        isAdmin: false,
        requiresPasswordReset: true,
        legacyCustomerId: legacyCustomerId || undefined,
      });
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
      const report = await importCustomers(records, { dryRun: args.dryRun });
      console.log(JSON.stringify(report, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error("importCustomers failed:", err.message);
    process.exit(1);
  });
}

module.exports = { importCustomers };
