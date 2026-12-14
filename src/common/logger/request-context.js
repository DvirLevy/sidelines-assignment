const { AsyncLocalStorage } = require('node:async_hooks');

const storage = new AsyncLocalStorage();

/**
 * Runs a callback with the request id bound to the async context.
 * @param {string} requestId The id attached to every log line produced inside the callback.
 * @param {() => void} callback Work to run, usually `next`.
 */
function runWithRequestId(requestId, callback) {
  storage.run({ requestId }, callback);
}

/**
 * Returns the request id of the current async context, if any.
 * @returns {string | undefined}
 */
function getRequestId() {
  return storage.getStore()?.requestId;
}

module.exports = { runWithRequestId, getRequestId };
