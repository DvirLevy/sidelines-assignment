/** Base class for every error that maps to an HTTP response. */
class AppError extends Error {
  /**
   * @param {number} statusCode HTTP status.
   * @param {string} code Stable machine-readable code.
   * @param {string} message Human-readable message.
   * @param {unknown} [details] Optional structured details, such as per-field validation issues.
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/** The requested resource does not exist (404). */
class NotFoundError extends AppError {
  /**
   * @param {string} resource Description of what was not found.
   */
  constructor(resource) {
    super(404, 'NOT_FOUND', `${resource} not found`);
  }
}

/** The request is syntactically or semantically invalid (400). */
class ValidationError extends AppError {
  /**
   * @param {string} message Human-readable message.
   * @param {unknown} [details] Per-field issues.
   */
  constructor(message, details) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

/** The request conflicts with the current state of a resource (409). */
class ConflictError extends AppError {
  /**
   * @param {string} message Human-readable message.
   * @param {string} [code] Machine-readable code.
   */
  constructor(message, code = 'CONFLICT') {
    super(409, code, message);
  }
}

/** A dependency is temporarily unavailable (503). */
class ServiceUnavailableError extends AppError {
  /**
   * @param {string} message Human-readable message.
   */
  constructor(message) {
    super(503, 'SERVICE_UNAVAILABLE', message);
  }
}

module.exports = {
  AppError,
  NotFoundError,
  ValidationError,
  ConflictError,
  ServiceUnavailableError,
};
