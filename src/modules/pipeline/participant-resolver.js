const { tokenSortKey } = require('../../common/normalize/name');
const { FUZZY_MIN_GAP, FUZZY_MIN_SCORE } = require('./pipeline.config');
const { similarityScore } = require('./similarity');

/**
 * @typedef {object} ManualCandidate
 * @property {string} normalizedName
 * @property {string} rawName
 * @property {string | null} suggestedContenderId
 * @property {number | null} suggestedScore Best fuzzy score rounded to 2 decimals.
 */

/** Resolves participant names to Provider 2 contenders, never guessing. */
class ParticipantResolver {
  /**
   * Resolves every distinct name: manual mapping first, then a confident fuzzy match, otherwise
   * a manual-matching candidate that carries the best suggestion.
   * @param {string[]} rawNames Participant names as the provider wrote them.
   * @param {{ contenderId: string, normalizedName: string }[]} contenders Provider 2 contenders.
   * @param {Map<string, string>} resolvedMappings Manual mappings by normalized name.
   * @returns {{ resolvedByKey: Map<string, string>, candidates: Map<string, ManualCandidate> }}
   */
  resolve(rawNames, contenders, resolvedMappings) {
    const resolvedByKey = new Map();
    const candidates = new Map();
    const seen = new Set();

    for (const rawName of rawNames) {
      const key = tokenSortKey(rawName);
      if (seen.has(key)) continue;
      seen.add(key);

      const mapped = resolvedMappings.get(key);
      if (mapped !== undefined) {
        resolvedByKey.set(key, mapped);
        continue;
      }
      const { best, second } = this.score(key, contenders);
      const confident =
        best !== null && best.score > FUZZY_MIN_SCORE && best.score - second >= FUZZY_MIN_GAP;
      if (confident) {
        resolvedByKey.set(key, best.contenderId);
      } else {
        candidates.set(key, {
          normalizedName: key,
          rawName,
          suggestedContenderId: best?.contenderId ?? null,
          suggestedScore: best === null ? null : Math.round(best.score * 100) / 100,
        });
      }
    }
    return { resolvedByKey, candidates };
  }

  score(key, contenders) {
    let best = null;
    let second = 0;
    for (const contender of contenders) {
      const score = similarityScore(key, contender.normalizedName);
      if (best === null || score > best.score) {
        if (best !== null) second = best.score;
        best = { contenderId: contender.contenderId, score };
      } else if (score > second) {
        second = score;
      }
    }
    return { best, second };
  }
}

module.exports = { ParticipantResolver };
