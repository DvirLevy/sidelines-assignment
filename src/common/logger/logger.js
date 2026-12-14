const winston = require('winston');
const { env } = require('../config/env');
const { getRequestId } = require('./request-context');

const withRequestId = winston.format((info) => {
  const requestId = getRequestId();
  if (requestId) info.requestId = requestId;
  return info;
});

const devFormat = winston.format.combine(
  withRequestId(),
  winston.format.errors({ stack: true }),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.colorize(),
  winston.format.printf(({ timestamp, level, message, requestId, stack, ...meta }) => {
    const id = requestId ? ` [${requestId}]` : '';
    const extra = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
    return `${timestamp} ${level}${id} ${message}${extra}${stack ? `\n${stack}` : ''}`;
  }),
);

const jsonFormat = winston.format.combine(
  withRequestId(),
  winston.format.errors({ stack: true }),
  winston.format.timestamp(),
  winston.format.json(),
);

/** The single application logger; carries the request id of the current async context. */
const logger = winston.createLogger({
  level: env.LOG_LEVEL === 'silent' ? 'info' : env.LOG_LEVEL,
  silent: env.LOG_LEVEL === 'silent',
  format: env.APP_ENV === 'dev' ? devFormat : jsonFormat,
  transports: [new winston.transports.Console()],
});

module.exports = { logger };
