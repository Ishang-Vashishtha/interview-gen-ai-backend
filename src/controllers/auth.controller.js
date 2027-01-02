const crypto = require("crypto");
const userModel = require("../models/user.model");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const { redisClient } = require("../config/redis");
const { sendRegistrationOtpEmail } = require("../services/email.service");
const {
  ensureDemoSampleReport,
  DEMO_SESSION_TTL_MS,
} = require("../services/demoSeed.service");

const DEMO_USER_NAME = "Demo Visitor";

const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const DEMO_REFRESH_TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getAccessSecret() {
  return process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
}

function getRefreshSecret() {
  return process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
}

function getBaseCookieOptions() {
  const isCrossSiteProd =
    process.env.NODE_ENV === "production" || process.env.RENDER === "true";
  return {
    httpOnly: true,
    secure: isCrossSiteProd,
    sameSite: isCrossSiteProd ? "none" : "lax",
  };
}

function getAccessCookieOptions() {
  return {
    ...getBaseCookieOptions(),
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  };
}

function getRefreshCookieOptions(maxAgeSeconds) {
  return {
    ...getBaseCookieOptions(),
    path: "/api/auth",
    maxAge: maxAgeSeconds * 1000,
  };
}

function clearAuthCookies(res) {
  const base = getBaseCookieOptions();
  res.clearCookie("accessToken", { ...base, path: "/" });
  res.clearCookie("refreshToken", { ...base, path: "/api/auth" });
  res.clearCookie("token", { ...base, path: "/" });
}

function getRefreshRedisKey(userId, jti) {
  return `rt:${userId}:${jti}`;
}

async function revokeAllUserRefreshTokens(userId) {
  if (!redisClient.isOpen || !userId) return;
  try {
    const keys = [];
    for await (const batch of redisClient.scanIterator({
      MATCH: `rt:${userId}:*`,
      COUNT: 100,
    })) {
      if (Array.isArray(batch)) {
        keys.push(...batch);
      } else if (batch) {
        keys.push(batch);
      }
    }
    if (keys.length > 0) {
      await redisClient.del(keys);
    }
  } catch (err) {
    console.warn("Failed to revoke user refresh tokens:", err.message);
  }
}

