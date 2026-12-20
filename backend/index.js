require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { connectDB, disconnectDB } = require("./config/db");
const { createRateLimiter } = require("./Middleware/rateLimiter");
const { startExpirySweeper, stopExpirySweeper } = require("./services/expirySweeper");

const authRouter = require("./routes/AuthRouter");
const orderRoutes = require("./routes/OrderRoute");
const paymentRoutes = require("./routes/PaymentRoutes");
const dropRoutes = require("./routes/DropRoutes");
const checkoutRoutes = require("./routes/CheckoutRoutes");
const artisanRoutes = require("./routes/ArtisanRoutes");
const adminRoutes = require("./routes/AdminRoutes");

function createApp(options = {}) {
  const app = express();

  const allowedOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://e-commerce-ten-phi-60.vercel.app",
    ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(",").map((s) => s.trim()) : []),
  ];

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("Not allowed by CORS"));
        }
      },
      credentials: true,
    })
  );

  // Capture rawBytes for webhook HMAC verification
  app.use(
    express.json({
      limit: "1mb",
      verify(req, _res, buf) {
        req.rawBody = buf;
      },
    })
  );

  if (options.models) {
    app.use((req, _res, next) => {
      req.models = options.models;
      next();
    });
  }

  const disableRateLimit = options.disableRateLimit ?? process.env.NODE_ENV === "test";

  const readLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: options.readRateLimitMax || 300,
    keyPrefix: "read",
    skip: () => disableRateLimit,
  });

  const writeBurstLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: options.writeRateLimitMax || 30,
    keyPrefix: "write",
    message: "Too many checkout or auth requests from this IP. Please wait a moment.",
    skip: () => disableRateLimit,
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({ ok: true, serverNow: new Date().toISOString() });
  });
  app.get("/", (_req, res) => {
    res.status(200).json({ name: "Kiln & Loom Drops API", ok: true });
  });

  app.use("/api/auth", writeBurstLimiter, authRouter);
  app.use("/api/drops", readLimiter, dropRoutes);
  app.use("/api/checkout", writeBurstLimiter, checkoutRoutes);
  app.use("/api/payments", paymentRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/artisan", artisanRoutes);
  app.use("/api/admin", adminRoutes);

  app.use((_req, res) => {
    res.status(404).json({ success: false, message: "API route not found" });
  });

  app.use((err, _req, res, _next) => {
    if (err.message === "Not allowed by CORS") {
      return res.status(403).json({ success: false, message: "CORS origin not allowed" });
    }
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ success: false, message: "Malformed JSON request body" });
    }
    return res.status(500).json({ success: false, message: "Internal Server Error" });
  });

  return app;
}

async function startServer() {
  await connectDB();
  const app = createApp();
  const PORT = process.env.PORT || 4000;
  startExpirySweeper({ intervalMs: Number(process.env.SWEEPER_INTERVAL_MS || 30000) });

  const server = app.listen(PORT, () => {
    console.log(`Server listening on ${PORT}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  const shutdown = async () => {
    stopExpirySweeper();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  return { app, server };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("Server failed to start:", err.message);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };
