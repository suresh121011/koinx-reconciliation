require('dotenv').config();

const { createApp } = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const logger = require('./utils/logger');

async function start() {
  await connectDB();
  const port = Number(process.env.PORT || 8000);
  const app = createApp();
  const server = app.listen(port, () => {
    logger.info({ event: 'server.listening', port }, `Server listening on http://localhost:${port}`);
  });

  const shutdown = async (signal) => {
    logger.info({ event: 'server.shutdown', signal }, 'Shutting down');
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error({ event: 'server.start_failed', message: err.message, stack: err.stack }, 'Startup failed');
  process.exit(1);
});
