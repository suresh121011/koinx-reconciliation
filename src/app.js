const express = require('express');
const pinoHttp = require('pino-http');
const logger = require('./utils/logger');
const errorMiddleware = require('./middlewares/error.middleware');
const reconciliationRoutes = require('./routes/reconciliation.routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/health' } }));

  app.use('/', reconciliationRoutes);

  app.use((_req, res) => res.status(404).json({ success: false, error: { message: 'Not found' } }));
  app.use(errorMiddleware);

  return app;
}

module.exports = { createApp };
