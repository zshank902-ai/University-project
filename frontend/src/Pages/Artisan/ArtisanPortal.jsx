import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { toast } from "react-toastify";
import { apiClient, formatCurrency } from "../../api/client";
import { logout } from "../../redux/Slice/authSlice";

const ArtisanPortal = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [stockDrafts, setStockDrafts] = useState({});
  const [reasons, setReasons] = useState({});
  const [submittingId, setSubmittingId] = useState(null);

  const [newPiece, setNewPiece] = useState({
    title: "",
    dropId: "",
    category: "ceramics",
    description: "",
    price: "",
    totalStock: 1,
    isOneOfAKind: true,
    dimensions: "",
    materials: "",
    careInstructions: "",
  });

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get("/api/artisan/dashboard");
      setData(res.data);
      const drafts = {};
      for (const p of res.data.products || []) {
        drafts[p._id] = p.totalStock;
      }
      setStockDrafts(drafts);
      const openDrop = (res.data.drops || []).find((d) => !d.stockFrozen);
      if (openDrop) {
        setNewPiece((prev) => (prev.dropId ? prev : { ...prev, dropId: openDrop._id }));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load artisan studio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleStockUpdate = async (product) => {
    const newTotalStock = Number(stockDrafts[product._id]);
    const reason = reasons[product._id] || "Studio inventory adjustment";
    try {
      setSubmittingId(product._id);
      const res = await apiClient.patch(`/api/artisan/products/${product._id}/stock`, {
        newTotalStock,
        reason,
      });
      if (res.data.pendingApproval) {
        toast.info(res.data.message);
      } else {
        toast.success("Stock updated and live catalog refreshed");
      }
      await loadDashboard();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not update stock");
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCreatePiece = async (e) => {
    e.preventDefault();
    try {
      const res = await apiClient.post("/api/artisan/products", newPiece);
      if (res.data.success) {
        toast.success("Piece added to upcoming drop");
        setNewPiece((prev) => ({
          ...prev,
          title: "",
          description: "",
          price: "",
          totalStock: 1,
          dimensions: "",
          materials: "",
          careInstructions: "",
        }));
        await loadDashboard();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit piece");
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-12 text-stone-600">
        Loading artisan studio...
      </div>
    );
  }

  if (!data?.artisan) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900">
          No artisan studio is linked to this account.
        </div>
      </div>
    );
  }

  const { artisan, drops, products, auditLogs, payoutSummary } = data;
  const editableDrops = drops.filter((d) => !d.stockFrozen);

  const handlePortalLogout = () => {
    dispatch(logout());
    toast.success("Signed out of Artisan Portal");
    navigate("/artisan/login");
  };

  return (
    <div className="min-h-screen bg-[#F3F5F1]">
      <div className="bg-white border-b border-stone-200 px-4 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-[#3E5C47] uppercase tracking-wider">
              Kiln &amp; Loom · Artisan Studio
            </span>
            <Link to="/" className="text-stone-500 hover:text-stone-900">
              View Storefront
            </Link>
          </div>
          <button
            type="button"
            onClick={handlePortalLogout}
            className="text-red-700 font-medium hover:underline cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <header className="bg-white border border-stone-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4 shadow-xs">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A64B2A] font-semibold">
            Artisan Studio Portal
          </p>
          <h1 className="text-2xl md:text-3xl font-semibold text-stone-900 mt-1">
            {artisan.name}
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            {artisan.location} · Craft: <span className="capitalize">{artisan.craftType}</span> · Payout Rate:{" "}
            <span className="font-semibold text-stone-900">{artisan.commissionRate}%</span>
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 text-right">
          <div className="bg-[#FAF6F0] px-4 py-3 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Units Sold</div>
            <div className="text-xl font-semibold tabular-nums text-stone-900">
              {payoutSummary.totalUnitsSold}
            </div>
          </div>
          <div className="bg-[#FAF6F0] px-4 py-3 rounded-xl border border-stone-200">
            <div className="text-xs text-stone-500">Earned Payout</div>
            <div className="text-xl font-semibold tabular-nums text-[#3E5C47]">
              {formatCurrency(payoutSummary.totalPayoutEarned)}
            </div>
          </div>
        </div>
      </header>

      <section className="bg-white border border-stone-200 rounded-2xl p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Your Drop Pieces & Live Stock</h2>
            <p className="text-sm text-stone-500">
              Updates apply immediately before a drop&apos;s 2-hour pre-drop freeze. Changes during freeze/live drops go to owner approval automatically.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-stone-500 border-b border-stone-200 whitespace-nowrap">
              <tr>
                <th className="py-3 pr-3">Piece</th>
                <th className="py-3 pr-3">Drop</th>
                <th className="py-3 pr-3">Price</th>
                <th className="py-3 pr-3">Avail / Held / Total</th>
                <th className="py-3 pr-3">New Total</th>
                <th className="py-3 pr-3">Reason</th>
                <th className="py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {products.map((product) => {
                const frozen = product.drop?.stockFrozen;
                return (
                  <tr key={product._id}>
                    <td className="py-3 pr-3 min-w-[160px]">
                      <div className="font-medium text-stone-900">{product.title}</div>
                      <div className="text-xs text-stone-500 capitalize">
                        {product.category}
                        {product.isOneOfAKind ? " · 1-of-1" : ""}
                      </div>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <div className="text-stone-800">
                        Drop #{product.drop?.dropNumber || "—"}
                      </div>
                      <span
                        className={`inline-block mt-0.5 text-[11px] px-2 py-0.5 rounded-full font-medium ${
                          frozen
                            ? "bg-amber-100 text-amber-900"
                            : "bg-emerald-100 text-emerald-900"
                        }`}
                      >
                        {frozen ? `Frozen (${product.drop?.status})` : "Open for Edits"}
                      </span>
                    </td>
                    <td className="py-3 pr-3 tabular-nums whitespace-nowrap">{formatCurrency(product.price)}</td>
                    <td className="py-3 pr-3 tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-stone-900">{product.availableStock}</span>
                      {" / "}
                      <span className="text-amber-700">{product.reservedStock}</span>
                      {" / "}
                      <span className="text-stone-600">{product.totalStock}</span>
                    </td>
                    <td className="py-3 pr-3">
                      <input
                        type="number"
                        min={product.reservedStock || 0}
                        max={product.isOneOfAKind ? 1 : 999}
                        value={stockDrafts[product._id] ?? product.totalStock}
                        onChange={(e) =>
                          setStockDrafts((prev) => ({ ...prev, [product._id]: e.target.value }))
                        }
                        className="w-16 px-2 py-1.5 border border-stone-300 rounded-lg tabular-nums text-xs"
                      />
                    </td>
                    <td className="py-3 pr-3">
                      <input
                        type="text"
                        placeholder="Reason (optional)"
                        value={reasons[product._id] || ""}
                        onChange={(e) =>
                          setReasons((prev) => ({ ...prev, [product._id]: e.target.value }))
                        }
                        className="w-32 px-2 py-1.5 border border-stone-300 rounded-lg text-xs"
                      />
                    </td>
                    <td className="py-3 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={submittingId === product._id}
                        onClick={() => handleStockUpdate(product)}
                        className="px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-[#A64B2A] transition cursor-pointer disabled:opacity-50"
                      >
                        {frozen ? "Request Change" : "Save Stock"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-6">
        <section className="bg-white border border-stone-200 rounded-2xl p-6 shadow-xs">
          <h2 className="text-lg font-semibold text-stone-900 mb-3">
            Submit Piece for Upcoming Drop
          </h2>
          {editableDrops.length === 0 ? (
            <p className="text-sm text-stone-500">
              All scheduled drops are currently inside their freeze window or live. Ask the shop owner to open a new draft/preview drop.
            </p>
          ) : (
            <form onSubmit={handleCreatePiece} className="space-y-3 text-sm">
              <div>
                <label className="block text-xs text-stone-600 mb-1">Target Drop</label>
                <select
                  value={newPiece.dropId}
                  onChange={(e) => setNewPiece({ ...newPiece, dropId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  required
                >
                  <option value="">Select drop</option>
                  {editableDrops.map((d) => (
                    <option key={d._id} value={d._id}>
                      Drop #{d.dropNumber} — {d.title} ({d.status})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-stone-600 mb-1">Title</label>
                  <input
                    type="text"
                    value={newPiece.title}
                    onChange={(e) => setNewPiece({ ...newPiece, title: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-600 mb-1">Category</label>
                  <select
                    value={newPiece.category}
                    onChange={(e) => setNewPiece({ ...newPiece, category: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  >
                    <option value="ceramics">Ceramics</option>
                    <option value="textiles">Textiles</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-stone-600 mb-1">Price (KRW)</label>
                  <input
                    type="number"
                    min="1"
                    value={newPiece.price}
                    onChange={(e) => setNewPiece({ ...newPiece, price: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-600 mb-1">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    max={newPiece.isOneOfAKind ? 1 : 100}
                    value={newPiece.totalStock}
                    onChange={(e) =>
                      setNewPiece({ ...newPiece, totalStock: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    required
                  />
                </div>
                <label className="flex items-center gap-2 pt-5 text-xs text-stone-700">
                  <input
                    type="checkbox"
                    checked={newPiece.isOneOfAKind}
                    onChange={(e) =>
                      setNewPiece({
                        ...newPiece,
                        isOneOfAKind: e.target.checked,
                        totalStock: e.target.checked ? 1 : newPiece.totalStock,
                      })
                    }
                  />
                  1-of-1 piece
                </label>
              </div>
              <div>
                <label className="block text-xs text-stone-600 mb-1">Description</label>
                <textarea
                  rows="2"
                  value={newPiece.description}
                  onChange={(e) => setNewPiece({ ...newPiece, description: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  required
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#A64B2A] text-white font-medium hover:bg-[#8E3D20] transition cursor-pointer"
              >
                Add Piece to Drop
              </button>
            </form>
          )}
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl p-6 shadow-xs">
          <h2 className="text-lg font-semibold text-stone-900 mb-3">Stock Audit Log</h2>
          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
            {auditLogs.length === 0 ? (
              <p className="text-sm text-stone-500">No stock adjustments logged yet.</p>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log._id}
                  className="p-3 rounded-xl bg-[#FAF6F0] border border-stone-200 text-xs flex justify-between items-start gap-3"
                >
                  <div>
                    <div className="font-semibold text-stone-900">
                      {log.productId?.title || "Piece"}: {log.previousStock} → {log.newStock}
                    </div>
                    <div className="text-stone-600 mt-0.5">{log.reason}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium capitalize shrink-0 ${
                      log.status === "applied"
                        ? "bg-emerald-100 text-emerald-900"
                        : log.status === "pending_approval"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-red-100 text-red-900"
                    }`}
                  >
                    {log.status.replace("_", " ")}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      </div>
    </div>
  );
};

export default ArtisanPortal;
