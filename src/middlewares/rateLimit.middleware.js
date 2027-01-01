const { redisClient } = require("../config/redis");

const memoryStore = new Map();

function consumeMemoryLimit(key, windowMs) {
  const now = Date.now();
  const existing = memoryStore.get(key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    memoryStore.set(key, { count: 1, resetAt });
    return { count: 1, ttlSeconds: Math.ceil(windowMs / 1000) };
  }

  existing.count += 1;
  return {
    count: existing.count,
    ttlSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

async function consumeRedisLimit(key, windowSeconds) {
  const count = await redisClient.incr(key);
  if (count === 1) {
    await redisClient.expire(key, windowSeconds);
  }
  let ttlSeconds = await redisClient.ttl(key);
  if (ttlSeconds < 0) {
    await redisClient.expire(key, windowSeconds);
    ttlSeconds = windowSeconds;
  }
  return { count, ttlSeconds };
}

/**
 * Create a Redis-backed rate limiter middleware with an automatic in-memory fallback.
 */
function createRateLimiter({
  prefix,
  windowSeconds,
  maxRequests,
  keyGenerator,
  message,
}) {
  const windowMs = windowSeconds * 1000;

  return async function rateLimiter(req, res, next) {
    try {
      const subject = keyGenerator ? keyGenerator(req) : req.ip || "unknown";
      const key = `rl:${prefix}:${subject}`;

      const { count, ttlSeconds } = redisClient.isOpen
        ? await consumeRedisLimit(key, windowSeconds)
        : consumeMemoryLimit(key, windowMs);

      const remaining = Math.max(0, maxRequests - count);
      res.setHeader("RateLimit-Limit", String(maxRequests));
      res.setHeader("RateLimit-Remaining", String(remaining));
      res.setHeader("RateLimit-Reset", String(ttlSeconds));

      if (count > maxRequests) {
        res.setHeader("Retry-After", String(ttlSeconds));
        return res.status(429).json({
          message:
            message ||
            `Too many requests. Please wait ${ttlSeconds} seconds and try again.`,
          retryAfterSeconds: ttlSeconds,
        });
      }

      return next();
    } catch (error) {
      console.error(`Rate limiter error (${prefix}):`, error);
      return next();
    }
  };
}

const authRateLimiter = createRateLimiter({
  prefix: "auth",
  windowSeconds: 15 * 60,
  maxRequests: 15,
  keyGenerator: (req) => req.ip || "unknown",
  message:
    "Too many authentication attempts. Please wait a few minutes and try again.",
});

const reportGenerationRateLimiter = createRateLimiter({
  prefix: "report_gen",
  windowSeconds: 60 * 60,
  maxRequests: 10,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  message:
    "Hourly report/PDF generation limit reached (10/hour). Please try again later.",
});

const aiInteractiveRateLimiter = createRateLimiter({
  prefix: "ai_interactive",
  windowSeconds: 15 * 60,
  maxRequests: 30,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  message:
    "Too many AI practice or coach requests. Please slow down and try again shortly.",
});

module.exports = {
  createRateLimiter,
  authRateLimiter,
  reportGenerationRateLimiter,
  aiInteractiveRateLimiter,
};
