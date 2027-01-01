const multer = require("multer");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 3 * 1024 * 1024, // 3MB
  },
  fileFilter: (req, file, cb) => {
    if (
      file.mimetype === "application/pdf" ||
      file.originalname?.toLowerCase().endsWith(".pdf")
    ) {
      return cb(null, true);
    }
    const err = new Error("Only PDF resume files are supported.");
    err.status = 400;
    return cb(err);
  },
});

module.exports = upload;
