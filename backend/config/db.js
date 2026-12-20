const mongoose = require("mongoose");

let isConnected = false;

/**
 * Establishes a pooled MongoDB connection tuned for burst drop traffic.
 */
async function connectDB(uri = process.env.DB_URL) {
  if (!uri) {
    throw new Error("Database connection string (DB_URL) is missing");
  }
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  await mongoose.connect(uri, {
    maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE || 50),
    minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE || 5),
    serverSelectionTimeoutMS: Number(process.env.MONGO_SERVER_TIMEOUT_MS || 5000),
    socketTimeoutMS: 45000,
    heartbeatFrequencyMS: 10000,
  });

  isConnected = true;
  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  isConnected = false;
}

/**
 * Checks whether the connected MongoDB deployment supports multi-document transactions.
 */
async function supportsTransactions() {
  try {
    const admin = mongoose.connection.db.admin();
    const info = await admin.command({ hello: 1 });
    return Boolean(info.setName || info.msg === "isdbgrid");
  } catch {
    return false;
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  supportsTransactions,
};
