const crypto = require("crypto");
const Razorpay = require("razorpay");
const defaultModels = require("../models");
const { ReservationError, invalidateCatalogCache } = require("./reservationService");

const DEFAULT_SHIPPING_FEE = Number(process.env.SHIPPING_FEE_KRW || 4000);
const FREE_SHIPPING_THRESHOLD = Number(process.env.FREE_SHIPPING_THRESHOLD_KRW || 100000);
// Payment gateway fee in basis points (default 236 bps = 2.36%)
const DEFAULT_GATEWAY_FEE_BPS = Number(process.env.GATEWAY_FEE_BPS || 236);

function toMinorUnits(amount, currency = "KRW") {
  const zeroDecimal = ["KRW", "JPY"].includes(String(currency || "KRW").toUpperCase());
  return zeroDecimal ? Math.round(amount) : Math.round(amount * 100);
}

function calculateShippingFee(subtotal) {
  if (subtotal <= 0) return 0;
  return subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : DEFAULT_SHIPPING_FEE;
}

function calculateGatewayFee(grossAmount, paymentGateway = "razorpay", currency = "KRW") {
  if (paymentGateway === "legacy" || paymentGateway === "manual") return 0;
  const raw = (grossAmount * DEFAULT_GATEWAY_FEE_BPS) / 10000;
  const zeroDecimal = ["KRW", "JPY"].includes(String(currency || "KRW").toUpperCase());
  return zeroDecimal ? Math.round(raw) : Number(raw.toFixed(2));
}

function calculateItemPayout(unitPrice, qty, artisan) {
  const grossLine = unitPrice * qty;
  if (artisan.payoutModel === "fixed") {
    return Number(((artisan.fixedPayoutAmount || 0) * qty).toFixed(2));
  }
  const rate = artisan.commissionRate !== undefined ? artisan.commissionRate : 70;
  return Number(((grossLine * rate) / 100).toFixed(2));
}

