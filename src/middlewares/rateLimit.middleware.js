const { redisClient } = require("../config/redis");

const memoryBuckets = new Map();

const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refillPerSec = tonumber(ARGV[2])
local nowMs = tonumber(ARGV[3])
local ttlSec = tonumber(ARGV[4])

local tokens = tonumber(redis.call('HGET', key, 'tokens'))
local lastMs = tonumber(redis.call('HGET', key, 'lastMs'))

if tokens == nil or lastMs == nil then
  tokens = capacity
  lastMs = nowMs
else
  local elapsed = math.max(0, (nowMs - lastMs) / 1000.0)
  tokens = math.min(capacity, tokens + elapsed * refillPerSec)
  lastMs = nowMs
end

local allowed = 0
local retryAfter = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
else
  retryAfter = math.ceil((1 - tokens) / refillPerSec)
end

redis.call('HSET', key, 'tokens', tostring(tokens), 'lastMs', tostring(lastMs))
redis.call('EXPIRE', key, ttlSec)

local resetSec = math.ceil((capacity - tokens) / refillPerSec)
return { allowed, math.floor(tokens), retryAfter, resetSec }
`;

function consumeMemoryTokenBucket(key, capacity, refillPerSecond, nowMs) {
  const existing = memoryBuckets.get(key);
  let tokens = capacity;
  let lastMs = nowMs;

  if (existing) {
    const elapsedSec = Math.max(0, (nowMs - existing.lastMs) / 1000);
    tokens = Math.min(capacity, existing.tokens + elapsedSec * refillPerSecond);
  }

  let allowed = false;
  let retryAfter = 0;

  if (tokens >= 1) {
    tokens -= 1;
    allowed = true;
  } else {
    retryAfter = Math.max(1, Math.ceil((1 - tokens) / refillPerSecond));
  }

  memoryBuckets.set(key, { tokens, lastMs });
  const resetSec = Math.max(0, Math.ceil((capacity - tokens) / refillPerSecond));

  return {
    allowed,
    remaining: Math.floor(tokens),
    retryAfter,
    resetSec,
  };
}

async function consumeRedisTokenBucket(key, capacity, refillPerSecond, nowMs) {
  const ttlSec = Math.max(60, Math.ceil(capacity / refillPerSecond) + 60);
  const result = await redisClient.eval(TOKEN_BUCKET_LUA, {
    keys: [key],
    arguments: [
      String(capacity),
      String(refillPerSecond),
      String(nowMs),
      String(ttlSec),
    ],
  });

  return {
    allowed: Number(result[0]) === 1,
    remaining: Math.max(0, Number(result[1]) || 0),
    retryAfter: Math.max(0, Number(result[2]) || 0),
    resetSec: Math.max(0, Number(result[3]) || 0),
  };
}

/**
 * Evaluate a Token Bucket rate limit for a request.
 * Returns true if a token was consumed, false if 429 was sent.
 */
async function evaluateTokenBucket(req, res, config) {
  const {
    prefix,
    capacity,
    refillPerSecond,
    demoCapacity,
    demoRefillPerSecond,
    keyGenerator,
    demoKeyGenerator,
    message,
    demoMessage,
  } = config;

  try {
    const isDemo = Boolean(req.user?.isDemo);
    const activeCapacity =
      isDemo && typeof demoCapacity === "number" ? demoCapacity : capacity;
    const activeRefill =
      isDemo && typeof demoRefillPerSecond === "number"
        ? demoRefillPerSecond
        : refillPerSecond;
    const activePrefix = isDemo ? `tb_demo_${prefix}` : `tb_${prefix}`;
    const subject = isDemo
      ? demoKeyGenerator
        ? demoKeyGenerator(req)
        : req.ip || "unknown"
      : keyGenerator
        ? keyGenerator(req)
        : req.ip || "unknown";

    const key = `rl:${activePrefix}:${subject}`;
    const nowMs = Date.now();

    let bucketResult;
    if (redisClient.isOpen) {
      try {
        bucketResult = await consumeRedisTokenBucket(
          key,
          activeCapacity,
          activeRefill,
          nowMs,
        );
      } catch (redisErr) {
        console.warn(
          `Redis token bucket fallback to memory (${prefix}):`,
          redisErr.message,
        );
        bucketResult = consumeMemoryTokenBucket(
          key,
          activeCapacity,
          activeRefill,
          nowMs,
        );
      }
    } else {
      bucketResult = consumeMemoryTokenBucket(
        key,
        activeCapacity,
        activeRefill,
        nowMs,
      );
    }

    res.setHeader("RateLimit-Limit", String(activeCapacity));
    res.setHeader("RateLimit-Remaining", String(bucketResult.remaining));
    res.setHeader("RateLimit-Reset", String(bucketResult.resetSec));

    if (!bucketResult.allowed) {
      const waitSec = Math.max(1, bucketResult.retryAfter);
      res.setHeader("Retry-After", String(waitSec));
      const activeMessage = isDemo && demoMessage ? demoMessage : message;
      res.status(429).json({
        message:
          activeMessage ||
          `Rate limit reached. Next token available in ${waitSec}s.`,
        retryAfterSeconds: waitSec,
      });
      return false;
    }

    return true;
  } catch (error) {
    console.error(`Token bucket error (${prefix}):`, error);
    return true;
  }
}

function createTokenBucketMiddleware(config) {
  return async function tokenBucketMiddleware(req, res, next) {
    const allowed = await evaluateTokenBucket(req, res, config);
    if (!allowed) return undefined;
    return next();
  };
}

// Standard API routes: 30-token bucket refilling at 1 token/second
const standardApiRateLimiter = createTokenBucketMiddleware({
  prefix: "api",
  capacity: 30,
  refillPerSecond: 1,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  demoKeyGenerator: (req) => req.ip || "unknown",
  message: "Too many requests. Please wait a second and try again.",
});

// Auth endpoints: 10-token bucket refilling at 1 token/minute
const authRateLimiter = createTokenBucketMiddleware({
  prefix: "auth",
  capacity: 10,
  refillPerSecond: 1 / 60,
  keyGenerator: (req) => req.ip || "unknown",
  message:
    "Too many authentication attempts. Please wait a minute and try again.",
});

// Cached tailored resume preview & cached PDF downloads: 15-token bucket, 1 token every 4 seconds
const cachedResumeConfig = {
  prefix: "cached_resume",
  capacity: 15,
  refillPerSecond: 0.25,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  demoKeyGenerator: (req) => req.ip || "unknown",
  message:
    "Too many cached resume requests. Please wait a few seconds and try again.",
};

async function checkCachedResumeRateLimit(req, res) {
  return evaluateTokenBucket(req, res, cachedResumeConfig);
}

// Heavy Gemini AI generation (report / tailored resume): 5-token burst, refills ~1 token every 6 minutes
const reportGenerationConfig = {
  prefix: "report_gen",
  capacity: 5,
  refillPerSecond: 1 / 360,
  demoCapacity: 2,
  demoRefillPerSecond: 1 / 1800,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  demoKeyGenerator: (req) => req.ip || "unknown",
  message:
    "AI generation bucket empty. Tokens refill automatically over time—please try again in a few minutes.",
  demoMessage:
    "Demo Mode AI generation limit reached. Register a free account for higher limits!",
};

const reportGenerationRateLimiter = createTokenBucketMiddleware(
  reportGenerationConfig,
);

async function checkReportGenerationRateLimit(req, res) {
  return evaluateTokenBucket(req, res, reportGenerationConfig);
}

// Interactive AI (evaluate answer & coach stream): 10-token burst, refills 1 token every 30 seconds
const aiInteractiveRateLimiter = createTokenBucketMiddleware({
  prefix: "ai_interactive",
  capacity: 10,
  refillPerSecond: 1 / 30,
  demoCapacity: 5,
  demoRefillPerSecond: 1 / 120,
  keyGenerator: (req) => req.user?.id || req.ip || "unknown",
  demoKeyGenerator: (req) => req.ip || "unknown",
  message:
    "AI practice/coach bucket empty. Next token refills shortly—please wait a moment.",
  demoMessage:
    "Demo Mode AI practice limit reached. Register a free account for higher limits!",
});

module.exports = {
  createTokenBucketMiddleware,
  consumeMemoryTokenBucket,
  standardApiRateLimiter,
  authRateLimiter,
  reportGenerationRateLimiter,
  checkReportGenerationRateLimit,
  checkCachedResumeRateLimit,
  aiInteractiveRateLimiter,
};
