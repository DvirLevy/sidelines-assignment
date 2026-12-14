/**
 * @typedef {object} ManualMatchRow
 * @property {string} id
 * @property {string} rawName
 * @property {string} normalizedName
 * @property {string} firstSeenProvider
 * @property {string | null} suggestedContenderId
 * @property {number | null} suggestedScore
 * @property {'pending' | 'resolved'} status
 * @property {string | null} p2ContenderId
 * @property {Date} createdAt
 * @property {Date | null} resolvedAt
 */

/**
 * @typedef {object} NewManualName
 * @property {string} normalizedName
 * @property {string} rawName
 * @property {string} firstSeenProvider
 * @property {string | null} suggestedContenderId
 * @property {number | null} suggestedScore
 */

const SELECT_COLUMNS = `id, normalized_name, raw_name, first_seen_provider, suggested_contender_id,
  suggested_score, status, p2_contender_id, created_at, resolved_at`;

function toManualMatch(row) {
  return {
    id: String(row.id),
    rawName: row.raw_name,
    normalizedName: row.normalized_name,
    firstSeenProvider: row.first_seen_provider,
    suggestedContenderId: row.suggested_contender_id,
    suggestedScore: row.suggested_score === null ? null : Number(row.suggested_score),
    status: row.status,
    p2ContenderId: row.p2_contender_id,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

/** Persistence of names that need a person to map them to a Provider 2 contender. */
class ManualMatchesRepository {
  /**
   * @param {import('mysql2/promise').Pool} pool The process pool.
   */
  constructor(pool) {
    this.pool = pool;
  }

  /**
   * Loads every resolved mapping as normalized name to contender id.
   * @returns {Promise<Map<string, string>>}
   */
  async findResolvedMappings() {
    const [rows] = await this.pool.execute(
      "SELECT normalized_name, p2_contender_id FROM manual_matching WHERE status = 'resolved'",
    );
    return new Map(rows.map((row) => [row.normalized_name, row.p2_contender_id]));
  }

  /**
   * Inserts names that have no row yet; existing names are left untouched.
   * @param {NewManualName[]} names One chunk of rows.
   * @param {Date} now Creation time.
   * @param {import('../../common/db/transaction').Queryable} [conn] Connection of the surrounding transaction.
   * @returns {Promise<number>} Number of rows actually inserted.
   */
  async insertNewNames(names, now, conn = this.pool) {
    if (names.length === 0) return 0;
    const [result] = await conn.query(
      `INSERT INTO manual_matching
         (normalized_name, raw_name, first_seen_provider, suggested_contender_id, suggested_score, status, created_at)
       VALUES ? ON DUPLICATE KEY UPDATE id = id`,
      [
        names.map((n) => [
          n.normalizedName,
          n.rawName,
          n.firstSeenProvider,
          n.suggestedContenderId,
          n.suggestedScore,
          'pending',
          now,
        ]),
      ],
    );
    return result.affectedRows;
  }

  /**
   * Lists rows ordered by id, optionally filtered by status.
   * @param {'pending' | 'resolved'} [status] Status filter.
   * @returns {Promise<ManualMatchRow[]>}
   */
  async list(status) {
    const [rows] =
      status === undefined
        ? await this.pool.execute(`SELECT ${SELECT_COLUMNS} FROM manual_matching ORDER BY id`)
        : await this.pool.execute(
            `SELECT ${SELECT_COLUMNS} FROM manual_matching WHERE status = ? ORDER BY id`,
            [status],
          );
    return rows.map(toManualMatch);
  }

  /**
   * Finds one row by id.
   * @param {string} id Row id.
   * @returns {Promise<ManualMatchRow | null>}
   */
  async findById(id) {
    const [rows] = await this.pool.execute(
      `SELECT ${SELECT_COLUMNS} FROM manual_matching WHERE id = ?`,
      [id],
    );
    return rows.length === 0 ? null : toManualMatch(rows[0]);
  }

  /**
   * Resolves a pending row; a single conditional update decides the race between two callers.
   * @param {string} id Row id.
   * @param {string} contenderId Contender the name maps to.
   * @param {Date} now Resolution time.
   * @returns {Promise<boolean>} True when this call resolved the row, false when no pending row matched.
   */
  async resolvePending(id, contenderId, now) {
    const [result] = await this.pool.execute(
      `UPDATE manual_matching SET status = 'resolved', p2_contender_id = ?, resolved_at = ?
       WHERE id = ? AND status = 'pending'`,
      [contenderId, now, id],
    );
    return result.affectedRows === 1;
  }
}

module.exports = { ManualMatchesRepository };
