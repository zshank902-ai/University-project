const ExcelJS = require("exceljs");
const defaultModels = require("../models");

const SETTLED_ORDER_STATUSES = ["confirmed", "packing", "shipped", "delivered", "refunded"];

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function sumDropExpenses(expenses = {}) {
  return round2(
    (expenses.packaging || 0) +
      (expenses.shippingSubsidy || 0) +
      (expenses.marketing || 0) +
      (expenses.hostingAllocation || 0) +
      (expenses.otherAmount || 0)
  );
}

/**
 * Computes drop-level P&L and per-artisan payout ledger.
 */
function computeDropPnL(drop, orders = [], artisans = [], products = []) {
  const artisanMap = new Map(artisans.map((a) => [String(a._id), a]));
  const artisanStats = new Map();

  for (const artisan of artisans) {
    artisanStats.set(String(artisan._id), {
      artisanId: String(artisan._id),
      name: artisan.name,
      slug: artisan.slug,
      craftType: artisan.craftType,
      commissionRate: artisan.commissionRate,
      unitsSold: 0,
      grossItemSales: 0,
      payoutOwed: 0,
      remainingAvailableUnits: 0,
    });
  }

  for (const prod of products) {
    const entry = artisanStats.get(String(prod.artisanId));
    if (entry) {
      entry.remainingAvailableUnits += prod.availableStock || 0;
    }
  }

  let grossSales = 0;
  let shippingCollected = 0;
  let refundsTotal = 0;
  let gatewayFeesTotal = 0;
  let artisanPayoutTotal = 0;
  let settledOrdersCount = 0;
  let refundedOrdersCount = 0;
  let totalUnitsSold = 0;

  for (const order of orders) {
    if (!SETTLED_ORDER_STATUSES.includes(order.status)) {
      continue;
    }
    settledOrdersCount += 1;
    const subtotal = order.subtotal || 0;
    const shipping = order.shippingFee || 0;
    const gross = subtotal + shipping;
    const refunded = order.refundedAmount || 0;
    const activeRatio = gross > 0 ? Math.max(0, (gross - refunded) / gross) : 0;

    grossSales += gross;
    shippingCollected += shipping;
    refundsTotal += refunded;
    gatewayFeesTotal += order.gatewayFee || 0;
    if (order.status === "refunded" || refunded > 0) {
      refundedOrdersCount += 1;
    }

    for (const item of order.items || []) {
      const payout = round2((item.artisanPayoutAmount || 0) * activeRatio);
      const itemGross = round2((item.unitPrice || 0) * (item.qty || 0) * activeRatio);
      const units = activeRatio > 0 ? item.qty || 0 : 0;

      artisanPayoutTotal += payout;
      totalUnitsSold += units;

      const key = String(item.artisanId);
      let entry = artisanStats.get(key);
      if (!entry) {
        const a = artisanMap.get(key);
        entry = {
          artisanId: key,
          name: a?.name || "Unknown Artisan",
          slug: a?.slug || "",
          craftType: a?.craftType || "ceramics",
          commissionRate: a?.commissionRate || 70,
          unitsSold: 0,
          grossItemSales: 0,
          payoutOwed: 0,
          remainingAvailableUnits: 0,
        };
        artisanStats.set(key, entry);
      }
      entry.unitsSold += units;
      entry.grossItemSales = round2(entry.grossItemSales + itemGross);
      entry.payoutOwed = round2(entry.payoutOwed + payout);
    }
  }

  grossSales = round2(grossSales);
  shippingCollected = round2(shippingCollected);
  refundsTotal = round2(refundsTotal);
  const netCollected = round2(grossSales - refundsTotal);
  gatewayFeesTotal = round2(gatewayFeesTotal);
  artisanPayoutTotal = round2(artisanPayoutTotal);

  const expenses = drop?.expenses || {};
  const operatingExpensesTotal = sumDropExpenses(expenses);
  const netProfit = round2(
    netCollected - gatewayFeesTotal - artisanPayoutTotal - operatingExpensesTotal
  );
  const marginPercent = netCollected > 0 ? round2((netProfit / netCollected) * 100) : 0;

  return {
    dropId: drop ? String(drop._id) : null,
    dropNumber: drop?.dropNumber || null,
    title: drop?.title || "",
    startsAt: drop?.startsAt || null,
    status: drop?.status || "draft",
    settledOrdersCount,
    refundedOrdersCount,
    totalUnitsSold,
    grossSales,
    shippingCollected,
    refundsTotal,
    netCollected,
    gatewayFeesTotal,
    artisanPayoutTotal,
    expenses: {
      packaging: round2(expenses.packaging),
      shippingSubsidy: round2(expenses.shippingSubsidy),
      marketing: round2(expenses.marketing),
      hostingAllocation: round2(expenses.hostingAllocation),
      otherAmount: round2(expenses.otherAmount),
      otherNotes: expenses.otherNotes || "",
      total: operatingExpensesTotal,
    },
    netProfit,
    marginPercent,
    artisanBreakdown: Array.from(artisanStats.values()).sort((a, b) =>
      b.payoutOwed - a.payoutOwed || a.name.localeCompare(b.name)
    ),
  };
}

