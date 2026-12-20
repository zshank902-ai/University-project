import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, formatCurrency } from "../api/client";

const MyOrdersPage = () => {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiClient
      .get("/api/orders/my-orders")
      .then((res) => setOrders(res.data.orders || []))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="max-w-5xl mx-auto px-4 py-12 text-sm text-stone-500">Loading your orders...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
      <h1 className="text-3xl font-serif font-semibold text-stone-900">My Orders</h1>

      {orders.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-sm text-stone-500">
          No orders yet.{" "}
          <Link to="/" className="text-[#A64B2A] underline">
            Explore this weekend&apos;s drop
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order._id}
              className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-stone-900">{order.orderNumber}</span>
                  <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-[#FAF6F0] border border-stone-200">
                    {order.status.replace("_", " ")}
                  </span>
                  {order.isLegacyImport && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-600">
                      Imported History
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-500 mt-1">
                  {new Date(order.createdAt).toLocaleDateString()} ·{" "}
                  {(order.items || []).map((i) => `${i.qty}× ${i.titleSnapshot}`).join(", ")}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <span className="font-semibold tabular-nums">
                  {formatCurrency(order.netAmount, order.currency)}
                </span>
                <Link
                  to={`/orders/${order.orderNumber}?token=${order.lookupToken}`}
                  className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-[#A64B2A] transition"
                >
                  View Status
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default MyOrdersPage;
