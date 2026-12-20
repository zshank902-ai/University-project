import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { apiClient, formatCurrency } from "../../api/client";

const AdminOrdersPage = () => {
  const [orders, setOrders] = useState([]);
  const [drops, setDrops] = useState([]);
  const [filters, setFilters] = useState({ dropId: "", status: "", search: "" });
  const [trackingDrafts, setTrackingDrafts] = useState({});

  const loadData = useCallback(async () => {
    try {
      const [dropsRes, ordersRes] = await Promise.all([
        apiClient.get("/api/admin/drops"),
        apiClient.get("/api/admin/orders", { params: filters }),
      ]);
      setDrops(dropsRes.data.drops || []);
      setOrders(ordersRes.data.orders || []);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load orders");
    }
  }, [filters]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleStatusUpdate = async (orderId, status) => {
    const tracking = trackingDrafts[orderId] || {};
    try {
      await apiClient.patch(`/api/admin/orders/${orderId}/status`, {
        status,
        trackingNumber: tracking.trackingNumber,
        carrier: tracking.carrier,
      });
      toast.success("Order updated");
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update order");
    }
  };

  const handleRefund = async (order) => {
    try {
      await apiClient.post(`/api/admin/orders/${order._id}/refund`, {
        reason: "Admin issued full refund",
        restoreStock: true,
      });
      toast.success(`Refunded ${order.orderNumber} and restored stock`);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || "Refund failed");
    }
  };

  const filteredNetRevenue = orders
    .filter((o) => o.status !== "expired" && o.status !== "pending_payment")
    .reduce((sum, o) => sum + Number(o.netAmount || 0), 0);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Orders &amp; Fulfillment</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Showing <span className="font-semibold text-stone-800">{orders.length}</span> order(s) · Settled Revenue:{" "}
            <span className="font-semibold text-[#3E5C47]">{formatCurrency(filteredNetRevenue)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <select
            value={filters.dropId}
            onChange={(e) => setFilters({ ...filters, dropId: e.target.value })}
            className="px-3 py-1.5 border border-stone-300 rounded-lg"
          >
            <option value="">All Drops</option>
            {drops.map((d) => (
              <option key={d._id} value={d._id}>
                Drop #{d.dropNumber}
              </option>
            ))}
          </select>
          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="px-3 py-1.5 border border-stone-300 rounded-lg"
          >
            <option value="">All Statuses</option>
            <option value="confirmed">confirmed</option>
            <option value="packing">packing</option>
            <option value="shipped">shipped</option>
            <option value="delivered">delivered</option>
            <option value="refunded">refunded</option>
          </select>
          <input
            type="text"
            placeholder="Order # or email"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            className="px-3 py-1.5 border border-stone-300 rounded-lg"
          />
          <button
            onClick={loadData}
            className="px-3 py-1.5 bg-stone-900 text-white rounded-lg cursor-pointer"
          >
            Search
          </button>
        </div>
      </div>

      <div className="bg-white border border-stone-200 rounded-2xl p-5 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs uppercase text-stone-500 border-b border-stone-200">
            <tr>
              <th className="py-2 pr-4">Order</th>
              <th className="py-2 pr-4">Customer</th>
              <th className="py-2 pr-4">Items</th>
              <th className="py-2 pr-4">Net</th>
              <th className="py-2 pr-4">Tracking</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2">Refund</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {orders.map((order) => (
              <tr key={order._id}>
                <td className="py-3 pr-4">
                  <div className="font-semibold text-stone-900">{order.orderNumber}</div>
                  <div className="text-xs text-stone-500">
                    Drop #{order.dropId?.dropNumber || "Legacy"}
                  </div>
                </td>
                <td className="py-3 pr-4">
                  <div>{order.customerName || "Shopper"}</div>
                  <div className="text-xs text-stone-500">{order.customerEmail}</div>
                </td>
                <td className="py-3 pr-4 text-xs">
                  {(order.items || []).map((i, idx) => (
                    <div key={idx}>
                      {i.qty}× {i.titleSnapshot}
                    </div>
                  ))}
                </td>
                <td className="py-3 pr-4 tabular-nums font-medium">
                  {formatCurrency(order.netAmount, order.currency)}
                </td>
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="Tracking #"
                      defaultValue={order.trackingNumber}
                      onChange={(e) =>
                        setTrackingDrafts((prev) => ({
                          ...prev,
                          [order._id]: { ...prev[order._id], trackingNumber: e.target.value },
                        }))
                      }
                      className="w-28 px-2 py-1 border border-stone-300 rounded text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(order._id, order.status)}
                      className="px-2 py-1 rounded bg-stone-200 text-stone-800 text-xs hover:bg-stone-300 cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </td>
                <td className="py-3 pr-4">
                  <select
                    value={order.status}
                    onChange={(e) => handleStatusUpdate(order._id, e.target.value)}
                    className="px-2 py-1 border border-stone-300 rounded text-xs capitalize"
                  >
                    <option value="pending_payment">pending_payment</option>
                    <option value="confirmed">confirmed</option>
                    <option value="packing">packing</option>
                    <option value="shipped">shipped</option>
                    <option value="delivered">delivered</option>
                    <option value="expired">expired</option>
                    <option value="refunded">refunded</option>
                  </select>
                </td>
                <td className="py-3">
                  {order.status !== "refunded" && order.status !== "expired" && (
                    <button
                      onClick={() => handleRefund(order)}
                      className="px-2.5 py-1 rounded bg-red-50 text-red-700 border border-red-200 text-xs hover:bg-red-100 cursor-pointer"
                    >
                      Refund
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminOrdersPage;