async function computeMonthlyReport({ year, month, models = defaultModels }) {
  const { Drop, Order, Artisan, Product } = models;
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 1, 0, 0, 0));

  const [drops, artisans] = await Promise.all([
    Drop.find({ startsAt: { $gte: start, $lt: end } }).sort({ startsAt: 1 }).lean(),
    Artisan.find({}).sort({ name: 1 }).lean(),
  ]);

  const dropIds = drops.map((d) => d._id);
  const [orders, products] = await Promise.all([
    Order.find({ dropId: { $in: dropIds }, status: { $in: SETTLED_ORDER_STATUSES } }).lean(),
    Product.find({ dropId: { $in: dropIds } }).lean(),
  ]);

  const ordersByDrop = new Map();
  for (const o of orders) {
    const key = String(o.dropId);
    if (!ordersByDrop.has(key)) ordersByDrop.set(key, []);
    ordersByDrop.get(key).push(o);
  }
  const productsByDrop = new Map();
  for (const p of products) {
    const key = String(p.dropId);
    if (!productsByDrop.has(key)) productsByDrop.set(key, []);
    productsByDrop.get(key).push(p);
  }

  const dropReports = drops.map((drop) =>
    computeDropPnL(
      drop,
      ordersByDrop.get(String(drop._id)) || [],
      artisans,
      productsByDrop.get(String(drop._id)) || []
    )
  );

  const monthlyTotals = {
    year,
    month,
    dropsCount: dropReports.length,
    settledOrdersCount: 0,
    totalUnitsSold: 0,
    grossSales: 0,
    refundsTotal: 0,
    netCollected: 0,
    gatewayFeesTotal: 0,
    artisanPayoutTotal: 0,
    hostingAllocationTotal: 0,
    operatingExpensesTotal: 0,
    netProfit: 0,
  };

  const artisanMonthlyMap = new Map(
    artisans.map((a) => [
      String(a._id),
      {
        artisanId: String(a._id),
        name: a.name,
        craftType: a.craftType,
        commissionRate: a.commissionRate,
        unitsSold: 0,
        grossItemSales: 0,
        payoutOwed: 0,
      },
    ])
  );

  for (const rep of dropReports) {
    monthlyTotals.settledOrdersCount += rep.settledOrdersCount;
    monthlyTotals.totalUnitsSold += rep.totalUnitsSold;
    monthlyTotals.grossSales = round2(monthlyTotals.grossSales + rep.grossSales);
    monthlyTotals.refundsTotal = round2(monthlyTotals.refundsTotal + rep.refundsTotal);
    monthlyTotals.netCollected = round2(monthlyTotals.netCollected + rep.netCollected);
    monthlyTotals.gatewayFeesTotal = round2(monthlyTotals.gatewayFeesTotal + rep.gatewayFeesTotal);
    monthlyTotals.artisanPayoutTotal = round2(monthlyTotals.artisanPayoutTotal + rep.artisanPayoutTotal);
    monthlyTotals.hostingAllocationTotal = round2(
      monthlyTotals.hostingAllocationTotal + rep.expenses.hostingAllocation
    );
    monthlyTotals.operatingExpensesTotal = round2(
      monthlyTotals.operatingExpensesTotal + rep.expenses.total
    );
    monthlyTotals.netProfit = round2(monthlyTotals.netProfit + rep.netProfit);

    for (const row of rep.artisanBreakdown) {
      const target = artisanMonthlyMap.get(row.artisanId);
      if (target) {
        target.unitsSold += row.unitsSold;
        target.grossItemSales = round2(target.grossItemSales + row.grossItemSales);
        target.payoutOwed = round2(target.payoutOwed + row.payoutOwed);
      }
    }
  }

  return {
    totals: monthlyTotals,
    drops: dropReports,
    artisanPayouts: Array.from(artisanMonthlyMap.values()),
    orders,
  };
}

