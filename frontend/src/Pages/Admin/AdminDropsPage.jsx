import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { apiClient, formatCurrency } from "../../api/client";

const AdminDropsPage = () => {
  const [overview, setOverview] = useState(null);
  const [selectedDropId, setSelectedDropId] = useState("");
  const [stockMonitor, setStockMonitor] = useState(null);
  const [stockDrafts, setStockDrafts] = useState({});
  const [stockRequests, setStockRequests] = useState([]);
  const [newDrop, setNewDrop] = useState({
    dropNumber: "",
    title: "",
    startsAt: "",
    endsAt: "",
    status: "preview",
  });

  const loadAll = useCallback(async () => {
    try {
      const [ovRes, reqRes] = await Promise.all([
        apiClient.get("/api/admin/overview"),
        apiClient.get("/api/admin/stock-requests"),
      ]);
      setOverview(ovRes.data);
      setStockRequests(reqRes.data.logs || []);
      const firstDrop = ovRes.data.drops?.[0];
      if (firstDrop) {
        setSelectedDropId((prev) => prev || firstDrop._id);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load admin overview");
    }
  }, []);

  const loadMonitor = async (dropId) => {
    if (!dropId) return;
    try {
      const res = await apiClient.get(`/api/admin/drops/${dropId}/stock`);
      setStockMonitor(res.data);
      const drafts = {};
      for (const p of res.data.products || []) {
        drafts[p._id] = p.availableStock;
      }
      setStockDrafts(drafts);
    } catch (err) {
      setStockMonitor(null);
      toast.error(err.response?.data?.message || "Failed to load drop stock monitor");
    }
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedDropId) loadMonitor(selectedDropId);
  }, [selectedDropId]);

  const handleStatusChange = async (dropId, status) => {
    try {
      await apiClient.patch(`/api/admin/drops/${dropId}`, { status });
      toast.success(`Drop status updated to ${status}`);
      await loadAll();
      await loadMonitor(dropId);
    } catch (err) {
      toast.error(err.response?.data?.message || "Status update failed");
    }
  };

  const handleSimulateOpenNow = async (drop) => {
    try {
      const now = new Date();
      const endsAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      await apiClient.patch(`/api/admin/drops/${drop._id}`, {
        status: "live",
        startsAt: now.toISOString(),
        freezeAt: now.toISOString(),
        endsAt: endsAt.toISOString(),
      });
      toast.success(`Drop #${drop.dropNumber} opened live right now`);
      await loadAll();
      await loadMonitor(drop._id);
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not open drop");
    }
  };

  const handleDirectStockSave = async (productId) => {
    const newAvailableStock = Number(stockDrafts[productId]);
    try {
      await apiClient.patch(`/api/admin/products/${productId}/stock`, {
        newAvailableStock,
        reason: "Admin stock adjustment",
      });
      toast.success("Available stock updated cleanly");
      await loadAll();
      if (selectedDropId) await loadMonitor(selectedDropId);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update stock");
    }
  };

  const handleCreateDrop = async (e) => {
    e.preventDefault();
    try {
      await apiClient.post("/api/admin/drops", newDrop);
      toast.success("Weekend drop scheduled");
      setNewDrop({ dropNumber: "", title: "", startsAt: "", endsAt: "", status: "preview" });
      await loadAll();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to schedule drop");
    }
  };

  const handleReviewRequest = async (logId, decision) => {
    try {
      await apiClient.post(`/api/admin/stock-requests/${logId}/review`, { decision });
      toast.success(`Stock request ${decision}ed`);
      await loadAll();
      if (selectedDropId) await loadMonitor(selectedDropId);
    } catch (err) {
      toast.error(err.response?.data?.message || "Review failed");
    }
  };

  const stats = overview?.stats;
  const pendingLogs = stockRequests.filter((l) => l.status === "pending_approval");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <div className="text-xs text-stone-500">Active Artisans</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">{stats?.artisansCount ?? 14}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <div className="text-xs text-stone-500">Active Checkout Holds</div>
          <div className="text-2xl font-semibold tabular-nums text-amber-700 mt-1">
            {stats?.activeHolds ?? 0}
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <div className="text-xs text-stone-500">Pending Stock Approvals</div>
          <div className="text-2xl font-semibold tabular-nums text-[#A64B2A] mt-1">
            {pendingLogs.length}
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <div className="text-xs text-stone-500">Month Net Profit</div>
          <div className="text-2xl font-semibold tabular-nums text-[#3E5C47] mt-1">
            {formatCurrency(stats?.monthlyTotals?.netProfit ?? 0)}
          </div>
        </div>
      </div>

      {pendingLogs.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
          <h2 className="text-base font-semibold text-amber-950 mb-3">
            Frozen-Window Artisan Stock Requests ({pendingLogs.length})
          </h2>
          <div className="space-y-2">
            {pendingLogs.map((log) => (
              <div
                key={log._id}
                className="bg-white p-3 rounded-xl border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
              >
                <div>
                  <span className="font-semibold">{log.artisanId?.name}</span> ·{" "}
                  <span>{log.productId?.title}</span>:{" "}
                  <span className="font-semibold tabular-nums">
                    {log.previousStock} → {log.newStock}
                  </span>
                  <div className="text-xs text-stone-600">{log.reason}</div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleReviewRequest(log._id, "approve")}
                    className="px-3 py-1.5 rounded-lg bg-[#3E5C47] text-white text-xs font-medium cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => handleReviewRequest(log._id, "reject")}
                    className="px-3 py-1.5 rounded-lg bg-stone-200 text-stone-800 text-xs font-medium cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white border border-stone-200 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-stone-900">Weekend Drop Schedule</h2>
            <select
              value={selectedDropId}
              onChange={(e) => setSelectedDropId(e.target.value)}
              className="text-sm border border-stone-300 rounded-lg px-3 py-1.5"
            >
              {(overview?.drops || []).map((d) => (
                <option key={d._id} value={d._id}>
                  Drop #{d.dropNumber} — {d.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            {(overview?.drops || []).map((drop) => (
              <div
                key={drop._id}
                className="p-3.5 rounded-xl border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
              >
                <div>
                  <div className="font-semibold text-stone-900">
                    Drop #{drop.dropNumber}: {drop.title}
                  </div>
                  <div className="text-xs text-stone-500">
                    Starts: {new Date(drop.startsAt).toLocaleString()} · Orders:{" "}
                    <span className="font-semibold text-stone-800">
                      {drop.metrics?.orderCount ?? 0}
                    </span>{" "}
                    · Revenue:{" "}
                    <span className="font-semibold text-[#3E5C47]">
                      {formatCurrency(drop.metrics?.netRevenue ?? 0)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {drop.status !== "live" && drop.status !== "closed" && (
                    <button
                      type="button"
                      onClick={() => handleSimulateOpenNow(drop)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#3E5C47] text-white text-xs font-medium hover:bg-[#2F4736] cursor-pointer"
                    >
                      Open Now
                    </button>
                  )}
                  <select
                    value={drop.status}
                    onChange={(e) => handleStatusChange(drop._id, e.target.value)}
                    className="px-3 py-1.5 border border-stone-300 rounded-lg text-xs font-medium capitalize"
                  >
                    <option value="draft">draft</option>
                    <option value="preview">preview</option>
                    <option value="live">live</option>
                    <option value="closed">closed</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl p-5">
          <h2 className="text-lg font-semibold text-stone-900 mb-3">Schedule Saturday Drop</h2>
          <form onSubmit={handleCreateDrop} className="space-y-3 text-sm">
            <input
              type="number"
              placeholder="Drop Number (e.g. 44)"
              value={newDrop.dropNumber}
              onChange={(e) => setNewDrop({ ...newDrop, dropNumber: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg"
              required
            />
            <input
              type="text"
              placeholder="Drop Title"
              value={newDrop.title}
              onChange={(e) => setNewDrop({ ...newDrop, title: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg"
              required
            />
            <div>
              <label className="block text-xs text-stone-500 mb-1">Starts At (Sat 19:00)</label>
              <input
                type="datetime-local"
                value={newDrop.startsAt}
                onChange={(e) => setNewDrop({ ...newDrop, startsAt: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-stone-500 mb-1">Ends At</label>
              <input
                type="datetime-local"
                value={newDrop.endsAt}
                onChange={(e) => setNewDrop({ ...newDrop, endsAt: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                required
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-medium hover:bg-[#A64B2A] transition cursor-pointer"
            >
              Create Drop
            </button>
          </form>
        </section>
      </div>

      {stockMonitor && (
        <section className="bg-white border border-stone-200 rounded-2xl p-5">
          <h2 className="text-lg font-semibold text-stone-900 mb-3">
            Live Inventory & Active Holds — Drop #{stockMonitor.drop.dropNumber}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-2 pr-4">Piece</th>
                  <th className="py-2 pr-4">Artisan</th>
                  <th className="py-2 pr-4">Available</th>
                  <th className="py-2 pr-4">Held</th>
                  <th className="py-2 pr-4">Sold</th>
                  <th className="py-2 pr-4">Total</th>
                  <th className="py-2 pr-4">Set Available</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {stockMonitor.products.map((p) => {
                  const soldUnits = Math.max(
                    0,
                    (p.totalStock || 0) - (p.availableStock || 0) - (p.reservedStock || 0)
                  );
                  return (
                    <tr key={p._id}>
                      <td className="py-2.5 pr-4 font-medium text-stone-900">{p.title}</td>
                      <td className="py-2.5 pr-4 text-stone-600">{p.artisanId?.name}</td>
                      <td className="py-2.5 pr-4 tabular-nums font-semibold">{p.availableStock}</td>
                      <td className="py-2.5 pr-4 tabular-nums text-amber-700">{p.reservedStock}</td>
                      <td className="py-2.5 pr-4 tabular-nums text-stone-700">{soldUnits}</td>
                      <td className="py-2.5 pr-4 tabular-nums">{p.totalStock}</td>
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            max={p.isOneOfAKind ? 1 : 999}
                            value={stockDrafts[p._id] ?? p.availableStock}
                            onChange={(e) =>
                              setStockDrafts((prev) => ({ ...prev, [p._id]: e.target.value }))
                            }
                            className="w-16 px-2 py-1 border border-stone-300 rounded text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => handleDirectStockSave(p._id)}
                            className="px-2.5 py-1 rounded bg-stone-900 text-white text-xs hover:bg-[#A64B2A] cursor-pointer"
                          >
                            Update
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 capitalize">{p.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default AdminDropsPage;
