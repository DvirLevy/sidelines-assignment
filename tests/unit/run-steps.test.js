const { runSteps } = require('../../src/common/pipeline/run-steps');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('runSteps', () => {
  it('runs independent steps concurrently and dependent steps after their deps', async () => {
    const events = [];
    const step = (name, deps, ms, value) => ({
      deps,
      run: async (results) => {
        events.push(`start:${name}`);
        await sleep(ms);
        events.push(`end:${name}`);
        return { value, results };
      },
    });

    const results = await runSteps({
      a: step('a', [], 30, 1),
      b: step('b', [], 20, 2),
      c: step('c', ['a', 'b'], 1, 3),
    });

    expect(events.slice(0, 2).sort()).toEqual(['start:a', 'start:b']);
    expect(events.indexOf('start:c')).toBeGreaterThan(events.indexOf('end:a'));
    expect(events.indexOf('start:c')).toBeGreaterThan(events.indexOf('end:b'));
    expect(results.c.results.a.value).toBe(1);
    expect(results.c.results.b.value).toBe(2);
  });

  it('rejects with the first failure and does not run dependents', async () => {
    const dependent = jest.fn();
    await expect(
      runSteps({
        bad: {
          deps: [],
          run: async () => {
            throw new Error('boom');
          },
        },
        next: { deps: ['bad'], run: dependent },
      }),
    ).rejects.toThrow('boom');
    expect(dependent).not.toHaveBeenCalled();
  });

  it('logs start and end of every step', async () => {
    const logger = { info: jest.fn() };
    await runSteps({ only: { deps: [], run: async () => 1 } }, { logger });
    expect(logger.info).toHaveBeenCalledWith('step started', { step: 'only' });
    expect(logger.info).toHaveBeenCalledWith(
      'step finished',
      expect.objectContaining({ step: 'only' }),
    );
  });

  it('rejects an unknown dependency and a cycle', async () => {
    await expect(runSteps({ a: { deps: ['missing'], run: async () => 1 } })).rejects.toThrow(
      /Unknown step/,
    );
    await expect(
      runSteps({
        a: { deps: ['b'], run: async () => 1 },
        b: { deps: ['a'], run: async () => 1 },
      }),
    ).rejects.toThrow(/cycle/);
  });
});