async function issueAuthSession(res, user) {
  const isDemo = Boolean(user.isDemo);
  const displayUsername = isDemo ? DEMO_USER_NAME : user.username;
  const accessJti = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();
  const refreshTtlSeconds = isDemo
    ? DEMO_REFRESH_TOKEN_TTL_SECONDS
    : REFRESH_TOKEN_TTL_SECONDS;

  const accessToken = jwt.sign(
    {
      id: user._id,
      username: displayUsername,
      isDemo,
      type: "access",
      jti: accessJti,
    },
    getAccessSecret(),
    { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
  );

  const refreshToken = jwt.sign(
    {
      id: user._id,
      isDemo,
      type: "refresh",
      jti: refreshJti,
    },
    getRefreshSecret(),
    { expiresIn: refreshTtlSeconds },
  );

  if (redisClient.isOpen) {
    await redisClient.set(
      getRefreshRedisKey(user._id, refreshJti),
      "active",
      { EX: refreshTtlSeconds },
    );
  }

  res.cookie("accessToken", accessToken, getAccessCookieOptions());
  res.cookie(
    "refreshToken",
    refreshToken,
    getRefreshCookieOptions(refreshTtlSeconds),
  );
  // Remove legacy single-token cookie if present
  res.clearCookie("token", { ...getBaseCookieOptions(), path: "/" });

  return {
    id: user._id,
    username: displayUsername,
    email: user.email,
    isDemo,
  };
}

function getOtpRedisKey(email) {
  return `otp:register:${email}`;
}

function getOtpCooldownKey(email) {
  return `otp:cooldown:register:${email}`;
}

function hashOtp(otp) {
  return crypto.createHash("sha256").update(String(otp)).digest("hex");
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function timingSafeHexEqual(a, b) {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * @name registerUserController
 * @description Start registration by validating input, storing a pending registration + 6-digit OTP in Redis, and emailing the OTP
 * @access Public
 */
async function registerUserController(req, res) {
  try {
    const username = req.body.username?.trim();
    const rawEmail = req.body.email?.trim();
    const email = rawEmail?.toLowerCase();
    const password = req.body.password;

    if (!username || !password || !email) {
      return res
        .status(400)
        .json({ message: "Please provide username, email, and password." });
    }

    if (!EMAIL_REGEX.test(email)) {
      return res
        .status(400)
        .json({ message: "Please enter a valid email address." });
    }

    if (password.length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters long." });
    }

    const isUserAlreadyExists = await userModel.findOne({
      $or: [{ username }, { email: { $in: [rawEmail, email] } }],
    });

    if (isUserAlreadyExists) {
      if (isUserAlreadyExists.username === username) {
        return res.status(400).json({ message: "Username already exists." });
      }
      return res.status(400).json({ message: "Email already exists." });
    }

    const cooldownKey = getOtpCooldownKey(email);
    const cooldownTtl = await redisClient.ttl(cooldownKey);
    if (cooldownTtl > 0) {
      return res.status(429).json({
        message: `Please wait ${cooldownTtl}s before requesting another verification code.`,
        retryAfterSeconds: cooldownTtl,
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const otp = generateSixDigitOtp();
    const otpKey = getOtpRedisKey(email);

    const pendingPayload = {
      username,
      email,
      passwordHash,
      otpHash: hashOtp(otp),
      attempts: 0,
    };

    await redisClient.set(otpKey, JSON.stringify(pendingPayload), {
      EX: OTP_TTL_SECONDS,
    });
    await redisClient.set(cooldownKey, "1", {
      EX: OTP_RESEND_COOLDOWN_SECONDS,
    });

    try {
      await sendRegistrationOtpEmail({ to: email, username, otp });
    } catch (emailErr) {
      await redisClient.del([otpKey, cooldownKey]);
      console.error("Failed to send registration OTP email:", emailErr);
      return res.status(502).json({
        message:
          "Could not send verification email right now. Please try again shortly.",
      });
    }

    return res.status(200).json({
      requiresVerification: true,
      email,
      expiresInSeconds: OTP_TTL_SECONDS,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      message: "Verification code sent to your email.",
    });
  } catch (error) {
    console.error("Error in registerUserController:", error);
    return res.status(500).json({ message: "Failed to start registration." });
  }
}

/**
 * @name verifyOtpController
 * @description Verify 6-digit registration OTP from Redis, create MongoDB user, and issue JWT cookie
 * @access Public
 */
async function verifyOtpController(req, res) {
  try {
    const email = req.body.email?.trim().toLowerCase();
    const otp = req.body.otp?.trim();

    if (!email || !otp) {
      return res
        .status(400)
        .json({ message: "Please provide both email and verification code." });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res
        .status(400)
        .json({ message: "Verification code must be 6 digits." });
    }

    const otpKey = getOtpRedisKey(email);
    const cooldownKey = getOtpCooldownKey(email);
    const rawPending = await redisClient.get(otpKey);

    if (!rawPending) {
      return res.status(400).json({
        message:
          "Verification code expired or not found. Please register again.",
      });
    }

    const pending = JSON.parse(rawPending);

    if (pending.attempts >= MAX_OTP_ATTEMPTS) {
      await redisClient.del([otpKey, cooldownKey]);
      return res.status(429).json({
        message:
          "Too many incorrect attempts. Please register again to get a new code.",
      });
    }

    const candidateHash = hashOtp(otp);
    const isOtpValid = timingSafeHexEqual(candidateHash, pending.otpHash);

    if (!isOtpValid) {
      const nextAttempts = pending.attempts + 1;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await redisClient.del([otpKey, cooldownKey]);
        return res.status(429).json({
          message:
            "Too many incorrect attempts. Please register again to get a new code.",
        });
      }

      const remainingTtl = await redisClient.ttl(otpKey);
      await redisClient.set(
        otpKey,
        JSON.stringify({ ...pending, attempts: nextAttempts }),
        { EX: remainingTtl > 0 ? remainingTtl : OTP_TTL_SECONDS },
      );

      const remainingAttempts = MAX_OTP_ATTEMPTS - nextAttempts;
      return res.status(400).json({
        message: `Invalid verification code. ${remainingAttempts} attempt${remainingAttempts === 1 ? "" : "s"} remaining.`,
      });
    }

    const existingUser = await userModel.findOne({
      $or: [{ username: pending.username }, { email: pending.email }],
    });

    if (existingUser) {
      await redisClient.del([otpKey, cooldownKey]);
      return res.status(400).json({
        message:
          existingUser.username === pending.username
            ? "Username was already registered."
            : "Email was already registered.",
      });
    }

    const user = await userModel.create({
      username: pending.username,
      email: pending.email,
      password: pending.passwordHash,
      isVerified: true,
    });

    await redisClient.del([otpKey, cooldownKey]);

    const userPayload = await issueAuthSession(res, user);

    return res.status(201).json({
      message: "Email verified and user registered successfully.",
      user: userPayload,
    });
  } catch (error) {
    console.error("Error in verifyOtpController:", error);
    return res.status(500).json({ message: "Failed to verify OTP." });
  }
}

/**
 * @name resendOtpController
 * @description Resend a new 6-digit registration OTP with 60s cooldown enforcement
 * @access Public
 */
async function resendOtpController(req, res) {
  try {
    const email = req.body.email?.trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ message: "Email is required." });
    }

    const otpKey = getOtpRedisKey(email);
    const cooldownKey = getOtpCooldownKey(email);

    const rawPending = await redisClient.get(otpKey);
    if (!rawPending) {
      return res.status(400).json({
        message:
          "Registration session expired. Please submit your details again.",
      });
    }

    const cooldownTtl = await redisClient.ttl(cooldownKey);
    if (cooldownTtl > 0) {
      return res.status(429).json({
        message: `Please wait ${cooldownTtl}s before resending the code.`,
        retryAfterSeconds: cooldownTtl,
      });
    }

    const pending = JSON.parse(rawPending);
    const otp = generateSixDigitOtp();

    await redisClient.set(
      otpKey,
      JSON.stringify({
        ...pending,
        otpHash: hashOtp(otp),
        attempts: 0,
      }),
      { EX: OTP_TTL_SECONDS },
    );
    await redisClient.set(cooldownKey, "1", {
      EX: OTP_RESEND_COOLDOWN_SECONDS,
    });

    try {
      await sendRegistrationOtpEmail({
        to: email,
        username: pending.username,
        otp,
      });
    } catch (emailErr) {
      await redisClient.del(cooldownKey);
      console.error("Failed to resend OTP email:", emailErr);
      return res.status(502).json({
        message:
          "Could not resend verification email right now. Please try again.",
      });
    }

    return res.status(200).json({
      message: "A new verification code has been sent to your email.",
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    });
  } catch (error) {
    console.error("Error in resendOtpController:", error);
    return res
      .status(500)
      .json({ message: "Failed to resend verification code." });
  }
}

/**
 * @name loginUserController
 * @description login a user, expect email and password in request body
 * @access Public
 */
async function loginUserController(req, res) {
  try {
    const rawEmail = req.body.email?.trim();
    const email = rawEmail?.toLowerCase();
    const password = req.body.password;

    if (!rawEmail || !password) {
      return res
        .status(400)
        .json({ message: "Please provide email and password." });
    }

    const user = await userModel.findOne({
      email: { $in: [rawEmail, email] },
    });

    if (!user) {
      return res.status(400).json({
        message: "User not found",
      });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(400).json({ message: "Invalid password" });
    }

    const userPayload = await issueAuthSession(res, user);

    return res.status(200).json({
      message: "User logged in successfully",
      user: userPayload,
    });
  } catch (error) {
    console.error("Error in loginUserController:", error);
    return res.status(500).json({ message: "Failed to login." });
  }
}

/**
 * @name refreshTokenController
 * @description Rotate refresh token in Redis and issue a fresh access + refresh token pair
 * @access Public (requires refreshToken cookie)
 */
async function refreshTokenController(req, res) {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken) {
      return res.status(401).json({ message: "Refresh token not provided." });
    }

    let decoded;
    try {
      decoded = jwt.verify(refreshToken, getRefreshSecret());
    } catch {
      clearAuthCookies(res);
      return res
        .status(401)
        .json({ message: "Invalid or expired refresh token." });
    }

    if (decoded?.type !== "refresh" || !decoded?.id || !decoded?.jti) {
      clearAuthCookies(res);
      return res.status(401).json({ message: "Invalid refresh token." });
    }

    if (redisClient.isOpen) {
      const consumed = await redisClient.del(
        getRefreshRedisKey(decoded.id, decoded.jti),
      );
      if (!consumed) {
        // Reuse detected or session already revoked — invalidate all active refresh sessions
        await revokeAllUserRefreshTokens(decoded.id);
        clearAuthCookies(res);
        return res
          .status(401)
          .json({ message: "Session expired. Please sign in again." });
      }
    }

    const user = await userModel.findById(decoded.id);
    if (!user) {
      clearAuthCookies(res);
      return res
        .status(401)
        .json({ message: "Session expired. Please sign in again." });
    }

    const userPayload = await issueAuthSession(res, user);
    return res.status(200).json({
      message: "Token refreshed successfully.",
      user: userPayload,
    });
  } catch (error) {
    console.error("Error in refreshTokenController:", error);
    return res.status(500).json({ message: "Failed to refresh session." });
  }
}

