const userModel = require("../models/user.model");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const { redisClient } = require("../config/redis");

function getCookieOptions() {
  const isCrossSiteProd =
    process.env.NODE_ENV === "production" || process.env.RENDER === "true";
  return {
    httpOnly: true,
    secure: isCrossSiteProd,
    sameSite: isCrossSiteProd ? "none" : "lax",
    maxAge: 24 * 60 * 60 * 1000, // 1 day
  };
}

/**
 *
 * @name registerUserController
 * @description register a new user, expects username,email, and password in the request body
 * @access Public
 */
async function registerUserController(req, res) {
  try {
    const username = req.body.username?.trim();
    const email = req.body.email?.trim();
    const password = req.body.password;

    if (!username || !password || !email) {
      return res
        .status(400)
        .json({ message: "Please provide username, email, and password." });
    }

    const isUserAlreadyExists = await userModel.findOne({
      $or: [{ username }, { email }],
    });

    if (isUserAlreadyExists) {
      if (isUserAlreadyExists.username === username) {
        return res.status(400).json({ message: "Username already exists." });
      }
      return res.status(400).json({ message: "Email already exists." });
    }

    const hash = await bcrypt.hash(password, 10);

    const user = await userModel.create({
      username,
      email,
      password: hash,
    });

    const token = jwt.sign(
      {
        id: user._id,
        username: user.username,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" },
    );

    res.cookie("token", token, getCookieOptions());

    return res.status(201).json({
      message: "User registered successfully",
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Error in registerUserController:", error);
    return res.status(500).json({ message: "Failed to register user." });
  }
}

/**
 * @name loginUserController
 * @description login a user, expect email and password in request body
 * @access Public
 */
async function loginUserController(req, res) {
  try {
    const email = req.body.email?.trim();
    const password = req.body.password;

    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Please provide email and password." });
    }

    const user = await userModel.findOne({ email });

    if (!user) {
      return res.status(400).json({
        message: "User not found",
      });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(400).json({ message: "Invalid password" });
    }

    const token = jwt.sign(
      {
        id: user._id,
        username: user.username,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" },
    );

    res.cookie("token", token, getCookieOptions());

    return res.status(200).json({
      message: "User logged in successfully",
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Error in loginUserController:", error);
    return res.status(500).json({ message: "Failed to login." });
  }
}

/**
 * @name logoutUserController
 * @description Logout the authenticated user by clearing the cookie and blacklisting the JWT
 * @access Public
 */
async function logoutUserController(req, res) {
  try {
    const token = req.cookies.token;

    if (token) {
      const decoded = jwt.decode(token);
      if (decoded?.exp) {
        const ttl = decoded.exp - Math.floor(Date.now() / 1000);
        if (ttl > 0) {
          await redisClient.set(token, "blacklisted", {
            EX: ttl,
          });
        }
      }
    }

    const { maxAge, ...clearCookieOptions } = getCookieOptions();
    res.clearCookie("token", clearCookieOptions);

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
      user: { id: user._id, username: user.username, email: user.email },
    });
  } catch (error) {
    console.error("Error in getMecontroller:", error);
    return res.status(500).json({ message: "Failed to fetch user details." });
  }
}

module.exports = {
  registerUserController,
  loginUserController,
  logoutUserController,
  getMecontroller,
};
