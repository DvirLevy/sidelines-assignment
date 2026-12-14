/**
 * @typedef {object} ProviderEventRecord
 * @property {string} provider
 * @property {string} externalId
 * @property {[string, string]} names
 * @property {[string | null, string | null]} contenderIds
 * @property {Date} startTime
 * @property {'matched' | 'unmatched' | 'manual_review'} status
 * @property {string | null} p2EventId
 */

/** Persistence of provider events with their match result. */
class ProviderEventsRepository {
  /**
   * Inserts or updates events by (provider, external_id) in one multi-row statement, so re-runs
   * and parallel runs never duplicate rows and the match result is recomputed.
   * @param {ProviderEventRecord[]} records One chunk of rows.
   * @param {Date} now Update time.
   * @param {import('../../common/db/transaction').Queryable} conn Connection of the surrounding transaction.
   */
  async upsertMany(records, now, conn) {
    if (records.length === 0) return;
    await conn.query(
      `INSERT INTO provider_events
         (provider, external_id, participant1_name, participant2_name, participant1_contender_id,
          participant2_contender_id, start_time_utc, match_status, p2_event_id, updated_at)
       VALUES ? AS new
       ON DUPLICATE KEY UPDATE participant1_name = new.participant1_name,
         participant2_name = new.participant2_name,
         participant1_contender_id = new.participant1_contender_id,
         participant2_contender_id = new.participant2_contender_id,
         start_time_utc = new.start_time_utc, match_status = new.match_status,
         p2_event_id = new.p2_event_id, updated_at = new.updated_at`,
      [
        records.map((r) => [
          r.provider,
          r.externalId,
          r.names[0],
          r.names[1],
          r.contenderIds[0],
          r.contenderIds[1],
          r.startTime,
          r.status,
          r.p2EventId,
          now,
        ]),
      ],
    );
  }
}

module.exports = { ProviderEventsRepository };