/**
 * @name logoutUserController
 * @description Logout the authenticated user by clearing auth cookies and revoking access + refresh tokens in Redis
 * @access Public
 */
async function logoutUserController(req, res) {
  try {
    const accessToken = req.cookies?.accessToken || req.cookies?.token;
    const refreshToken = req.cookies?.refreshToken;
    const nowSec = Math.floor(Date.now() / 1000);

    if (redisClient.isOpen) {
      if (accessToken) {
        const decoded = jwt.decode(accessToken);
        if (decoded?.exp) {
          const ttl = decoded.exp - nowSec;
          if (ttl > 0) {
            const blKey = decoded.jti
              ? `bl:access:${decoded.jti}`
              : accessToken;
            await redisClient.set(blKey, "blacklisted", { EX: ttl });
          }
        }
      }

      if (refreshToken) {
        const decodedRefresh = jwt.decode(refreshToken);
        if (decodedRefresh?.id && decodedRefresh?.jti) {
          await redisClient.del(
            getRefreshRedisKey(decodedRefresh.id, decodedRefresh.jti),
          );
        }
      }
    }

    clearAuthCookies(res);

    return res.status(200).json({
      message: "Logged out successfully",
    });
  } catch (error) {
    console.error("Error in logoutUserController:", error);
    return res.status(500).json({ message: "Failed to logout." });
  }
}

