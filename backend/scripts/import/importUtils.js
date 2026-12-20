const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const slugify = require("slugify");

/**
 * Parses an RFC-4180 CSV string into an array of header-keyed objects.
 */
function parseCsv(content) {
  const clean = content.replace(/^\uFEFF/, "");
  const rows = [];
  let current = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      current.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      current.push(cell.trim());
      rows.push(current);
      current = [];
      cell = "";
      i += 1;
    } else if (ch === "\n") {
      current.push(cell.trim());
      rows.push(current);
      current = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || current.length > 0) {
    current.push(cell.trim());
    rows.push(current);
  }

  const nonEmpty = rows.filter((r) => r.some((v) => v !== ""));
  if (nonEmpty.length === 0) return [];

  const headers = nonEmpty[0];
  return nonEmpty.slice(1).map((vals, idx) => {
    const obj = { __row: idx + 2 };
    headers.forEach((h, colIdx) => {
      obj[h] = vals[colIdx] !== undefined ? vals[colIdx] : "";
    });
    return obj;
  });
}

function loadRecordsFromFile(filePath) {
  const abs = path.resolve(filePath);
  const raw = fs.readFileSync(abs, "utf8");
  if (abs.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`JSON import file ${filePath} must contain a top-level array`);
    }
    return parsed.map((item, idx) => ({ __row: idx + 1, ...item }));
  }
  return parseCsv(raw);
}

function createReport(kind, dryRun) {
  return {
    kind,
    dryRun: Boolean(dryRun),
    created: 0,
    updated: 0,
    skipped: 0,
    validationErrors: [],
  };
}

function parseCliArgs(argv = process.argv.slice(2)) {
  const args = { dryRun: false, file: null, allowRemote: false };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--dry-run") args.dryRun = true;
    else if (tok === "--allow-remote") args.allowRemote = true;
    else if (tok === "--file" && argv[i + 1]) {
      args.file = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

async function ensureLegacyHistoryDrop(DropModel, dryRun = false) {
  const existing = await DropModel.findOne({ slug: "legacy-history" }).lean();
  if (existing) return existing;
  if (dryRun) {
    return {
      _id: new mongoose.Types.ObjectId(),
      dropNumber: 0,
      slug: "legacy-history",
      title: "Legacy Store History",
    };
  }
  // Drop #0 holds historical pre-platform orders & archived legacy SKUs
  return DropModel.create({
    dropNumber: 0,
    title: "Legacy Store History",
    slug: "legacy-history",
    description: "Imported pre-migration catalog and order history.",
    startsAt: new Date("2025-01-04T13:30:00Z"),
    endsAt: new Date("2025-01-06T13:30:00Z"),
    freezeAt: new Date("2025-01-04T11:30:00Z"),
    status: "closed",
  });
}

function makeSlug(text, suffix = "") {
  const base = slugify(String(text || "item"), { lower: true, strict: true });
  return suffix ? `${base}-${slugify(String(suffix), { lower: true, strict: true })}` : base;
}

module.exports = {
  parseCsv,
  loadRecordsFromFile,
  createReport,
  parseCliArgs,
  ensureLegacyHistoryDrop,
  makeSlug,
};
