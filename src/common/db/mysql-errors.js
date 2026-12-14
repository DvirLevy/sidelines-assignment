const { ConflictError, ServiceUnavailableError } = require('../errors/app-error');

const MYSQL_ERRNO = {
  DUP_ENTRY: 1062,
  ROW_IS_REFERENCED: 1451,
  NO_REFERENCED_ROW: 1452,
  LOCK_WAIT_TIMEOUT: 1205,
  LOCK_DEADLOCK: 1213,
  CHECK_VIOLATED: 3819,
};

/**
 * Tells whether a value is a mysql2 server error, optionally with a given errno.
 * @param {unknown} error The caught value.
 * @param {number} [errno] Expected MySQL error number.
 * @returns {boolean}
 */
function isMysqlError(error, errno) {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof error.sqlState === 'string' &&
    typeof error.errno === 'number' &&
    (errno === undefined || error.errno === errno)
  );
}

/**
 * Maps a MySQL error to an HTTP error without leaking SQL text or server messages.
 * @param {unknown} error The caught value.
 * @returns {AppError | null} The mapped error, or null when it is not a mapped MySQL error.
 */
function mapMysqlError(error) {
  if (!isMysqlError(error)) return null;
  switch (error.errno) {
    case MYSQL_ERRNO.DUP_ENTRY:
      return new ConflictError('Resource already exists');
    case MYSQL_ERRNO.NO_REFERENCED_ROW:
    case MYSQL_ERRNO.ROW_IS_REFERENCED:
      return new ConflictError('Operation violates a reference to another resource');
    case MYSQL_ERRNO.CHECK_VIOLATED:
      return new ConflictError('Operation violates a data constraint');
    case MYSQL_ERRNO.LOCK_DEADLOCK:
    case MYSQL_ERRNO.LOCK_WAIT_TIMEOUT:
      return new ServiceUnavailableError('Database is busy, retry the request');
    default:
      return null;
  }
}

module.exports = { MYSQL_ERRNO, isMysqlError, mapMysqlError };
