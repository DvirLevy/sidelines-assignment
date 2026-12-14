const { ConflictError, NotFoundError, ValidationError } = require('../../common/errors/app-error');
const { MYSQL_ERRNO, isMysqlError } = require('../../common/db/mysql-errors');

/** Lists and resolves names waiting for a manual mapping. */
class ManualMatchesService {
  /**
   * @param {import('./manual-matches.repository').ManualMatchesRepository} repository
   */
  constructor(repository) {
    this.repository = repository;
  }

  /**
   * Lists manual matches, optionally filtered by status.
   * @param {'pending' | 'resolved'} [status] Status filter.
   */
  list(status) {
    return this.repository.list(status);
  }

  /**
   * Maps a pending name to a contender. Only one of two parallel callers wins.
   * @param {string} id Row id.
   * @param {string} contenderId Contender the name maps to.
   * @returns {Promise<import('./manual-matches.repository').ManualMatchRow>} The resolved row.
   */
  async resolve(id, contenderId) {
    let resolved;
    try {
      resolved = await this.repository.resolvePending(id, contenderId, new Date());
    } catch (error) {
      if (isMysqlError(error, MYSQL_ERRNO.NO_REFERENCED_ROW)) {
        throw new ValidationError('Unknown p2ContenderId', [
          { path: ['p2ContenderId'], message: 'Contender does not exist' },
        ]);
      }
      throw error;
    }
    const row = await this.repository.findById(id);
    if (row === null) throw new NotFoundError('Manual match');
    if (!resolved) throw new ConflictError('Manual match is already resolved', 'ALREADY_RESOLVED');
    return row;
  }
}

module.exports = { ManualMatchesService };
