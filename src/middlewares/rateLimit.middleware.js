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
 * Evaluate rate limit for a request. Returns true if allowed, false if 429 was sent.
 */
async function evaluateRateLimit(req, res, config) {
  const {
    prefix,
    windowSeconds,
    maxRequests,
    demoWindowSeconds,
    demoMaxRequests,
    keyGenerator,
    demoKeyGenerator,
    message,
    demoMessage,
  } = config;

  try {
    const isDemo = Boolean(req.user?.isDemo);
    const activeWindowSeconds =
      isDemo && demoWindowSeconds ? demoWindowSeconds : windowSeconds;
    const activeMaxRequests =
      isDemo && typeof demoMaxRequests === "number"
        ? demoMaxRequests
        : maxRequests;
    const activePrefix = isDemo ? `demo_${prefix}` : prefix;
    const subject = isDemo
      ? demoKeyGenerator
        ? demoKeyGenerator(req)
        : req.ip || "unknown"
      : keyGenerator
        ? keyGenerator(req)
        : req.ip || "unknown";

    const key = `rl:${activePrefix}:${subject}`;
    const windowMs = activeWindowSeconds * 1000;

    const { count, ttlSeconds } = redisClient.isOpen
      ? await consumeRedisLimit(key, activeWindowSeconds)
      : consumeMemoryLimit(key, windowMs);

    const remaining = Math.max(0, activeMaxRequests - count);
    res.setHeader("RateLimit-Limit", String(activeMaxRequests));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(ttlSeconds));

    if (count > activeMaxRequests) {
      res.setHeader("Retry-After", String(ttlSeconds));
      const activeMessage = isDemo && demoMessage ? demoMessage : message;
      res.status(429).json({
        message:
          activeMessage ||
          `Too many requests. Please wait ${ttlSeconds} seconds and try again.`,
        retryAfterSeconds: ttlSeconds,
      });
      return false;
    }

    return true;
  } catch (error) {
    console.error(`Rate limiter error (${prefix}):`, error);
    return true;
  }
}

/**
 * Create a Redis-backed rate limiter middleware with an automatic in-memory fallback.
 * Supports separate stricter limits for Demo Mode users (keyed by IP).
 */
function createRateLimiter(config) {
  return async function rateLimiter(req, res, next) {
    const allowed = await evaluateRateLimit(req, res, config);
    if (!allowed) return undefined;
    return next();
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

const reportGenerationConfig = {
  prefix: "report_gen",
  windowSeconds: 60 * 60,
  maxRequests: 10,
  demoWindowSeconds: 60 * 60,
  demoMaxRequests: 2,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  demoKeyGenerator: (req) => req.ip || "unknown",
  message:
    "Hourly AI generation limit reached (10/hour). Please try again later.",
  demoMessage:
    "Demo Mode limit reached (2 custom reports/hour). Register a free account for full limits!",
};

const reportGenerationRateLimiter = createRateLimiter(reportGenerationConfig);

async function checkReportGenerationRateLimit(req, res) {
  return evaluateRateLimit(req, res, reportGenerationConfig);
}

const aiInteractiveRateLimiter = createRateLimiter({
  prefix: "ai_interactive",
  windowSeconds: 15 * 60,
  maxRequests: 30,
  demoWindowSeconds: 60 * 60,
  demoMaxRequests: 10,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  demoKeyGenerator: (req) => req.ip || "unknown",
  message:
    "Too many AI practice or coach requests. Please slow down and try again shortly.",
  demoMessage:
    "Demo Mode AI practice limit reached (10 evaluations/coach turns per hour). Register a free account for full access!",
});

module.exports = {
  createRateLimiter,
  authRateLimiter,
  reportGenerationRateLimiter,
  checkReportGenerationRateLimit,
  aiInteractiveRateLimiter,
};
