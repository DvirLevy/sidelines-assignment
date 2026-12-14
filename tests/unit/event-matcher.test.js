const { EventMatcher } = require('../../src/modules/pipeline/event-matcher');

const at = (time) => new Date(`2026-10-10T${time}Z`);
const p2 = (eventId, time, home, away) => ({
  eventId,
  startTime: at(time),
  homeContenderId: home,
  awayContenderId: away,
});
const event = (time, a, b) => ({ externalId: 'e', startTime: at(time), contenderIds: [a, b] });

describe('EventMatcher', () => {
  const logger = { warn: jest.fn() };
  const matcher = new EventMatcher(logger);

  it('matches at exactly 5 minutes (inclusive)', () => {
    const [result] = matcher.match([event('18:00:00', 'a', 'b')], [p2('x', '18:05:00', 'a', 'b')]);
    expect(result).toEqual({ status: 'matched', p2EventId: 'x' });
  });

  it('does not match at 5 minutes 1 second', () => {
    const [result] = matcher.match([event('18:00:00', 'a', 'b')], [p2('x', '18:05:01', 'a', 'b')]);
    expect(result.status).toBe('unmatched');
  });

  it('matches regardless of home/away order', () => {
    const [result] = matcher.match([event('18:00:00', 'b', 'a')], [p2('x', '18:00:00', 'a', 'b')]);
    expect(result.status).toBe('matched');
  });

  it('does not match a different contender pair', () => {
    const [result] = matcher.match([event('18:00:00', 'a', 'c')], [p2('x', '18:00:00', 'a', 'b')]);
    expect(result.status).toBe('unmatched');
  });

  it('picks the closest event in time', () => {
    const [result] = matcher.match(
      [event('18:00:00', 'a', 'b')],
      [p2('far', '18:04:00', 'a', 'b'), p2('near', '17:59:00', 'a', 'b')],
    );
    expect(result.p2EventId).toBe('near');
  });

  it('leaves an exact tie unmatched and warns', () => {
    const [result] = matcher.match(
      [event('18:00:00', 'a', 'b')],
      [p2('x', '17:58:00', 'a', 'b'), p2('y', '18:02:00', 'a', 'b')],
    );
    expect(result).toEqual({ status: 'unmatched', p2EventId: null });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('marks events with an unresolved participant as manual_review', () => {
    const [result] = matcher.match([event('18:00:00', 'a', null)], [p2('x', '18:00:00', 'a', 'b')]);
    expect(result).toEqual({ status: 'manual_review', p2EventId: null });
  });
});
