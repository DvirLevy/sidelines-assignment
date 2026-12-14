const { ZodError } = require('zod');
const { mapMysqlError } = require('../db/mysql-errors');
const { logger } = require('../logger/logger');
const { getRequestId } = require('../logger/request-context');
const { AppError, NotFoundError, ValidationError } = require('./app-error');

function isHttpLikeError(error) {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof error.status === 'number' &&
    error.expose === true
  );
}

function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new ValidationError(
      'Request validation failed',
      error.issues.map((issue) => ({ path: issue.path.map(String), message: issue.message })),
    );
  }
  const mysqlError = mapMysqlError(error);
  if (mysqlError) return mysqlError;
  if (isHttpLikeError(error) && error.status >= 400 && error.status < 500) {
    return new AppError(error.status, (error.type ?? 'BAD_REQUEST').toUpperCase(), error.message);
  }
  return null;
}

/**
 * Fallback for unmatched routes; forwards a 404 to the error handler.
 * @type {import('express').RequestHandler}
 */
function notFoundHandler(req) {
  throw new NotFoundError(`Route ${req.method} ${req.path}`);
}

/**
 * Central error handler: maps known errors to a consistent JSON shape and hides internals of
 * unknown ones.
 * @type {import('express').ErrorRequestHandler}
 */
function errorHandler(error, _req, res, _next) {
  const appError = toAppError(error);
  const statusCode = appError?.statusCode ?? 500;

  if (statusCode >= 500) {
    logger.error(appError ? 'Request failed' : 'Unhandled error', {
      statusCode,
      code: appError?.code ?? error?.code,
      stack: error instanceof Error ? error.stack : String(error),
    });
  } else {
    logger.warn('Request failed', { statusCode, code: appError?.code, reason: appError?.message });
  }

  res.status(statusCode).json({
    error: {
      code: appError?.code ?? 'INTERNAL_ERROR',
      message: appError?.message ?? 'Internal server error',
      ...(appError?.details === undefined ? {} : { details: appError.details }),
      requestId: getRequestId(),
    },
  });
}

module.exports = { notFoundHandler, errorHandler };
