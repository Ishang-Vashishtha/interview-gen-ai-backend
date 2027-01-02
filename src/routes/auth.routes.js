const { Router } = require("express");
const authController = require("../controllers/auth.controller");
const authMiddleware = require("../middlewares/auth.middleware");
const {
  authRateLimiter,
  standardApiRateLimiter,
} = require("../middlewares/rateLimit.middleware");

const authRouter = Router();

/**
 * @route POST /api/auth/register
 * @description Start user registration and email a 6-digit OTP
 * @access Public
 */
authRouter.post(
  "/register",
  authRateLimiter,
  authController.registerUserController,
);

/**
 * @route POST /api/auth/verify-otp
 * @description Verify registration OTP, create user account, and issue JWT cookie
 * @access Public
 */
authRouter.post(
  "/verify-otp",
  authRateLimiter,
  authController.verifyOtpController,
);

/**
 * @route POST /api/auth/resend-otp
 * @description Resend registration OTP with 60s cooldown
 * @access Public
 */
authRouter.post(
  "/resend-otp",
  authRateLimiter,
  authController.resendOtpController,
);

/**
 * @route POST /api/auth/login
 * @description Login user with email and password
 * @access Public
 */
authRouter.post("/login", authRateLimiter, authController.loginUserController);

/**
 * @route POST /api/auth/demo-login
 * @description Sign in to restricted Demo Visitor account
 * @access Public
 */
authRouter.post(
  "/demo-login",
  authRateLimiter,
  authController.demoLoginController,
);

/**
 * @route POST /api/auth/refresh
 * @description Rotate refresh token and issue new access + refresh token cookies
 * @access Public (uses refreshToken httpOnly cookie)
 */
authRouter.post(
  "/refresh",
  standardApiRateLimiter,
  authController.refreshTokenController,
);

/**
 * @route GET /api/auth/logout
 * @description Logout the authenticated user and revoke tokens
 * @access Public
 */
authRouter.get(
  "/logout",
  standardApiRateLimiter,
  authController.logoutUserController,
);

/**
 * @route GET /api/auth/get-me
 * @description Get the current logged in user details
 * @access Private
 */
authRouter.get(
  "/get-me",
  authMiddleware.authUser,
  standardApiRateLimiter,
  authController.getMecontroller,
);

module.exports = authRouter;