const KRW_NUM_FMT = '₩#,##0;(₩#,##0);"-"';
const INT_NUM_FMT = '#,##0;(#,##0);"-"';
const PCT_NUM_FMT = "0.0%";

const STYLE_BANNER_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF2B2723" },
};
const STYLE_HEADER_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF3E5C47" },
};
const STYLE_TOTAL_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFAF6F0" },
};
const STYLE_BORDER_THIN = { style: "thin", color: { argb: "FFD6CFC4" } };
const STYLE_BORDER_DOUBLE = { style: "double", color: { argb: "FF2B2723" } };

function formatKstTimestamp(dateVal) {
  if (!dateVal) return "";
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return "";
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return `${kst.toISOString().slice(0, 19).replace("T", " ")} KST`;
}

function styleBannerRow(sheet, rowNumber, colCount) {
  const row = sheet.getRow(rowNumber);
  row.height = 24;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.fill = STYLE_BANNER_FILL;
    cell.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  }
}

function styleHeaderRow(sheet, rowNumber, colCount, rightAlignedFromCol = null) {
  const row = sheet.getRow(rowNumber);
  row.height = 22;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.fill = STYLE_HEADER_FILL;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.alignment = {
      vertical: "middle",
      horizontal: rightAlignedFromCol && c >= rightAlignedFromCol ? "right" : "left",
    };
  }
}

function styleTotalRow(sheet, rowNumber, colCount) {
  const row = sheet.getRow(rowNumber);
  row.height = 21;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.fill = STYLE_TOTAL_FILL;
    cell.font = { bold: true, size: 10, color: { argb: "FF1C1917" } };
    cell.border = {
      top: STYLE_BORDER_THIN,
      bottom: STYLE_BORDER_DOUBLE,
    };
  }
}

function applyDataRowBorders(row, colCount) {
  for (let c = 1; c <= colCount; c += 1) {
    row.getCell(c).border = { bottom: STYLE_BORDER_THIN };
  }
}

function autoFitColumns(sheet, minWidths = {}) {
  sheet.columns.forEach((column, idx) => {
    let maxLen = minWidths[idx + 1] || 12;
    column.eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      // Skip row 1-2 banner/subtitle prose so tables keep tight widths
      if (rowNumber <= 2) return;
      const val = cell.value;
      const str =
        val && typeof val === "object" && "result" in val
          ? String(val.result ?? "")
          : String(val ?? "");
      maxLen = Math.max(maxLen, str.length + 4);
    });
    column.width = Math.min(Math.max(maxLen, 12), 38);
  });
}

