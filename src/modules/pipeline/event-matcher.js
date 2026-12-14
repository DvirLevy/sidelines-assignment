const { MATCH_WINDOW_MINUTES } = require('./pipeline.config');

const WINDOW_MS = MATCH_WINDOW_MINUTES * 60 * 1000;

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * @typedef {object} MatchResult
 * @property {'matched' | 'unmatched' | 'manual_review'} status
 * @property {string | null} p2EventId
 */

/** Links provider events to Provider 2 events by contender pair and start time. */
class EventMatcher {
  /**
   * @param {{ warn: Function }} logger
   */
  constructor(logger) {
    this.logger = logger;
  }

  /**
   * Decides the status of every event. An event with an unresolved participant needs manual
   * review; otherwise the closest Provider 2 event of the same pair within the window wins, and an
   * exact tie leaves it unmatched.
   * @param {{ externalId: string, startTime: Date, contenderIds: [string | null, string | null] }[]} events Events with resolved participants.
   * @param {import('../reference/p2.repository').P2Event[]} p2Events Candidate Provider 2 events.
   * @returns {MatchResult[]} One result per input event, in the same order.
   */
  match(events, p2Events) {
    const byPair = new Map();
    for (const p2Event of p2Events) {
      const key = pairKey(p2Event.homeContenderId, p2Event.awayContenderId);
      const list = byPair.get(key) ?? [];
      list.push(p2Event);
      byPair.set(key, list);
    }

    return events.map((event) => {
      const [first, second] = event.contenderIds;
      if (first === null || second === null) return { status: 'manual_review', p2EventId: null };

      let closest = null;
      let closestDiff = Infinity;
      let tied = false;
      for (const candidate of byPair.get(pairKey(first, second)) ?? []) {
        const diff = Math.abs(candidate.startTime.getTime() - event.startTime.getTime());
        if (diff > WINDOW_MS) continue;
        if (diff < closestDiff) {
          closest = candidate;
          closestDiff = diff;
          tied = false;
        } else if (diff === closestDiff) {
          tied = true;
        }
      }
      if (closest === null) return { status: 'unmatched', p2EventId: null };
      if (tied) {
        this.logger.warn('Tie between Provider 2 events, leaving unmatched', {
          externalId: event.externalId,
        });
        return { status: 'unmatched', p2EventId: null };
      }
      return { status: 'matched', p2EventId: closest.eventId };
    });
  }
}

module.exports = { EventMatcher };
