const { randomUUID } = require('node:crypto');
const { runWithRequestId } = require('../logger/request-context');

const SAFE_ID = /^[\w-]{1,64}$/;

/**
 * Reads or generates `x-request-id`, echoes it in the response and binds it to the async context.
 * @type {import('express').RequestHandler}
 */
function requestId(req, res, next) {
  const incoming = req.header('x-request-id');
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('x-request-id', id);
  runWithRequestId(id, next);
}

module.exports = { requestId };