function timingSafeHexEquals(a, b) {
  if (!a || !b || typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function computeRazorpayPaymentSignature({ gatewayOrderId, gatewayPaymentId, secret }) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest("hex");
}

function verifyRazorpayPaymentSignature({
  gatewayOrderId,
  gatewayPaymentId,
  signature,
  secret = process.env.RAZORPAY_KEY_SECRET || "mock_razorpay_secret",
}) {
  const expected = computeRazorpayPaymentSignature({
    gatewayOrderId,
    gatewayPaymentId,
    secret,
  });
  return timingSafeHexEquals(expected, signature);
}

function computeWebhookSignature({ rawBody, secret }) {
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

function verifyWebhookSignature({
  rawBody,
  signature,
  secret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || "mock_webhook_secret",
}) {
  const expected = computeWebhookSignature({ rawBody, secret });
  return timingSafeHexEquals(expected, signature);
}

function getDefaultGatewayClient() {
  const isTestEnv = process.env.NODE_ENV === "test";
  const provider =
    process.env.PAYMENT_PROVIDER ||
    (!isTestEnv && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
      ? "razorpay"
      : "mock");

  if (provider === "razorpay" && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    const sdk = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
    return {
      provider: "razorpay",
      keyId: process.env.RAZORPAY_KEY_ID,
      async createOrder({ amountPaise, currency, receipt }) {
        return sdk.orders.create({
          amount: amountPaise,
          currency,
          receipt,
          payment_capture: 1,
        });
      },
    };
  }

  return {
    provider: "mock",
    keyId: "rzp_test_mock_key",
    async createOrder({ amountPaise, currency, receipt }) {
      return {
        id: `order_mock_${crypto.randomBytes(6).toString("hex")}`,
        amount: amountPaise,
        currency,
        receipt,
        status: "created",
      };
    },
  };
}

/**
 * Creates a payment intent/order outside DB transactions for an active reservation.
 * Idempotent on `idempotencyKey`.
 */
async function createPaymentIntent({
  reservationToken,
  idempotencyKey,
  shippingAddress,
  customerEmail,
  customerName = "",
  userId = null,
  currency = "KRW",
  now = new Date(),
  models = defaultModels,
  gatewayClient = getDefaultGatewayClient(),
}) {
  const { InventoryReservation, Product, Artisan, Order } = models;

  if (!reservationToken) {
    throw new ReservationError("reservationToken is required", 400, "MISSING_RESERVATION");
  }
  const effectiveIdempotencyKey =
    idempotencyKey || `intent_${reservationToken}`;

  const existingOrder = await Order.findOne({ idempotencyKey: effectiveIdempotencyKey }).lean();
  if (existingOrder) {
    return {
      reused: true,
      order: existingOrder,
      gatewayOrderId: existingOrder.gatewayOrderId,
      gatewayProvider: gatewayClient.provider,
      keyId: gatewayClient.keyId,
    };
  }

  const reservation = await InventoryReservation.findOne({ reservationToken });
  if (!reservation) {
    throw new ReservationError("Reservation not found", 404, "RESERVATION_NOT_FOUND");
  }
  if (reservation.status !== "active" || new Date(reservation.expiresAt) <= now) {
    throw new ReservationError(
      "Your checkout reservation has expired. Please review item availability.",
      409,
      "RESERVATION_EXPIRED"
    );
  }

  if (!shippingAddress || !shippingAddress.fullName || !shippingAddress.address || !shippingAddress.city || !shippingAddress.postalCode) {
    throw new ReservationError("Complete shipping address is required", 400, "INVALID_ADDRESS");
  }

  const email = (customerEmail || reservation.customerEmail || "").toLowerCase().trim();
  if (!email) {
    throw new ReservationError("Customer email is required", 400, "EMAIL_REQUIRED");
  }

  const productIds = reservation.items.map((i) => i.productId);
  const products = await Product.find({ _id: { $in: productIds } }).lean();
  const productMap = new Map(products.map((p) => [String(p._id), p]));

  const artisanIds = [...new Set(products.map((p) => String(p.artisanId)))];
  const artisans = await Artisan.find({ _id: { $in: artisanIds } }).lean();
  const artisanMap = new Map(artisans.map((a) => [String(a._id), a]));

  let subtotal = 0;
  const orderItems = reservation.items.map((item) => {
    const product = productMap.get(String(item.productId));
    if (!product) {
      throw new ReservationError("Product missing while creating order", 404, "PRODUCT_NOT_FOUND");
    }
    const artisan = artisanMap.get(String(product.artisanId));
    if (!artisan) {
      throw new ReservationError("Artisan missing for product", 404, "ARTISAN_NOT_FOUND");
    }
    subtotal += product.price * item.qty;
    return {
      productId: product._id,
      artisanId: artisan._id,
      titleSnapshot: product.title,
      qty: item.qty,
      unitPrice: product.price,
      artisanPayoutAmount: calculateItemPayout(product.price, item.qty, artisan),
    };
  });

  const shippingFee = calculateShippingFee(subtotal);
  const grossTotal = Number((subtotal + shippingFee).toFixed(2));
  const amountMinor = toMinorUnits(grossTotal, currency);

  // External gateway call happens cleanly outside any DB lock/transaction
  const gatewayOrder = await gatewayClient.createOrder({
    amountPaise: amountMinor,
    currency,
    receipt: `rcpt_${reservationToken.slice(0, 18)}`,
  });

  const order = await Order.create({
    dropId: reservation.dropId,
    userId: userId || reservation.userId || undefined,
    customerEmail: email,
    customerName: customerName || shippingAddress.fullName,
    shippingAddress,
    items: orderItems,
    subtotal,
    shippingFee,
    gatewayFee: 0,
    refundedAmount: 0,
    netAmount: grossTotal,
    currency,
    paymentGateway: gatewayClient.provider === "mock" ? "razorpay" : gatewayClient.provider,
    gatewayOrderId: gatewayOrder.id,
    idempotencyKey: effectiveIdempotencyKey,
    reservationId: reservation._id,
    status: "pending_payment",
  });

  await InventoryReservation.updateOne(
    { _id: reservation._id, status: "active" },
    { $set: { paymentOrderId: gatewayOrder.id, orderId: order._id } }
  );

  return {
    reused: false,
    order,
    gatewayOrderId: gatewayOrder.id,
    amountMinor,
    amountPaise: amountMinor,
    currency,
    gatewayProvider: gatewayClient.provider,
    keyId: gatewayClient.keyId,
  };
}

/**
 * Idempotently converts a paid order from pending_payment -> confirmed and consumes reserved stock.
 * Safe against duplicate frontend verification + asynchronous webhook deliveries.
 */
async function finalizePaidOrder({
  gatewayOrderId,
  gatewayPaymentId,
  now = new Date(),
  models = defaultModels,
}) {
  const { Order, InventoryReservation, Product } = models;

  const order = await Order.findOne({ gatewayOrderId });
  if (!order) {
    throw new ReservationError("Order for payment not found", 404, "ORDER_NOT_FOUND");
  }

  if (["confirmed", "packing", "shipped", "delivered"].includes(order.status)) {
    return { alreadyConfirmed: true, oversellPreventedRefund: false, order };
  }

  if (order.status === "refunded") {
    return { alreadyConfirmed: false, oversellPreventedRefund: true, order };
  }

  // Atomically claim a single-winner lock on the order so concurrent verify + webhook
  // callbacks cannot both execute reservation conversion/fallback.
  const claimedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      status: { $in: ["pending_payment", "expired"] },
      paymentLock: { $ne: true },
    },
    {
      $set: {
        paymentLock: true,
        gatewayPaymentId: gatewayPaymentId || order.gatewayPaymentId,
      },
    },
    { new: true }
  );

  if (!claimedOrder) {
    // Wait briefly if the winning concurrent request is mid-finalization
    let latest = await Order.findById(order._id);
    for (let attempt = 0; attempt < 10 && latest?.paymentLock; attempt += 1) {
      await new Promise((r) => setTimeout(r, 15));
      latest = await Order.findById(order._id);
    }
    return {
      alreadyConfirmed: ["confirmed", "packing", "shipped", "delivered"].includes(latest?.status),
      oversellPreventedRefund: latest?.status === "refunded",
      order: latest,
    };
  }

  try {
    // Try to convert an active reservation cleanly
    const convertedReservation = claimedOrder.reservationId
      ? await InventoryReservation.findOneAndUpdate(
          { _id: claimedOrder.reservationId, status: "active" },
          {
            $set: {
              status: "converted",
              convertedAt: now,
              orderId: claimedOrder._id,
            },
          },
          { new: true }
        )
      : null;

    if (convertedReservation) {
      for (const item of convertedReservation.items) {
        const updated = await Product.findOneAndUpdate(
          { _id: item.productId, reservedStock: { $gte: item.qty } },
          { $inc: { reservedStock: -item.qty } },
          { new: true }
        );
        if (updated && updated.availableStock === 0 && updated.reservedStock === 0) {
          await Product.updateOne(
            { _id: updated._id, status: "active" },
            { $set: { status: "sold_out" } }
          );
        }
      }
    } else {
      // Late payment after TTL expiry: attempt atomic grab from availableStock; if sold out, refund.
      const reAcquired = [];
      let failedFallback = false;
      for (const item of claimedOrder.items) {
        const grabbed = await Product.findOneAndUpdate(
          { _id: item.productId, status: "active", availableStock: { $gte: item.qty } },
          { $inc: { availableStock: -item.qty } },
          { new: true }
        );
        if (!grabbed) {
          failedFallback = true;
          break;
        }
        reAcquired.push({ productId: item.productId, qty: item.qty, updated: grabbed });
      }

      if (failedFallback) {
        for (const entry of reAcquired) {
          await Product.findOneAndUpdate(
            { _id: entry.productId },
            { $inc: { availableStock: entry.qty } }
          );
        }
        const gross = Number(((claimedOrder.subtotal || 0) + (claimedOrder.shippingFee || 0)).toFixed(2));
        const refundedOrder = await Order.findByIdAndUpdate(
          claimedOrder._id,
          {
            $set: {
              status: "refunded",
              paymentLock: false,
              refundedAmount: gross,
              netAmount: 0,
              refundedAt: now,
              refundReason: "Checkout reservation expired and item sold out before payment completed",
            },
          },
          { new: true }
        );
        invalidateCatalogCache();
        return {
          alreadyConfirmed: false,
          oversellPreventedRefund: true,
          order: refundedOrder,
        };
      }

      for (const entry of reAcquired) {
        if (entry.updated.availableStock === 0 && entry.updated.reservedStock === 0) {
          await Product.updateOne(
            { _id: entry.productId, status: "active" },
            { $set: { status: "sold_out" } }
          );
        }
      }
    }

    const gross = Number(((claimedOrder.subtotal || 0) + (claimedOrder.shippingFee || 0)).toFixed(2));
    const gatewayFee = calculateGatewayFee(gross, claimedOrder.paymentGateway, claimedOrder.currency);

    const confirmedOrder = await Order.findByIdAndUpdate(
      claimedOrder._id,
      {
        $set: {
          status: "confirmed",
          paymentLock: false,
          gatewayFee,
          gatewayPaymentId: gatewayPaymentId || claimedOrder.gatewayPaymentId,
        },
      },
      { new: true }
    );

    invalidateCatalogCache();

    return {
      alreadyConfirmed: false,
      oversellPreventedRefund: false,
      order: confirmedOrder,
    };
  } catch (err) {
    await Order.updateOne({ _id: claimedOrder._id }, { $set: { paymentLock: false } });
    throw err;
  }
}

module.exports = {
  calculateShippingFee,
  calculateGatewayFee,
  calculateItemPayout,
  computeRazorpayPaymentSignature,
  verifyRazorpayPaymentSignature,
  computeWebhookSignature,
  verifyWebhookSignature,
  getDefaultGatewayClient,
  createPaymentIntent,
  finalizePaidOrder,
};