/**
 * @name getMecontroller
 * @description get the current logged in user details
 * @access Private
 */
async function getMecontroller(req, res) {
  try {
    const user = await userModel.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    return res.status(200).json({
      message: "User details fetched successfully",
      user: {
        id: user._id,
        username: user.isDemo ? DEMO_USER_NAME : user.username,
        email: user.email,
        isDemo: Boolean(user.isDemo),
      },
    });
  } catch (error) {
    console.error("Error in getMecontroller:", error);
    return res.status(500).json({ message: "Failed to fetch user details." });
  }
}

/**
 * @name demoLoginController
 * @description Create an isolated ephemeral Demo Visitor account (auto-expires after 24h) with its own pre-seeded sample report
 * @access Public
 */
async function demoLoginController(req, res) {
  try {
    const sessionKey = crypto.randomBytes(8).toString("hex");
    const randomPassword = crypto.randomBytes(24).toString("hex");
    const passwordHash = await bcrypt.hash(randomPassword, 10);
    const demoExpiresAt = new Date(Date.now() + DEMO_SESSION_TTL_MS);

    const demoUser = await userModel.create({
      username: `demo_${sessionKey}`,
      email: `demo+${sessionKey}@interviewmaster.local`,
      password: passwordHash,
      isVerified: true,
      isDemo: true,
      demoExpiresAt,
    });

    await ensureDemoSampleReport(demoUser._id, demoExpiresAt);

    const userPayload = await issueAuthSession(res, demoUser);

    return res.status(200).json({
      message: "Signed in to Demo Mode.",
      user: userPayload,
    });
  } catch (error) {
    console.error("Error in demoLoginController:", error);
    return res.status(500).json({ message: "Failed to start Demo Mode." });
  }
}

module.exports = {
  registerUserController,
  verifyOtpController,
  resendOtpController,
  loginUserController,
  demoLoginController,
  refreshTokenController,
  logoutUserController,
  getMecontroller,
};
