/** Persistence of pipeline run records. */
class PipelineRunsRepository {
  /**
   * @param {import('mysql2/promise').Pool} pool The process pool.
   */
  constructor(pool) {
    this.pool = pool;
  }

  /**
   * Records a run that just started.
   * @param {string} provider Provider name.
   * @param {string} file File path as requested.
   * @param {Date} startedAt Start time.
   * @returns {Promise<string>} The run id.
   */
  async create(provider, file, startedAt) {
    const [result] = await this.pool.execute(
      "INSERT INTO pipeline_runs (provider, file, status, started_at) VALUES (?, ?, 'running', ?)",
      [provider, file, startedAt],
    );
    return String(result.insertId);
  }

  /**
   * Marks a run as succeeded with its counts.
   * @param {string} id Run id.
   * @param {{ total: number, matched: number, unmatched: number, manualReview: number, invalid: number, newManualNames: number }} summary Final counts.
   * @param {Date} finishedAt Finish time.
   */
  async markSucceeded(id, summary, finishedAt) {
    await this.pool.execute(
      `UPDATE pipeline_runs SET status = 'succeeded', total = ?, matched = ?, unmatched = ?,
         manual_review = ?, invalid = ?, new_manual_names = ?, finished_at = ? WHERE id = ?`,
      [
        summary.total,
        summary.matched,
        summary.unmatched,
        summary.manualReview,
        summary.invalid,
        summary.newManualNames,
        finishedAt,
        id,
      ],
    );
  }

  /**
   * Marks a run as failed.
   * @param {string} id Run id.
   * @param {string} message Error message, truncated to 500 characters.
   * @param {Date} finishedAt Finish time.
   */
  async markFailed(id, message, finishedAt) {
    await this.pool.execute(
      "UPDATE pipeline_runs SET status = 'failed', error_message = ?, finished_at = ? WHERE id = ?",
      [message.slice(0, 500), finishedAt, id],
    );
  }
}

module.exports = { PipelineRunsRepository };
