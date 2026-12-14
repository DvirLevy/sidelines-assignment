const { copyFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { closePool, getPool } = require('../../src/common/db/pool');
const { createContainer } = require('../../src/container');
const { resetDatabase } = require('../helpers/reset-db');

const PROVIDER1 = 'data/provider1_events.json';
const pool = () => getPool();

async function count(table, where = '1 = 1', params = []) {
  const [[row]] = await pool().query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params);
  return Number(row.n);
}

describe('pipeline and manual matching (real MySQL)', () => {
  let container;
  let agent;

  const run = (provider, file) => agent.post('/pipeline/run').send({ provider, file });

  beforeEach(async () => {
    await resetDatabase();
    container = createContainer();
    agent = request(createApp(container));
    await container.p2SeedService.load();
  });

  afterAll(closePool);

  describe('Provider 2 seed', () => {
    it('loads 24 contenders and 23 events, idempotently and under parallel loads', async () => {
      expect(await count('p2_contenders')).toBe(24);
      expect(await count('p2_events')).toBe(23);

      await Promise.all([container.p2SeedService.load(), container.p2SeedService.load()]);

      expect(await count('p2_contenders')).toBe(24);
      expect(await count('p2_events')).toBe(23);
      const [[row]] = await pool().query(
        "SELECT normalized_name FROM p2_contenders WHERE contender_id = 'c-105'",
      );
      expect(row.normalized_name).toBe('obrien sean');
    });
  });

  describe('POST /pipeline/run', () => {
    it('summarizes provider1 on a fresh database', async () => {
      const res = await run('provider1', PROVIDER1);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        provider: 'provider1',
        file: PROVIDER1,
        total: 14,
        matched: 1,
        manualReview: 7,
        unmatched: 6,
        invalid: 0,
        newManualNames: 7,
      });
      expect(res.body.runId).toMatch(/^\d+$/);
      expect(Number.isInteger(res.body.durationMs)).toBe(true);
      expect(await count('provider_events')).toBe(14);
      expect(await count('manual_matching', "status = 'pending'")).toBe(7);

      const [[matched]] = await pool().query(
        "SELECT p2_event_id, participant1_contender_id FROM provider_events WHERE external_id = 'p1-ev-5009'",
      );
      expect(matched.p2_event_id).toBe('ev-9009');
      const [[pedro]] = await pool().query(
        "SELECT match_status, p2_event_id FROM provider_events WHERE external_id = 'p1-ev-5006'",
      );
      expect(pedro).toEqual({ match_status: 'manual_review', p2_event_id: null });
      const [[late]] = await pool().query(
        "SELECT match_status FROM provider_events WHERE external_id = 'p1-ev-5003'",
      );
      expect(late.match_status).toBe('manual_review');
    });

    it('records the run with its counts', async () => {
      const res = await run('provider1', PROVIDER1);

      const [[row]] = await pool().query('SELECT * FROM pipeline_runs WHERE id = ?', [
        res.body.runId,
      ]);
      expect(row).toMatchObject({
        provider: 'provider1',
        status: 'succeeded',
        total: 14,
        matched: 1,
        manual_review: 7,
        unmatched: 6,
        invalid: 0,
        new_manual_names: 7,
      });
      expect(row.finished_at).not.toBeNull();
    });

    it('is idempotent on a re-run', async () => {
      await run('provider1', PROVIDER1);
      const second = await run('provider1', PROVIDER1);

      expect(second.body).toMatchObject({
        total: 14,
        matched: 1,
        manualReview: 7,
        unmatched: 6,
        newManualNames: 0,
      });
      expect(await count('provider_events')).toBe(14);
      expect(await count('manual_matching')).toBe(7);
    });

    it('does not duplicate rows when the same file runs twice in parallel', async () => {
      const responses = await Promise.all([
        run('provider1', PROVIDER1),
        run('provider1', PROVIDER1),
      ]);

      expect(responses.map((r) => r.status)).toEqual([200, 200]);
      expect(await count('provider_events')).toBe(14);
      expect(await count('manual_matching')).toBe(7);
      const newNames = responses.reduce((sum, r) => sum + r.body.newManualNames, 0);
      expect(newNames).toBe(7);
    });

    it('reuses a manual resolution for another provider in later runs', async () => {
      await run('provider1', PROVIDER1);
      const list = await agent.get('/manual-matches?status=pending');
      const pedro = list.body.items.find((item) => item.rawName === 'Pedro Gomez');
      expect(
        (await agent.patch(`/manual-matches/${pedro.id}`).send({ p2ContenderId: 'c-111' })).status,
      ).toBe(200);

      const provider3File = path.resolve(process.cwd(), 'data/provider3_events.json');
      await copyFile(path.resolve(process.cwd(), PROVIDER1), provider3File);
      try {
        const res = await run('provider3', 'data/provider3_events.json');

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ manualReview: 6, newManualNames: 0 });
        expect(await count('manual_matching')).toBe(7);
        expect(await count('manual_matching', 'normalized_name = ?', ['gomez pedro'])).toBe(1);
        const [[event]] = await pool().query(
          "SELECT participant1_contender_id, match_status, p2_event_id FROM provider_events WHERE provider = 'provider3' AND external_id = 'p1-ev-5006'",
        );
        expect(event.participant1_contender_id).toBe('c-111');
        expect(event).toMatchObject({ match_status: 'matched', p2_event_id: 'ev-9006' });
      } finally {
        await rm(provider3File, { force: true });
      }
    });

    it('counts invalid rows without storing them', async () => {
      const file = path.resolve(process.cwd(), 'data/provider4_events.json');
      await writeFile(
        file,
        JSON.stringify([
          {
            event_id: 'ok-1',
            start_time: '2026-10-10T18:20:00Z',
            participants: [
              { id: 'a', full_name: 'Daniel Kerr' },
              { id: 'b', full_name: 'Juan Martin Del Potro' },
            ],
          },
          { event_id: 'bad-1', start_time: '2026-10-10T18:00:00', participants: [] },
        ]),
      );
      try {
        const res = await run('provider4', 'data/provider4_events.json');

        expect(res.body).toMatchObject({ total: 2, matched: 1, invalid: 1, manualReview: 0 });
        expect(await count('provider_events')).toBe(1);
      } finally {
        await rm(file, { force: true });
      }
    });

    it('rejects an invalid body with VALIDATION_ERROR and field details', async () => {
      const res = await agent.post('/pipeline/run').send({ provider: 'Bad Provider!' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.map((d) => d.path[0]).sort()).toEqual(['file', 'provider']);
    });

    it.each(['../.env.dev', 'data/../.env.dev', '/etc/passwd'])(
      'rejects %s with INVALID_FILE_PATH',
      async (file) => {
        const res = await run('provider1', file);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('INVALID_FILE_PATH');
        expect(await count('pipeline_runs')).toBe(0);
      },
    );

    it('returns 404 FILE_NOT_FOUND for a missing file and records a failed run', async () => {
      const res = await run('provider1', 'data/missing.json');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('FILE_NOT_FOUND');
      expect(await count('pipeline_runs', "status = 'failed'")).toBe(1);
    });

    it('returns 422 PARSE_ERROR for invalid JSON and for a non-array', async () => {
      const bad = path.resolve(process.cwd(), 'data/bad_events.json');
      try {
        await writeFile(bad, '{ not json');
        const invalidJson = await run('provider1', 'data/bad_events.json');
        await writeFile(bad, '{"a":1}');
        const notArray = await run('provider1', 'data/bad_events.json');

        expect(invalidJson.status).toBe(422);
        expect(invalidJson.body.error.code).toBe('PARSE_ERROR');
        expect(notArray.status).toBe(422);
        expect(notArray.body.error.code).toBe('PARSE_ERROR');
      } finally {
        await rm(bad, { force: true });
      }
    });
  });

  describe('manual matches API', () => {
    it('lists pending rows with suggestions and filters by status', async () => {
      await run('provider1', PROVIDER1);

      const pending = await agent.get('/manual-matches?status=pending');
      const resolved = await agent.get('/manual-matches?status=resolved');
      const all = await agent.get('/manual-matches');

      expect(pending.status).toBe(200);
      expect(pending.body.items).toHaveLength(7);
      expect(resolved.body.items).toHaveLength(0);
      expect(all.body.items).toHaveLength(7);
      const pedro = pending.body.items.find((item) => item.rawName === 'Pedro Gomez');
      expect(pedro).toMatchObject({
        normalizedName: 'gomez pedro',
        firstSeenProvider: 'provider1',
        status: 'pending',
        p2ContenderId: null,
        resolvedAt: null,
      });
      expect(['c-111', 'c-112']).toContain(pedro.suggestedContenderId);
      expect(typeof pedro.suggestedScore).toBe('number');
      expect(typeof pedro.id).toBe('string');
      expect((await agent.get('/manual-matches?status=bogus')).status).toBe(400);
    });

    it('resolves a row, then answers 409 ALREADY_RESOLVED', async () => {
      await run('provider1', PROVIDER1);
      const { items } = (await agent.get('/manual-matches?status=pending')).body;
      const pedro = items.find((item) => item.rawName === 'Pedro Gomez');

      const ok = await agent.patch(`/manual-matches/${pedro.id}`).send({ p2ContenderId: 'c-111' });
      const again = await agent
        .patch(`/manual-matches/${pedro.id}`)
        .send({ p2ContenderId: 'c-112' });

      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'resolved', p2ContenderId: 'c-111' });
      expect(ok.body.resolvedAt).not.toBeNull();
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('ALREADY_RESOLVED');
    });

    it('lets exactly one of two parallel resolutions win', async () => {
      await run('provider1', PROVIDER1);
      const { items } = (await agent.get('/manual-matches?status=pending')).body;
      const pedro = items.find((item) => item.rawName === 'Pedro Gomez');

      const responses = await Promise.all([
        agent.patch(`/manual-matches/${pedro.id}`).send({ p2ContenderId: 'c-111' }),
        agent.patch(`/manual-matches/${pedro.id}`).send({ p2ContenderId: 'c-112' }),
      ]);

      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = responses.find((r) => r.status === 200);
      const [[row]] = await pool().query(
        'SELECT p2_contender_id FROM manual_matching WHERE id = ?',
        [pedro.id],
      );
      expect(row.p2_contender_id).toBe(winner.body.p2ContenderId);
    });

    it('returns 400 for an unknown contender, 404 for an unknown id, 400 for a bad id', async () => {
      await run('provider1', PROVIDER1);
      const { items } = (await agent.get('/manual-matches?status=pending')).body;

      const unknownContender = await agent
        .patch(`/manual-matches/${items[0].id}`)
        .send({ p2ContenderId: 'c-999' });
      const unknownId = await agent
        .patch('/manual-matches/999999')
        .send({ p2ContenderId: 'c-111' });
      const badId = await agent.patch('/manual-matches/abc').send({ p2ContenderId: 'c-111' });
      const noBody = await agent.patch(`/manual-matches/${items[0].id}`).send({});

      expect(unknownContender.status).toBe(400);
      expect(unknownContender.body.error.code).toBe('VALIDATION_ERROR');
      expect(unknownId.status).toBe(404);
      expect(unknownId.body.error.code).toBe('NOT_FOUND');
      expect(badId.status).toBe(400);
      expect(noBody.status).toBe(400);
      expect(await count('manual_matching', "status = 'resolved'")).toBe(0);
    });
  });

  describe('GET /health', () => {
    it('reports the database as up', async () => {
      const res = await agent.get('/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok', db: 'up' });
    });
  });
});
