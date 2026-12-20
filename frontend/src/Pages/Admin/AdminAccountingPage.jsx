import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { apiClient, formatCurrency } from "../../api/client";

const AdminAccountingPage = () => {
  const now = new Date();
  const [drops, setDrops] = useState([]);
  const [selectedDropId, setSelectedDropId] = useState("");
  const [dropReport, setDropReport] = useState(null);
  const [expensesDraft, setExpensesDraft] = useState({
    packaging: 0,
    shippingSubsidy: 0,
    marketing: 0,
    hostingAllocation: 0,
    otherAmount: 0,
    otherNotes: "",
  });
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth() + 1);
  const [monthlyReport, setMonthlyReport] = useState(null);

  const loadDrops = useCallback(async () => {
    const res = await apiClient.get("/api/admin/drops");
    const list = res.data.drops || [];
    setDrops(list);
    if (list[0]) {
      setSelectedDropId((prev) => prev || list[0]._id);
    }
  }, []);

  const loadDropReport = async (dropId) => {
    if (!dropId) return;
    const res = await apiClient.get(`/api/admin/accounting/drops/${dropId}`);
    setDropReport(res.data.report);
    setExpensesDraft(res.data.report.expenses);
  };

  const loadMonthly = async (y, m) => {
    const res = await apiClient.get("/api/admin/accounting/monthly", {
      params: { year: y, month: m },
    });
    setMonthlyReport(res.data.report);
  };

  useEffect(() => {
    loadDrops().catch(() => toast.error("Failed to load drops"));
  }, [loadDrops]);

  useEffect(() => {
    if (selectedDropId) loadDropReport(selectedDropId).catch(() => {});
  }, [selectedDropId]);

  useEffect(() => {
    loadMonthly(year, month).catch(() => {});
  }, [year, month]);

  const handleSaveExpenses = async (e) => {
    e.preventDefault();
    try {
      await apiClient.patch(`/api/admin/drops/${selectedDropId}`, {
        expenses: {
          packaging: Number(expensesDraft.packaging || 0),
          shippingSubsidy: Number(expensesDraft.shippingSubsidy || 0),
          marketing: Number(expensesDraft.marketing || 0),
          hostingAllocation: Number(expensesDraft.hostingAllocation || 0),
          otherAmount: Number(expensesDraft.otherAmount || 0),
          otherNotes: expensesDraft.otherNotes || "",
        },
      });
      toast.success("Drop costs saved and P&L recalculated");
      await loadDropReport(selectedDropId);
      await loadMonthly(year, month);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to save expenses");
    }
  };

  const handleDownloadExcel = async () => {
    try {
      const res = await apiClient.get("/api/admin/accounting/export.xlsx", {
        params: { year, month },
        responseType: "blob",
      });
      const filename = `kiln-loom-accountant-${year}-${String(month).padStart(2, "0")}.xlsx`;
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      toast.success(`Exported ${filename}`);
    } catch {
      toast.error("Failed to export accountant Excel workbook");
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">
            Accountant Monthly Statement & Hosting Ledger
          </h2>
          <p className="text-xs text-stone-500">
            Itemized drops, payment gateway fees, refunds, 14-artisan payouts, and fixed monthly infrastructure allocation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-24 px-2.5 py-1.5 border border-stone-300 rounded-lg"
          />
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="px-2.5 py-1.5 border border-stone-300 rounded-lg"
          >
            {Array.from({ length: 12 }, (_, idx) => (
              <option key={idx + 1} value={idx + 1}>
                Month {idx + 1}
              </option>
            ))}
          </select>
          <button
            onClick={handleDownloadExcel}
            className="px-4 py-2 rounded-xl bg-[#3E5C47] text-white font-medium hover:bg-[#314A38] cursor-pointer"
          >
            Export Accountant Excel
          </button>
        </div>
      </section>

      {monthlyReport && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white p-4 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Net Collected</div>
            <div className="text-lg font-semibold tabular-nums">
              {formatCurrency(monthlyReport.totals.netCollected)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Gateway Fees</div>
            <div className="text-lg font-semibold tabular-nums text-stone-700">
              {formatCurrency(monthlyReport.totals.gatewayFeesTotal)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Artisan Payouts</div>
            <div className="text-lg font-semibold tabular-nums text-stone-700">
              {formatCurrency(monthlyReport.totals.artisanPayoutTotal)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Hosting + Ops Expenses</div>
            <div className="text-lg font-semibold tabular-nums text-stone-700">
              {formatCurrency(monthlyReport.totals.operatingExpensesTotal)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Net Profit</div>
            <div className="text-lg font-semibold tabular-nums text-[#3E5C47]">
              {formatCurrency(monthlyReport.totals.netProfit)}
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <section className="bg-white border border-stone-200 rounded-2xl p-5">
          <div className="mb-3">
            <label className="block text-xs text-stone-500 mb-1">Inspect Drop Costs</label>
            <select
              value={selectedDropId}
              onChange={(e) => setSelectedDropId(e.target.value)}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
            >
              {drops.map((d) => (
                <option key={d._id} value={d._id}>
                  Drop #{d.dropNumber} — {d.title}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSaveExpenses} className="space-y-3 text-sm">
            {[
              ["packaging", "Packaging Materials (KRW)"],
              ["shippingSubsidy", "Shipping Subsidy (KRW)"],
              ["marketing", "Marketing / Ads (KRW)"],
              ["hostingAllocation", "Fixed Hosting Share (KRW)"],
              ["otherAmount", "Other Costs (KRW)"],
            ].map(([field, label]) => (
              <div key={field}>
                <label className="block text-xs text-stone-600 mb-1">{label}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={expensesDraft[field] ?? 0}
                  onChange={(e) =>
                    setExpensesDraft((prev) => ({ ...prev, [field]: e.target.value }))
                  }
                  className="w-full px-3 py-1.5 border border-stone-300 rounded-lg tabular-nums"
                />
              </div>
            ))}
            <div>
              <label className="block text-xs text-stone-600 mb-1">Expense Notes</label>
              <input
                type="text"
                value={expensesDraft.otherNotes || ""}
                onChange={(e) =>
                  setExpensesDraft((prev) => ({ ...prev, otherNotes: e.target.value }))
                }
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-stone-900 text-white font-medium hover:bg-[#A64B2A] transition cursor-pointer"
            >
              Save Drop Expenses
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 bg-white border border-stone-200 rounded-2xl p-5">
          {dropReport && (
            <>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-lg font-semibold text-stone-900">
                    Drop #{dropReport.dropNumber} — 14-Artisan Payout Breakdown
                  </h3>
                  <p className="text-xs text-stone-500">
                    Net Collected {formatCurrency(dropReport.netCollected)} · Margin{" "}
                    <span className="font-semibold text-stone-900">
                      {dropReport.marginPercent}%
                    </span>{" "}
                    · Net Profit{" "}
                    <span className="font-semibold text-[#3E5C47]">
                      {formatCurrency(dropReport.netProfit)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs uppercase text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-2 pr-4">Artisan</th>
                      <th className="py-2 pr-4">Craft</th>
                      <th className="py-2 pr-4">Rate</th>
                      <th className="py-2 pr-4">Sold</th>
                      <th className="py-2 pr-4">Gross Sales</th>
                      <th className="py-2">Payout Owed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {dropReport.artisanBreakdown.map((row) => (
                      <tr key={row.artisanId}>
                        <td className="py-2 pr-4 font-medium text-stone-900">{row.name}</td>
                        <td className="py-2 pr-4 capitalize text-stone-600">{row.craftType}</td>
                        <td className="py-2 pr-4 tabular-nums">{row.commissionRate}%</td>
                        <td className="py-2 pr-4 tabular-nums">{row.unitsSold}</td>
                        <td className="py-2 pr-4 tabular-nums">
                          {formatCurrency(row.grossItemSales)}
                        </td>
                        <td className="py-2 tabular-nums font-semibold text-[#3E5C47]">
                          {formatCurrency(row.payoutOwed)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>

      <section className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
        <h3 className="text-base font-semibold text-stone-900">
          Monthly Infrastructure &amp; Payment Fee Schedule (Accountant Reference)
        </h3>
        <div className="grid sm:grid-cols-3 gap-4 text-xs text-stone-600">
          <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-stone-200">
            <div className="font-semibold text-stone-900">Fixed Hosting &amp; Cache Tier</div>
            <p className="mt-1">
              Persistent Node.js server + managed replica-set MongoDB + CDN static assets prevent Saturday 19:00 cold-start crashes and eliminate unpredictable serverless burst overages.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-stone-200">
            <div className="font-semibold text-stone-900">Variable Gateway Fees</div>
            <p className="mt-1">
              Automatically recorded per captured order (default 2.36% of gross collected) and itemized per order in the Order Ledger sheet of the exported accountant Excel workbook.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-stone-200">
            <div className="font-semibold text-stone-900">14-Artisan Payout Reconciliation</div>
            <p className="mt-1">
              Consignment payouts prorate cleanly when full or partial refunds occur, ensuring net margin and artisan owed totals reconcile monthly.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};

export default AdminAccountingPage;
