const { logger } = require('../logger/logger');

/**
 * Logs one line per completed request: method, path (no query string), status, duration.
 * Never logs headers or bodies.
 * @type {import('express').RequestHandler}
 */
function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    logger.http('request', {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs),
    });
  });
  next();
}

module.exports = { requestLogger };
