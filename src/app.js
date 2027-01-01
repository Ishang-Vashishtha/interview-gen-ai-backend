const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const multer = require("multer");
const app = express();
require("dotenv").config();

const allowedOrigins = (
  process.env.CLIENT_URL ||
  "https://interview-gen-ai-frontend.vercel.app,http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(express.json());
app.use(cookieParser());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  }),
);

/* require all the routes here */
const authRouter = require("./routes/auth.routes");
const interviewRouter = require("./routes/interview.routes");

/* using all routes here*/
app.get("/", (req, res) => {
  res.json({
    message: "Interview Gen AI Backend is running 🚀",
  });
});
app.use("/api/auth", authRouter);
app.use("/api/interview", interviewRouter);
app.use("/health", (req, res) => {
  res.status(200).json({
    success: true,
    status: "ok",
    timestamp: new Date().toISOString(),
    message: "Server is healthy and running smoothly.",
  });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res
        .status(400)
        .json({ message: "Resume file size must be 3MB or less." });
    }
    return res.status(400).json({ message: err.message });
  }

  const status = err.status || 500;
  return res.status(status).json({
    message: err.message || "Internal server error",
  });
});

module.exports = app;
