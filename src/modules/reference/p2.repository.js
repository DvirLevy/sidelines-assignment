/**
 * @typedef {object} Contender
 * @property {string} contenderId
 * @property {string} firstName
 * @property {string} lastName
 * @property {string} normalizedName
 */

/**
 * @typedef {object} P2Event
 * @property {string} eventId
 * @property {Date} startTime
 * @property {string} homeContenderId
 * @property {string} awayContenderId
 */

/**
 * @typedef {import('mysql2/promise').RowDataPacket & { contender_id: string, normalized_name: string }} ContenderRow
 * @typedef {import('mysql2/promise').RowDataPacket & { event_id: string, start_time_utc: Date, home_contender_id: string, away_contender_id: string }} P2EventRow
 */

/** Persistence of Provider 2 reference data (the source of truth). */
class P2Repository {
  /**
   * @param {import('mysql2/promise').Pool} pool The process pool.
   */
  constructor(pool) {
    this.pool = pool;
  }

  /**
   * Inserts or updates contenders by primary key in one multi-row statement.
   * @param {Contender[]} contenders One chunk of rows.
   * @param {import('../../common/db/transaction').Queryable} [conn] Connection of the surrounding transaction.
   */
  async upsertContenders(contenders, conn = this.pool) {
    if (contenders.length === 0) return;
    await conn.query(
      `INSERT INTO p2_contenders (contender_id, first_name, last_name, normalized_name)
       VALUES ? AS new
       ON DUPLICATE KEY UPDATE first_name = new.first_name, last_name = new.last_name,
         normalized_name = new.normalized_name`,
      [contenders.map((c) => [c.contenderId, c.firstName, c.lastName, c.normalizedName])],
    );
  }

  /**
   * Inserts or updates events by primary key in one multi-row statement.
   * @param {P2Event[]} events One chunk of rows.
   * @param {import('../../common/db/transaction').Queryable} [conn] Connection of the surrounding transaction.
   */
  async upsertEvents(events, conn = this.pool) {
    if (events.length === 0) return;
    await conn.query(
      `INSERT INTO p2_events (event_id, start_time_utc, home_contender_id, away_contender_id)
       VALUES ? AS new
       ON DUPLICATE KEY UPDATE start_time_utc = new.start_time_utc,
         home_contender_id = new.home_contender_id, away_contender_id = new.away_contender_id`,
      [events.map((e) => [e.eventId, e.startTime, e.homeContenderId, e.awayContenderId])],
    );
  }

  /**
   * Loads every contender with its normalized name.
   * @returns {Promise<Pick<Contender, 'contenderId' | 'normalizedName'>[]>}
   */
  async findAllContenders() {
    const [rows] = await this.pool.execute(
      'SELECT contender_id, normalized_name FROM p2_contenders ORDER BY contender_id',
    );
    return /** @type {ContenderRow[]} */ (rows).map((row) => ({
      contenderId: row.contender_id,
      normalizedName: row.normalized_name,
    }));
  }

  /**
   * Loads the events whose start time lies in the inclusive range.
   * @param {Date} from Range start.
   * @param {Date} to Range end.
   * @returns {Promise<P2Event[]>}
   */
  async findEventsBetween(from, to) {
    const [rows] = await this.pool.execute(
      `SELECT event_id, start_time_utc, home_contender_id, away_contender_id
       FROM p2_events WHERE start_time_utc BETWEEN ? AND ?`,
      [from, to],
    );
    return /** @type {P2EventRow[]} */ (rows).map((row) => ({
      eventId: row.event_id,
      startTime: row.start_time_utc,
      homeContenderId: row.home_contender_id,
      awayContenderId: row.away_contender_id,
    }));
  }
}

module.exports = { P2Repository };
