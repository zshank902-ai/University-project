import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiClient, formatCurrency } from "../api/client";

const TIMELINE_STEPS = ["confirmed", "packing", "shipped", "delivered"];

const OrderStatusPage = () => {
  const { orderNumber } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get("token") || "";

  const [lookupInput, setLookupInput] = useState({ orderNumber: orderNumber || "", token });
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(Boolean(orderNumber));
  const [pollCount, setPollCount] = useState(0);

  const fetchOrder = async (num, tok, { silent = false } = {}) => {
    if (!num) return;
    try {
      if (!silent) {
        setLoading(true);
        setError("");
      }
      const res = await apiClient.get(`/api/orders/lookup/${encodeURIComponent(num)}`, {
        params: tok ? { token: tok } : {},
      });
      setOrder(res.data.order);
      if (silent) {
        setPollCount((c) => c + 1);
      }
    } catch (err) {
      if (!silent) {
        setOrder(null);
        setError(err.response?.data?.message || "Order not found or invalid lookup token");
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (orderNumber) {
      setPollCount(0);
      fetchOrder(orderNumber, token);
    }
  }, [orderNumber, token]);

  // Poll silently up to 60s while waiting on async payment confirmation
  useEffect(() => {
    if (order?.status !== "pending_payment" || pollCount >= 15) return;
    const timer = setInterval(() => {
      fetchOrder(orderNumber, token, { silent: true });
    }, 4000);
    return () => clearInterval(timer);
  }, [order?.status, orderNumber, token, pollCount]);

  const handleLookupSubmit = (e) => {
    e.preventDefault();
    if (!lookupInput.orderNumber) return;
    const query = lookupInput.token ? `?token=${encodeURIComponent(lookupInput.token)}` : "";
    navigate(`/orders/${encodeURIComponent(lookupInput.orderNumber)}${query}`);
  };

  if (!orderNumber) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <div className="bg-white border border-stone-200 rounded-3xl p-6 space-y-4">
          <h1 className="text-2xl font-serif font-semibold text-stone-900">
            Track Your Drop Order
          </h1>
          <p className="text-xs text-stone-500">
            Enter your order number (e.g. KL-20261220-XXXXXX) and lookup token from your confirmation link, or sign in to view My Orders.
          </p>
          <form onSubmit={handleLookupSubmit} className="space-y-3 text-sm">
            <input
              type="text"
              placeholder="Order Number"
              value={lookupInput.orderNumber}
              onChange={(e) => setLookupInput({ ...lookupInput, orderNumber: e.target.value })}
              className="w-full px-3 py-2.5 border border-stone-300 rounded-xl"
              required
            />
            <input
              type="text"
              placeholder="Order Token (optional if signed in)"
              value={lookupInput.token}
              onChange={(e) => setLookupInput({ ...lookupInput, token: e.target.value })}
              className="w-full px-3 py-2.5 border border-stone-300 rounded-xl"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-medium hover:bg-[#A64B2A] transition cursor-pointer"
            >
              View Order Status
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="max-w-4xl mx-auto px-4 py-12 text-sm text-stone-500">Loading order status...</div>;
  }

  if (error || !order) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 space-y-3">
        <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-sm text-red-900">
          {error || "Unable to load order."}
        </div>
        <Link to="/track-order" className="text-sm text-[#A64B2A] underline">
          Try another order number
        </Link>
      </div>
    );
  }

  const currentIdx = TIMELINE_STEPS.indexOf(order.status);

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      <div className="bg-white border border-stone-200 rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-[#A64B2A] font-semibold">
              Order Confirmation & Live Status
            </p>
            <h1 className="text-2xl font-serif font-semibold text-stone-900 mt-1">
              {order.orderNumber}
            </h1>
            <p className="text-xs text-stone-500 mt-0.5">
              Drop #{order.dropId?.dropNumber || "Legacy"} · Placed{" "}
              {new Date(order.createdAt).toLocaleString()}
            </p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-semibold uppercase bg-[#FAF6F0] border border-stone-300 text-stone-900">
            {order.status.replace("_", " ")}
          </span>
        </div>

        {["confirmed", "packing", "shipped", "delivered"].includes(order.status) && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="font-semibold">Order Confirmed!</span> Thank you for supporting our 14 partner studios.
              {order.lookupToken && (
                <span className="block text-xs text-emerald-800 mt-0.5">
                  Save tracking token: <span className="font-mono font-semibold">{order.lookupToken}</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard.writeText(window.location.href);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-900 text-white text-xs font-medium cursor-pointer"
              >
                Copy Status Link
              </button>
              <Link
                to="/track-order"
                className="text-xs font-semibold underline"
              >
                Lookup Another Order
              </Link>
            </div>
          </div>
        )}

        {order.status === "refunded" || order.status === "expired" ? (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-950">
            <span className="font-semibold capitalize">{order.status}:</span>{" "}
            {order.refundReason || "This order was refunded or its payment window expired."}
          </div>
        ) : order.status === "pending_payment" ? (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              {pollCount >= 15
                ? "Payment confirmation has not been received yet. If your payment completed, check again shortly."
                : "Waiting for payment settlement confirmation. Checking status automatically..."}
            </div>
            <button
              type="button"
              onClick={() => {
                setPollCount(0);
                fetchOrder(orderNumber, token);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-medium shrink-0 cursor-pointer"
            >
              Check Status Again
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-2 pt-2">
            {TIMELINE_STEPS.map((step, idx) => {
              const reached = currentIdx >= idx;
              return (
                <div key={step} className="space-y-1.5">
                  <div
                    className={`h-2 rounded-full ${
                      reached ? "bg-[#3E5C47]" : "bg-stone-200"
                    }`}
                  />
                  <div
                    className={`text-xs capitalize ${
                      reached ? "font-semibold text-stone-900" : "text-stone-400"
                    }`}
                  >
                    {step}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {order.trackingNumber && (
          <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-stone-200 text-xs">
            <span className="font-semibold">Shipment Tracking:</span>{" "}
            {order.carrier ? `${order.carrier} · ` : ""}
            <span className="font-mono">{order.trackingNumber}</span>
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-semibold text-stone-900">Pieces Ordered</h2>
          <div className="space-y-2.5 text-sm">
            {(order.items || []).map((item, idx) => (
              <div key={idx} className="flex justify-between gap-2 border-b border-stone-100 pb-2">
                <div>
                  <div className="font-medium text-stone-900">
                    {item.qty}× {item.titleSnapshot}
                  </div>
                  <div className="text-xs text-stone-500">
                    {item.artisanId?.name || "Partner Studio"}
                  </div>
                </div>
                <span className="tabular-nums font-medium">
                  {formatCurrency(item.unitPrice * item.qty, order.currency)}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 space-y-1 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCurrency(order.subtotal, order.currency)}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Shipping</span>
              <span className="tabular-nums">{formatCurrency(order.shippingFee, order.currency)}</span>
            </div>
            {order.refundedAmount > 0 && (
              <div className="flex justify-between text-red-700">
                <span>Refunded</span>
                <span className="tabular-nums">-{formatCurrency(order.refundedAmount, order.currency)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold text-stone-900 pt-1">
              <span>{order.status === "pending_payment" ? "Amount Due" : "Net Paid"}</span>
              <span className="tabular-nums">{formatCurrency(order.netAmount, order.currency)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2 text-sm">
          <h2 className="font-semibold text-stone-900">Shipping Address</h2>
          <p className="text-stone-700">{order.shippingAddress?.fullName}</p>
          <p className="text-stone-600">{order.shippingAddress?.address}</p>
          <p className="text-stone-600">
            {order.shippingAddress?.city}, {order.shippingAddress?.state}{" "}
            {order.shippingAddress?.postalCode}
          </p>
          <p className="text-xs text-stone-500 pt-2">{order.customerEmail}</p>
        </div>
      </div>
    </div>
  );
};

export default OrderStatusPage;
