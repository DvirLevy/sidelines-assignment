/**
 * @typedef {object} Step
 * @property {string[]} deps Names of the steps that must finish first.
 * @property {(results: Record<string, unknown>, ctx: object) => Promise<unknown>} run Receives the results of its deps.
 */

function assertAcyclic(graph) {
  const visiting = new Set();
  const done = new Set();
  const visit = (name) => {
    if (done.has(name)) return;
    if (visiting.has(name)) throw new Error(`Step graph has a cycle at "${name}"`);
    const step = graph[name];
    if (!step) throw new Error(`Unknown step "${name}"`);
    visiting.add(name);
    step.deps.forEach(visit);
    visiting.delete(name);
    done.add(name);
  };
  Object.keys(graph).forEach(visit);
}

/**
 * Runs a dependency graph of named async steps: a step starts as soon as its dependencies have
 * resolved, independent steps run concurrently, and the first failure rejects the run.
 * @param {Record<string, Step>} graph Steps by name.
 * @param {{ logger?: { info: Function } }} [ctx] Passed to every step; `logger` records start and end.
 * @returns {Promise<Record<string, unknown>>} The result of every step by name.
 */
async function runSteps(graph, ctx = {}) {
  assertAcyclic(graph);
  const promises = new Map();

  const start = (name) => {
    const existing = promises.get(name);
    if (existing) return existing;
    const step = graph[name];
    const promise = Promise.all(step.deps.map(start)).then(async (values) => {
      const depResults = Object.fromEntries(step.deps.map((dep, index) => [dep, values[index]]));
      const startedAt = Date.now();
      ctx.logger?.info('step started', { step: name });
      const value = await step.run(depResults, ctx);
      ctx.logger?.info('step finished', { step: name, durationMs: Date.now() - startedAt });
      return value;
    });
    promises.set(name, promise);
    return promise;
  };

  const names = Object.keys(graph);
  const values = await Promise.all(names.map(start));
  return Object.fromEntries(names.map((name, index) => [name, values[index]]));
}

module.exports = { runSteps };
