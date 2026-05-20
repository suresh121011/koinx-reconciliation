const mongoose = require('mongoose');
const logger = require('../utils/logger');

async function connectDB(uri) {
  const target = uri || process.env.MONGODB_URI;
  if (!target) {
    throw new Error('MONGODB_URI is not set. Copy .env.example to .env and edit it.');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(target, { autoIndex: true });
  logger.info({ event: 'mongo.connected', uri: redactUri(target) }, 'Connected to MongoDB');
  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info({ event: 'mongo.disconnected' }, 'Disconnected from MongoDB');
  }
}

function redactUri(uri) {
  return uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@');
}

module.exports = { connectDB, disconnectDB };
