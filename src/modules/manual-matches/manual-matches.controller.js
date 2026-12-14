/** HTTP handlers for the manual-matching API. */
class ManualMatchesController {
  /**
   * @param {import('./manual-matches.service').ManualMatchesService} service
   */
  constructor(service) {
    this.service = service;
  }

  /**
   * @type {import('express').RequestHandler}
   */
  list = async (req, res) => {
    const items = await this.service.list(req.validated.query.status);
    res.json({ items: items.map(toResponse) });
  };

  /**
   * @type {import('express').RequestHandler}
   */
  resolve = async (req, res) => {
    const row = await this.service.resolve(
      req.validated.params.id,
      req.validated.body.p2ContenderId,
    );
    res.json(toResponse(row));
  };
}

function toResponse(row) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt === null ? null : row.resolvedAt.toISOString(),
  };
}

module.exports = { ManualMatchesController };
