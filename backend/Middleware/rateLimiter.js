/**
 * Sliding-window rate limiter protecting auth & checkout spikes while allowing
 * high-volume cached catalog reads during Saturday 19:00 drops.
 */

function createRateLimiter({
  windowMs = 60 * 1000,
  max = 120,
  keyPrefix = "rl",
  message = "Too many requests, please retry shortly.",
  skip = () => false,
} = {}) {
  const buckets = new Map();

  // Periodic cleanup to avoid unbounded memory growth under rotating IPs
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(k);
      }
    }
  }, Math.max(windowMs, 30000));
  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    if (skip(req)) {
      return next();
    }

    const ip =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      "unknown";
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();

    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        message,
        retryAfterSec,
      });
    }

    return next();
  };
}

module.exports = {
  createRateLimiter,
};
