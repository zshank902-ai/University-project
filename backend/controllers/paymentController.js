const defaultModels = require("../models");
const {
  ReservationError,
  releaseReservation,
} = require("../services/reservationService");
const {
  verifyRazorpayPaymentSignature,
  verifyWebhookSignature,
  createPaymentIntent,
  finalizePaidOrder,
} = require("../services/paymentService");

exports.createPaymentIntentController = async (req, res) => {
  try {
    const {
      reservationToken,
      idempotencyKey,
      shippingAddress,
      customerEmail,
      customerName,
      currency,
    } = req.body;

    const intent = await createPaymentIntent({
      reservationToken,
      idempotencyKey,
      shippingAddress,
      customerEmail: customerEmail || req.user?.email,
      customerName: customerName || req.user?.name,
      userId: req.user?._id || null,
      currency,
      models: req.models || defaultModels,
    });

    const isMockGateway =
      intent.gatewayProvider === "mock" &&
      (process.env.NODE_ENV !== "production" ||
        process.env.PAYMENT_PROVIDER === "mock" ||
        !process.env.RAZORPAY_KEY_ID ||
        !process.env.RAZORPAY_KEY_SECRET);

    const mockSig = isMockGateway
      ? require("../services/paymentService").computeRazorpayPaymentSignature({
          gatewayOrderId: intent.gatewayOrderId,
          gatewayPaymentId: `pay_demo_${intent.gatewayOrderId}`,
          secret: process.env.RAZORPAY_KEY_SECRET || "mock_razorpay_secret",
        })
      : undefined;

    return res.status(intent.reused ? 200 : 201).json({
      success: true,
      reused: intent.reused,
      orderNumber: intent.order.orderNumber,
      lookupToken: intent.order.lookupToken,
      gatewayOrderId: intent.gatewayOrderId,
      amountPaise: intent.amountMinor || intent.amountPaise || Math.round(intent.order.netAmount),
      currency: intent.order.currency,
      gatewayProvider: intent.gatewayProvider,
      keyId: intent.keyId,
      ...(mockSig
        ? {
            demoPaymentPayload: {
              gatewayOrderId: intent.gatewayOrderId,
              gatewayPaymentId: `pay_demo_${intent.gatewayOrderId}`,
              signature: mockSig,
            },
          }
        : {}),
    });
  } catch (error) {
    if (error instanceof ReservationError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({ success: false, message: "Failed to create payment intent" });
  }
};

exports.verifyPaymentController = async (req, res) => {
  try {
    const { gatewayOrderId, gatewayPaymentId, signature } = req.body;
    if (!gatewayOrderId || !gatewayPaymentId || !signature) {
      return res.status(400).json({
        success: false,
        message: "gatewayOrderId, gatewayPaymentId, and signature are required",
      });
    }

    const valid = verifyRazorpayPaymentSignature({
      gatewayOrderId,
      gatewayPaymentId,
      signature,
    });
    if (!valid) {
      return res.status(400).json({
        success: false,
        code: "INVALID_SIGNATURE",
        message: "Payment signature verification failed",
      });
    }

    const result = await finalizePaidOrder({
      gatewayOrderId,
      gatewayPaymentId,
      models: req.models || defaultModels,
    });
    return res.status(200).json({
      success: true,
      alreadyConfirmed: result.alreadyConfirmed,
      oversellPreventedRefund: result.oversellPreventedRefund,
      orderNumber: result.order.orderNumber,
      lookupToken: result.order.lookupToken,
      status: result.order.status,
    });
  } catch (error) {
    if (error instanceof ReservationError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({ success: false, message: "Failed to verify payment" });
  }
};

exports.handlePaymentWebhook = async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"];
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const isValid = verifyWebhookSignature({ rawBody, signature });
    if (!isValid) {
      return res.status(400).json({
        success: false,
        code: "INVALID_WEBHOOK_SIGNATURE",
        message: "Invalid webhook signature",
      });
    }

    const event = req.body?.event;
    const paymentEntity = req.body?.payload?.payment?.entity;
    const orderEntity = req.body?.payload?.order?.entity;
    const gatewayOrderId = paymentEntity?.order_id || orderEntity?.id || req.body?.gatewayOrderId;
    const gatewayPaymentId = paymentEntity?.id || req.body?.gatewayPaymentId;

    if (event === "payment.captured" || event === "order.paid") {
      if (!gatewayOrderId) {
        return res.status(400).json({ success: false, message: "Missing gateway order ID" });
      }
      const result = await finalizePaidOrder({
        gatewayOrderId,
        gatewayPaymentId,
        models: req.models || defaultModels,
      });
      return res.status(200).json({
        success: true,
        handled: event,
        alreadyConfirmed: result.alreadyConfirmed,
        oversellPreventedRefund: result.oversellPreventedRefund,
        orderNumber: result.order.orderNumber,
        status: result.order.status,
      });
    }

    if (event === "payment.failed" && gatewayOrderId) {
      const { Order, InventoryReservation } = req.models || defaultModels;
      const order = await Order.findOne({ gatewayOrderId }).lean();
      if (order && order.status === "pending_payment" && order.reservationId) {
        const resDoc = await InventoryReservation.findById(order.reservationId).lean();
        if (resDoc?.reservationToken) {
          await releaseReservation({
            reservationToken: resDoc.reservationToken,
            models: req.models || defaultModels,
          });
        }
      }
      return res.status(200).json({ success: true, handled: event });
    }

    return res.status(200).json({ success: true, ignored: event || "unknown" });
  } catch (error) {
    if (error instanceof ReservationError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({ success: false, message: "Webhook processing failed" });
  }
};

// Backwards-compatible exports for existing PaymentRoutes
exports.createOrder = exports.createPaymentIntentController;
exports.getPaymentDetails = async (req, res) => {
  const { Order } = req.models || defaultModels;
  const { paymentId } = req.params;
  const order = await Order.findOne({
    $or: [{ gatewayPaymentId: paymentId }, { gatewayOrderId: paymentId }],
  }).select("orderNumber status netAmount currency paymentGateway");
  if (!order) {
    return res.status(404).json({ success: false, message: "Payment record not found" });
  }
  return res.status(200).json({ success: true, order });
};
