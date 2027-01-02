const jwt = require("jsonwebtoken");
const { redisClient } = require("../config/redis");
require("dotenv").config();

function getAccessSecret() {
  return process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
}

async function isTokenBlacklisted(token, decoded) {
  if (!redisClient.isOpen) return false;
  try {
    const key = decoded?.jti ? `bl:access:${decoded.jti}` : token;
    return Boolean(await redisClient.exists(key));
  } catch (err) {
    console.warn("Redis blacklist check skipped:", err.message);
    return false;
  }
}

async function authUser(req, res, next) {
  const token = req.cookies?.accessToken || req.cookies?.token;
  if (!token) {
    return res.status(401).json({
      message: "Token not provided.",
    });
  }

  try {
    const decoded = jwt.verify(token, getAccessSecret());
    if (decoded?.type === "refresh") {
      return res.status(401).json({ message: "Invalid token." });
    }

    if (await isTokenBlacklisted(token, decoded)) {
      return res.status(401).json({
        message: "Token has been revoked.",
      });
    }

    req.user = decoded;
    return next();
  } catch {
    return res.status(401).json({ message: "Invalid token." });
  }
}

module.exports = { authUser, getAccessSecret };
