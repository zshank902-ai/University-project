import React, { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { apiClient, formatCurrency } from "../api/client";
import {
  clearCart,
  removeBagItem,
  setActiveReservation,
  updateBagQuantity,
} from "../redux/Slice/cartSlice";
import { formatCountdown, useServerClock } from "../hooks/useServerClock";

// Coalesces simultaneous checkout reserve calls (including React StrictMode double-mounts)
const pendingReserveBySig = new Map();

const CheckoutPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { cartItems } = useSelector((state) => state.cart);
  const { user } = useSelector((state) => state.auth);

  const [reservation, setReservation] = useState(null);
  const [serverNow, setServerNow] = useState(null);
  const [reserveError, setReserveError] = useState(null);
  const [reserving, setReserving] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [mockPaymentStep, setMockPaymentStep] = useState(null);

  const [customerEmail, setCustomerEmail] = useState(user?.email || "");
  const [address, setAddress] = useState({
    fullName: user?.name || "",
    phoneNumber: user?.phone || "",
    address: user?.address || "",
    city: "",
    state: "",
    postalCode: "",
  });

  const idempotencyKeyRef = useRef("");
  const nowMs = useServerClock(serverNow);
  const holdCountdown = formatCountdown(reservation?.expiresAt, nowMs);

  const createHold = useCallback(async () => {
    if (!cartItems.length) return;
    setReserving(true);
    setReserveError(null);
    const sig = JSON.stringify(cartItems.map((i) => [i.product._id, i.quantity]));

    try {
      const savedRaw = sessionStorage.getItem("kiln_loom_checkout_hold");
      if (savedRaw) {
        const saved = JSON.parse(savedRaw);
        if (saved?.sig === sig && saved?.data?.reservationToken) {
          const checkRes = await apiClient.get(
            `/api/checkout/reservation/${saved.data.reservationToken}`
          );
          if (checkRes.data?.reservation?.status === "active") {
            setReservation(saved.data);
            setServerNow(checkRes.data.serverNow);
            dispatch(setActiveReservation(saved.data.reservationToken));
            idempotencyKeyRef.current = `idem_${saved.data.reservationToken}`;
            setReserving(false);
            return;
          }
        }
        sessionStorage.removeItem("kiln_loom_checkout_hold");
      }
    } catch {
      sessionStorage.removeItem("kiln_loom_checkout_hold");
    }

    try {
      let reservePromise = pendingReserveBySig.get(sig);
      if (!reservePromise) {
        reservePromise = apiClient
          .post("/api/checkout/reserve", {
            items: cartItems.map((i) => ({
              productId: i.product._id,
              qty: i.quantity,
            })),
            customerEmail: customerEmail || user?.email || "",
          })
          .then((res) => {
            sessionStorage.setItem(
              "kiln_loom_checkout_hold",
              JSON.stringify({ sig, data: res.data })
            );
            return res.data;
          })
          .finally(() => {
            pendingReserveBySig.delete(sig);
          });
        pendingReserveBySig.set(sig, reservePromise);
      }

      const data = await reservePromise;
      setReservation(data);
      setServerNow(data.serverNow);
      dispatch(setActiveReservation(data.reservationToken));
      idempotencyKeyRef.current = `idem_${data.reservationToken}`;
    } catch (err) {
      const errData = err.response?.data;
      setReserveError(errData || { message: "Could not reserve items for checkout" });
      if (errData?.details?.failedProductId) {
        const updatedAvail = Number(errData.details.availableStock ?? 0);
        if (updatedAvail > 0) {
          dispatch(
            updateBagQuantity({
              productId: errData.details.failedProductId,
              quantity: updatedAvail,
            })
          );
          setReserveError({
            ...errData,
            message: `Only ${updatedAvail} unit(s) available now. Your bag quantity has been adjusted to ${updatedAvail}.`,
          });
        } else {
          dispatch(removeBagItem(errData.details.failedProductId));
        }
      }
    } finally {
      setReserving(false);
    }
  }, [cartItems, customerEmail, dispatch, user?.email]);

  useEffect(() => {
    if (cartItems.length > 0 && !reservation && !reserveError) {
      createHold();
    }
  }, [cartItems.length, createHold, reservation, reserveError]);

  const handleReleaseAndBack = async () => {
    if (reservation?.reservationToken) {
      try {
        await apiClient.post("/api/checkout/release", {
          reservationToken: reservation.reservationToken,
        });
      } catch {
        // Ignore if already expired
      }
    }
    sessionStorage.removeItem("kiln_loom_checkout_hold");
    dispatch(setActiveReservation(null));
    navigate("/");
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    if (!reservation?.reservationToken) return;
    if (holdCountdown?.expired) {
      toast.error("Your 10-minute checkout hold expired. Please re-reserve available items.");
      return;
    }

    setSubmittingPayment(true);
    try {
      const intentRes = await apiClient.post("/api/payments/create-intent", {
        reservationToken: reservation.reservationToken,
        idempotencyKey: idempotencyKeyRef.current,
        shippingAddress: address,
        customerEmail,
        customerName: address.fullName,
      });

      const {
        orderNumber,
        lookupToken,
        gatewayOrderId,
        amountPaise,
        currency,
        gatewayProvider,
        keyId,
        demoPaymentPayload,
      } = intentRes.data;

      if (gatewayProvider === "razorpay" && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: keyId,
          amount: amountPaise,
          currency,
          name: "Kiln & Loom",
          description: `Order ${orderNumber}`,
          order_id: gatewayOrderId,
          prefill: {
            name: address.fullName,
            email: customerEmail,
            contact: address.phoneNumber,
          },
          handler: async (response) => {
            try {
              await apiClient.post("/api/payments/verify", {
                gatewayOrderId: response.razorpay_order_id,
                gatewayPaymentId: response.razorpay_payment_id,
                signature: response.razorpay_signature,
              });
              sessionStorage.removeItem("kiln_loom_checkout_hold");
              dispatch(clearCart());
              navigate(`/orders/${orderNumber}?token=${lookupToken}`);
            } catch (verifyErr) {
              toast.error(verifyErr.response?.data?.message || "Verification failed");
            }
          },
        });
        rzp.open();
      } else {
        setMockPaymentStep({
          orderNumber,
          lookupToken,
          gatewayOrderId,
          amountPaise,
          demoPaymentPayload,
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Payment setup failed");
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleConfirmMockPayment = async () => {
    if (!mockPaymentStep) return;
    try {
      setSubmittingPayment(true);
      if (!mockPaymentStep.demoPaymentPayload) {
        toast.error(
          "Payment verification payload is unavailable. Please retry or check server payment settings."
        );
        return;
      }
      const res = await apiClient.post(
        "/api/payments/verify",
        mockPaymentStep.demoPaymentPayload
      );
      sessionStorage.removeItem("kiln_loom_checkout_hold");
      dispatch(clearCart());
      navigate(`/orders/${res.data.orderNumber}?token=${res.data.lookupToken}`);
    } catch (err) {
      toast.error(
        err.response?.data?.message ||
          "Payment verification failed. Your reserved hold is still active — please retry."
      );
    } finally {
      setSubmittingPayment(false);
    }
  };

  if (cartItems.length === 0 && !reservation) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-serif font-semibold text-stone-900">Your Bag is Empty</h1>
        <p className="text-sm text-stone-600">
          Add handcrafted ceramics or textiles from a live drop to reserve them in checkout.
        </p>
        <Link
          to="/"
          className="inline-block px-5 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-medium"
        >
          Browse Current Drop
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
      {reservation && (
        <div
          className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            holdCountdown?.expired
              ? "bg-red-50 border-red-200 text-red-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-950"
          }`}
        >
          <div className="text-sm">
            {holdCountdown?.expired ? (
              <span className="font-semibold">
                Your 10-minute checkout hold expired. Return to the drop to re-reserve if still available.
              </span>
            ) : (
              <>
                <span className="font-semibold">Zero-Oversell Hold Active:</span> Your selected pieces are locked exclusively for you.
              </>
            )}
          </div>
          <div className="flex items-center gap-4">
            <span className="font-mono text-lg font-semibold tabular-nums">
              {holdCountdown ? holdCountdown.label : "10:00"}
            </span>
            <button
              type="button"
              onClick={handleReleaseAndBack}
              className="text-xs underline cursor-pointer"
            >
              Release & Cancel
            </button>
          </div>
        </div>
      )}

      {reserveError && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-2 text-sm text-amber-950">
          <div className="font-semibold">{reserveError.message}</div>
          <p className="text-xs">
            No items were oversold or charged. Any unavailable item has been cleared from your bag.
          </p>
          <div className="flex gap-3 pt-2">
            {cartItems.length > 0 && (
              <button
                onClick={createHold}
                className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium cursor-pointer"
              >
                Retry Remaining Items
              </button>
            )}
            <Link to="/" className="px-4 py-2 rounded-xl border border-stone-300 text-xs">
              Back to Drop
            </Link>
          </div>
        </div>
      )}

      {reserving && (
        <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-sm text-stone-600">
          Atomically locking your pieces in inventory...
        </div>
      )}

      {reservation && !holdCountdown?.expired && (
        <div className="grid md:grid-cols-3 gap-6">
          <form
            onSubmit={handlePaySubmit}
            className="md:col-span-2 bg-white border border-stone-200 rounded-2xl p-6 space-y-4 text-sm"
          >
            <h1 className="text-xl font-serif font-semibold text-stone-900">
              Shipping & Contact Details
            </h1>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Full Name"
                value={address.fullName}
                onChange={(e) => setAddress({ ...address, fullName: e.target.value })}
                className="px-3 py-2.5 border border-stone-300 rounded-xl"
                required
              />
              <input
                type="email"
                placeholder="Email (for confirmation & tracking)"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="px-3 py-2.5 border border-stone-300 rounded-xl"
                required
              />
              <input
                type="tel"
                placeholder="Phone Number"
                value={address.phoneNumber}
                onChange={(e) => setAddress({ ...address, phoneNumber: e.target.value })}
                className="px-3 py-2.5 border border-stone-300 rounded-xl"
                required
              />
              <input
                type="text"
                placeholder="Postal Code"
                value={address.postalCode}
                onChange={(e) => setAddress({ ...address, postalCode: e.target.value })}
                className="px-3 py-2.5 border border-stone-300 rounded-xl"
                required
              />
            </div>
            <input
              type="text"
              placeholder="Street Address & Apartment"
              value={address.address}
              onChange={(e) => setAddress({ ...address, address: e.target.value })}
              className="w-full px-3 py-2.5 border border-stone-300 rounded-xl"
              required
            />
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="City"
                value={address.city}
                onChange={(e) => setAddress({ ...address, city: e.target.value })}
                className="px-3 py-2.5 border border-stone-300 rounded-xl"
                required
              />
              <input
                type="text"
                placeholder="State"
                value={address.state}
                onChange={(e) => setAddress({ ...address, state: e.target.value })}
                className="px-3 py-2.5 border border-stone-300 rounded-xl"
              />
            </div>

            {!mockPaymentStep ? (
              <button
                type="submit"
                disabled={submittingPayment}
                className="w-full py-3 rounded-xl bg-[#A64B2A] text-white font-semibold hover:bg-[#8E3D20] transition cursor-pointer disabled:opacity-50"
              >
                {submittingPayment
                  ? "Creating Payment Order..."
                  : `Pay ${formatCurrency(reservation.grossTotal)}`}
              </button>
            ) : (
              <div className="p-4 rounded-xl bg-[#FAF6F0] border border-stone-300 space-y-3">
                <p className="font-semibold text-stone-900">
                  Order {mockPaymentStep.orderNumber} Created (Sandbox Mode)
                </p>
                <p className="text-xs text-stone-600">
                  Live Razorpay credentials are not configured, so checkout is running in sandbox mode. Complete or cancel your reserved order below.
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={handleConfirmMockPayment}
                    className="px-4 py-2 rounded-xl bg-[#3E5C47] text-white text-xs font-semibold cursor-pointer"
                  >
                    Complete Payment &amp; View Confirmation
                  </button>
                  <button
                    type="button"
                    onClick={handleReleaseAndBack}
                    className="px-4 py-2 rounded-xl border border-stone-300 text-xs cursor-pointer"
                  >
                    Cancel & Release Hold
                  </button>
                </div>
              </div>
            )}
          </form>

          <aside className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4 h-fit">
            <h2 className="font-semibold text-stone-900">
              Reserved Items (Drop #{reservation.drop.dropNumber})
            </h2>
            <div className="space-y-2.5 text-sm">
              {reservation.items.map((item) => (
                <div key={item.productId} className="flex justify-between gap-2">
                  <span className="text-stone-700">
                    {item.qty}× {item.title}
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatCurrency(item.price * item.qty)}
                  </span>
                </div>
              ))}
            </div>
            <div className="border-t border-stone-200 pt-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatCurrency(reservation.subtotal)}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Insured Craft Shipping</span>
                <span className="tabular-nums">
                  {reservation.shippingFee === 0 ? "Free" : formatCurrency(reservation.shippingFee)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-stone-900 pt-1">
                <span>Total</span>
                <span className="tabular-nums">{formatCurrency(reservation.grossTotal)}</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

export default CheckoutPage;