async function generateMonthlyAccountantExcel({ year, month, models = defaultModels }) {
  const report = await computeMonthlyReport({ year, month, models });
  const { totals, drops, artisanPayouts, orders } = report;
  const period = `${year}-${String(month).padStart(2, "0")}`;
  const dropNumberById = new Map(drops.map((d) => [String(d.dropId), d.dropNumber]));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Kiln & Loom";
  workbook.created = new Date();
  workbook.properties.date1904 = false;

  // Sheet 1: Executive Summary
  const summarySheet = workbook.addWorksheet("Executive Summary", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  summarySheet.addRow([
    "KILN & LOOM — MONTHLY ACCOUNTANT STATEMENT",
    period,
    "Currency: KRW | Timezone: Asia/Seoul (KST)",
  ]);
  styleBannerRow(summarySheet, 1, 3);
  summarySheet.addRow([
    "Accrual summary reconciled across Drops, 14 Artisans, and Settled Orders.",
  ]);
  summarySheet.getRow(2).font = { italic: true, size: 10, color: { argb: "FF57534E" } };
  summarySheet.addRow([]);
  summarySheet.addRow(["Metric", "Amount / Count", "Accounting Notes"]);
  styleHeaderRow(summarySheet, 4, 3, 2);
  summarySheet.getCell("C4").alignment = { vertical: "middle", horizontal: "left" };

  const dropsStart = 5;
  const dropsEnd = 4 + drops.length;
  const artStart = 5;
  const artEnd = 4 + artisanPayouts.length;
  const hasDrops = drops.length > 0;
  const hasArtisans = artisanPayouts.length > 0;

  const netMarginRatio =
    totals.netCollected > 0 ? Number((totals.netProfit / totals.netCollected).toFixed(4)) : 0;

  const summaryRows = [
    [
      "Drops Run",
      hasDrops
        ? { formula: `COUNTA('Drop P&L'!A${dropsStart}:A${dropsEnd})`, result: totals.dropsCount }
        : 0,
      "Weekend drops scheduled in selected month",
      INT_NUM_FMT,
      false,
    ],
    [
      "Settled Orders",
      hasDrops
        ? { formula: `SUM('Drop P&L'!E${dropsStart}:E${dropsEnd})`, result: totals.settledOrdersCount }
        : 0,
      "Confirmed, packing, shipped, delivered, or refunded orders",
      INT_NUM_FMT,
      false,
    ],
    [
      "Units Sold",
      hasArtisans
        ? { formula: `SUM('Artisan Payouts'!D${artStart}:D${artEnd})`, result: totals.totalUnitsSold }
        : 0,
      "Total net units sold across 14 artisan studios",
      INT_NUM_FMT,
      false,
    ],
    [
      "Gross Sales",
      hasDrops
        ? { formula: `SUM('Drop P&L'!F${dropsStart}:F${dropsEnd})`, result: totals.grossSales }
        : 0,
      "Item subtotal + shipping collected prior to refunds",
      KRW_NUM_FMT,
      false,
    ],
    [
      "Refunds",
      hasDrops
        ? { formula: `SUM('Drop P&L'!G${dropsStart}:G${dropsEnd})`, result: totals.refundsTotal }
        : 0,
      "Full and partial customer refunds issued",
      KRW_NUM_FMT,
      false,
    ],
    [
      "Net Collected",
      { formula: "B8-B9", result: totals.netCollected },
      "Gross Sales minus Refunds",
      KRW_NUM_FMT,
      true,
    ],
    [
      "Gateway Fees",
      hasDrops
        ? { formula: `SUM('Drop P&L'!I${dropsStart}:I${dropsEnd})`, result: totals.gatewayFeesTotal }
        : 0,
      "Payment processor fees deducted per order",
      KRW_NUM_FMT,
      false,
    ],
    [
      "Artisan Payouts",
      hasArtisans
        ? { formula: `SUM('Artisan Payouts'!F${artStart}:F${artEnd})`, result: totals.artisanPayoutTotal }
        : 0,
      "Prorated consignment payouts owed across 14 artisans",
      KRW_NUM_FMT,
      false,
    ],
    [
      "Hosting Allocation",
      hasDrops
        ? { formula: `SUM('Drop P&L'!N${dropsStart}:N${dropsEnd})`, result: totals.hostingAllocationTotal }
        : 0,
      "Predictable fixed monthly server/DB/CDN allocation",
      KRW_NUM_FMT,
      false,
    ],
    [
      "Total Operating Expenses",
      hasDrops
        ? { formula: `SUM('Drop P&L'!P${dropsStart}:P${dropsEnd})`, result: totals.operatingExpensesTotal }
        : 0,
      "Packaging + Shipping Subsidy + Marketing + Hosting + Other",
      KRW_NUM_FMT,
      false,
    ],
    [
      "Net Profit",
      { formula: "B10-B11-B12-B14", result: totals.netProfit },
      "Net Collected minus Gateway Fees, Artisan Payouts, and Operating Expenses",
      KRW_NUM_FMT,
      true,
    ],
    [
      "Net Margin %",
      { formula: "IF(B10=0,0,B15/B10)", result: netMarginRatio },
      "Net Profit / Net Collected",
      PCT_NUM_FMT,
      true,
    ],
  ];

  summaryRows.forEach(([metric, val, note, numFmt, isHighlight]) => {
    const row = summarySheet.addRow([metric, val, note]);
    row.getCell(2).numFmt = numFmt;
    row.getCell(2).alignment = { horizontal: "right" };
    if (isHighlight) {
      row.font = { bold: true, size: 10, color: { argb: "FF1C1917" } };
      row.getCell(1).fill = STYLE_TOTAL_FILL;
      row.getCell(2).fill = STYLE_TOTAL_FILL;
      row.getCell(3).fill = STYLE_TOTAL_FILL;
    }
    applyDataRowBorders(row, 3);
  });
  autoFitColumns(summarySheet, { 1: 28, 2: 20, 3: 54 });
  summarySheet.getColumn(3).width = 56;

  // Sheet 2: Drop P&L
  const dropSheet = workbook.addWorksheet("Drop P&L", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  dropSheet.addRow(["DROP-BY-DROP PROFIT & LOSS LEDGER", period, "Currency: KRW", "Timezone: Asia/Seoul (KST)"]);
  styleBannerRow(dropSheet, 1, 18);
  dropSheet.addRow(["Per-drop revenue, refunds, gateway fees, artisan consignment payouts, and operating costs."]);
  dropSheet.getRow(2).font = { italic: true, size: 10, color: { argb: "FF57534E" } };
  dropSheet.addRow([]);
  dropSheet.addRow([
    "Drop #",
    "Drop Title",
    "Starts At (KST)",
    "Status",
    "Orders",
    "Gross Sales",
    "Refunds",
    "Net Collected",
    "Gateway Fees",
    "Artisan Payouts",
    "Packaging",
    "Shipping Subsidy",
    "Marketing",
    "Hosting Allocation",
    "Other Expenses",
    "Total Expenses",
    "Net Profit",
    "Margin %",
  ]);
  styleHeaderRow(dropSheet, 4, 18, 5);
  dropSheet.autoFilter = "A4:R4";

  drops.forEach((d, idx) => {
    const r = 5 + idx;
    const dropMarginRatio = d.netCollected > 0 ? Number((d.netProfit / d.netCollected).toFixed(4)) : 0;
    const row = dropSheet.addRow([
      d.dropNumber,
      d.title,
      formatKstTimestamp(d.startsAt),
      d.status,
      d.settledOrdersCount,
      d.grossSales,
      d.refundsTotal,
      { formula: `F${r}-G${r}`, result: d.netCollected },
      d.gatewayFeesTotal,
      d.artisanPayoutTotal,
      d.expenses.packaging,
      d.expenses.shippingSubsidy,
      d.expenses.marketing,
      d.expenses.hostingAllocation,
      d.expenses.otherAmount,
      { formula: `SUM(K${r}:O${r})`, result: d.expenses.total },
      { formula: `H${r}-I${r}-J${r}-P${r}`, result: d.netProfit },
      { formula: `IF(H${r}=0,0,Q${r}/H${r})`, result: dropMarginRatio },
    ]);
    row.getCell(5).numFmt = INT_NUM_FMT;
    for (let c = 6; c <= 17; c += 1) {
      row.getCell(c).numFmt = KRW_NUM_FMT;
    }
    row.getCell(18).numFmt = PCT_NUM_FMT;
    applyDataRowBorders(row, 18);
  });

  if (hasDrops) {
    const totRowNum = 5 + drops.length;
    const packagingTotal = round2(drops.reduce((sum, d) => sum + (d.expenses.packaging || 0), 0));
    const shippingSubTotal = round2(drops.reduce((sum, d) => sum + (d.expenses.shippingSubsidy || 0), 0));
    const marketingTotal = round2(drops.reduce((sum, d) => sum + (d.expenses.marketing || 0), 0));
    const otherTotal = round2(drops.reduce((sum, d) => sum + (d.expenses.otherAmount || 0), 0));

    const totRow = dropSheet.addRow([
      "TOTAL",
      `${drops.length} drop(s)`,
      "",
      "",
      { formula: `SUM(E5:E${dropsEnd})`, result: totals.settledOrdersCount },
      { formula: `SUM(F5:F${dropsEnd})`, result: totals.grossSales },
      { formula: `SUM(G5:G${dropsEnd})`, result: totals.refundsTotal },
      { formula: `SUM(H5:H${dropsEnd})`, result: totals.netCollected },
      { formula: `SUM(I5:I${dropsEnd})`, result: totals.gatewayFeesTotal },
      { formula: `SUM(J5:J${dropsEnd})`, result: totals.artisanPayoutTotal },
      { formula: `SUM(K5:K${dropsEnd})`, result: packagingTotal },
      { formula: `SUM(L5:L${dropsEnd})`, result: shippingSubTotal },
      { formula: `SUM(M5:M${dropsEnd})`, result: marketingTotal },
      { formula: `SUM(N5:N${dropsEnd})`, result: totals.hostingAllocationTotal },
      { formula: `SUM(O5:O${dropsEnd})`, result: otherTotal },
      { formula: `SUM(P5:P${dropsEnd})`, result: totals.operatingExpensesTotal },
      { formula: `SUM(Q5:Q${dropsEnd})`, result: totals.netProfit },
      { formula: `IF(H${totRowNum}=0,0,Q${totRowNum}/H${totRowNum})`, result: netMarginRatio },
    ]);
    totRow.getCell(5).numFmt = INT_NUM_FMT;
    for (let c = 6; c <= 17; c += 1) {
      totRow.getCell(c).numFmt = KRW_NUM_FMT;
    }
    totRow.getCell(18).numFmt = PCT_NUM_FMT;
    styleTotalRow(dropSheet, totRowNum, 18);
  }
  autoFitColumns(dropSheet, { 2: 28, 3: 24 });

  // Sheet 3: Artisan Payouts
  const artisanSheet = workbook.addWorksheet("Artisan Payouts", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  artisanSheet.addRow(["14-ARTISAN CONSIGNMENT PAYOUT LEDGER", period, "Currency: KRW"]);
  styleBannerRow(artisanSheet, 1, 6);
  artisanSheet.addRow(["Artisan share percentages apply to fulfilled/settled items and prorate automatically on refunds."]);
  artisanSheet.getRow(2).font = { italic: true, size: 10, color: { argb: "FF57534E" } };
  artisanSheet.addRow([]);
  artisanSheet.addRow([
    "Artisan Name",
    "Craft Type",
    "Commission %",
    "Units Sold",
    "Gross Item Sales",
    "Payout Owed",
  ]);
  styleHeaderRow(artisanSheet, 4, 6, 3);
  artisanSheet.autoFilter = "A4:F4";

  artisanPayouts.forEach((a) => {
    const row = artisanSheet.addRow([
      a.name,
      a.craftType,
      Number(((a.commissionRate || 0) / 100).toFixed(4)),
      a.unitsSold,
      a.grossItemSales,
      a.payoutOwed,
    ]);
    row.getCell(3).numFmt = PCT_NUM_FMT;
    row.getCell(4).numFmt = INT_NUM_FMT;
    row.getCell(5).numFmt = KRW_NUM_FMT;
    row.getCell(6).numFmt = KRW_NUM_FMT;
    applyDataRowBorders(row, 6);
  });

  if (hasArtisans) {
    const artTotRowNum = 5 + artisanPayouts.length;
    const grossItemSalesTotal = round2(
      artisanPayouts.reduce((sum, a) => sum + (a.grossItemSales || 0), 0)
    );
    const artTotRow = artisanSheet.addRow([
      "TOTAL",
      `${artisanPayouts.length} studios`,
      "",
      { formula: `SUM(D5:D${artEnd})`, result: totals.totalUnitsSold },
      { formula: `SUM(E5:E${artEnd})`, result: grossItemSalesTotal },
      { formula: `SUM(F5:F${artEnd})`, result: totals.artisanPayoutTotal },
    ]);
    artTotRow.getCell(4).numFmt = INT_NUM_FMT;
    artTotRow.getCell(5).numFmt = KRW_NUM_FMT;
    artTotRow.getCell(6).numFmt = KRW_NUM_FMT;
    styleTotalRow(artisanSheet, artTotRowNum, 6);
  }
  autoFitColumns(artisanSheet, { 1: 26, 2: 14, 3: 15, 4: 13, 5: 18, 6: 18 });

  // Sheet 4: Order Ledger
  const orderSheet = workbook.addWorksheet("Order Ledger", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  orderSheet.addRow(["ORDER-LEVEL AUDIT LEDGER", period, "Currency: KRW", "Timezone: Asia/Seoul (KST)"]);
  styleBannerRow(orderSheet, 1, 11);
  orderSheet.addRow(["Every settled order recorded with payment gateway fee and refund reconciliation."]);
  orderSheet.getRow(2).font = { italic: true, size: 10, color: { argb: "FF57534E" } };
  orderSheet.addRow([]);
  orderSheet.addRow([
    "Order Number",
    "Drop #",
    "Date (KST)",
    "Status",
    "Gateway",
    "Currency",
    "Subtotal",
    "Shipping Fee",
    "Gateway Fee",
    "Refunded",
    "Net Collected",
  ]);
  styleHeaderRow(orderSheet, 4, 11, 7);
  orderSheet.autoFilter = "A4:K4";

  orders.forEach((o, idx) => {
    const r = 5 + idx;
    const expectedNet = Math.max(0, round2((o.subtotal || 0) + (o.shippingFee || 0) - (o.refundedAmount || 0)));
    const row = orderSheet.addRow([
      o.orderNumber,
      dropNumberById.get(String(o.dropId)) ?? "",
      formatKstTimestamp(o.createdAt),
      o.status,
      o.paymentGateway,
      o.currency || "KRW",
      o.subtotal || 0,
      o.shippingFee || 0,
      o.gatewayFee || 0,
      o.refundedAmount || 0,
      { formula: `G${r}+H${r}-J${r}`, result: expectedNet },
    ]);
    for (let c = 7; c <= 11; c += 1) {
      row.getCell(c).numFmt = KRW_NUM_FMT;
    }
    applyDataRowBorders(row, 11);
  });

  if (orders.length > 0) {
    const ordersEnd = 4 + orders.length;
    const orderTotRowNum = 5 + orders.length;
    const subtotalSum = round2(orders.reduce((sum, o) => sum + (o.subtotal || 0), 0));
    const shippingSum = round2(orders.reduce((sum, o) => sum + (o.shippingFee || 0), 0));
    const gatewaySum = round2(orders.reduce((sum, o) => sum + (o.gatewayFee || 0), 0));
    const refundedSum = round2(orders.reduce((sum, o) => sum + (o.refundedAmount || 0), 0));
    const netSum = round2(
      orders.reduce(
        (sum, o) => sum + Math.max(0, (o.subtotal || 0) + (o.shippingFee || 0) - (o.refundedAmount || 0)),
        0
      )
    );
    const orderTotRow = orderSheet.addRow([
      `TOTAL (${orders.length} orders)`,
      "",
      "",
      "",
      "",
      orders[0].currency || "KRW",
      { formula: `SUM(G5:G${ordersEnd})`, result: subtotalSum },
      { formula: `SUM(H5:H${ordersEnd})`, result: shippingSum },
      { formula: `SUM(I5:I${ordersEnd})`, result: gatewaySum },
      { formula: `SUM(J5:J${ordersEnd})`, result: refundedSum },
      { formula: `SUM(K5:K${ordersEnd})`, result: netSum },
    ]);
    for (let c = 7; c <= 11; c += 1) {
      orderTotRow.getCell(c).numFmt = KRW_NUM_FMT;
    }
    styleTotalRow(orderSheet, orderTotRowNum, 11);
  }
  autoFitColumns(orderSheet, { 1: 22, 3: 24 });

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    report,
  };
}

module.exports = {
  SETTLED_ORDER_STATUSES,
  sumDropExpenses,
  computeDropPnL,
  computeMonthlyReport,
  generateMonthlyAccountantExcel,
};
