const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    unique: [true, "username already taken"],
    required: true,
  },
  email: {
    type: String,
    unique: [true, "email already exist"],
    required: true,
  },
  password: {
    type: String,
    required: true,
  },
  isVerified: {
    type: Boolean,
    default: true,
  },
  isDemo: {
    type: Boolean,
    default: false,
  },
  demoExpiresAt: {
    type: Date,
    default: undefined,
  },
});

userSchema.index({ demoExpiresAt: 1 }, { expireAfterSeconds: 0, sparse: true });

const userModel = mongoose.model("users", userSchema);

module.exports = userModel;
