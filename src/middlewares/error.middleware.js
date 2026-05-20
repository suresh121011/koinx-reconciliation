const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');

// eslint-disable-next-line no-unused-vars
function errorMiddleware(err, req, res, _next) {
  if (err instanceof ApiError) {
    logger.warn({ event: 'api.error', statusCode: err.statusCode, message: err.message }, err.message);
    return res.status(err.statusCode).json({
      success: false,
      error: { message: err.message, details: err.details },
    });
  }
  if (err && err.name === 'ZodError') {
    return res.status(400).json({
      success: false,
      error: { message: 'Invalid request parameters', details: err.errors },
    });
  }
  logger.error({ event: 'unhandled.error', err: { message: err.message, stack: err.stack } }, err.message);
  return res.status(err.statusCode || 500).json({
    success: false,
    error: { message: err.message || 'Internal server error' },
  });
}

module.exports = errorMiddleware;
