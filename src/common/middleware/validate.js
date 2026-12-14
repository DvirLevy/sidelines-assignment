/**
 * Validates request parts with Zod schemas and exposes the parsed values as `req.validated`.
 * A ZodError is handled by the central error handler as a 400.
 * @param {{ body?: import('zod').ZodType, params?: import('zod').ZodType, query?: import('zod').ZodType }} schemas Schemas per request part.
 * @returns {import('express').RequestHandler}
 */
function validate(schemas) {
  return (req, _res, next) => {
    req.validated = {
      body: schemas.body ? schemas.body.parse(req.body) : req.body,
      params: schemas.params ? schemas.params.parse(req.params) : req.params,
      query: schemas.query ? schemas.query.parse(req.query) : req.query,
    };
    next();
  };
}

module.exports = { validate };
