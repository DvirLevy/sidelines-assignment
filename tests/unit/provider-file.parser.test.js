const { mkdtemp, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { ProviderFileParser } = require('../../src/modules/pipeline/provider-file.parser');

const row = (id, start, names = ['Ann Lee', 'Bob Ray']) => ({
  event_id: id,
  start_time: start,
  participants: names.map((full_name, index) => ({ id: `p${index}`, full_name })),
});

async function parseRows(rows) {
  const dir = await mkdtemp(path.join(tmpdir(), 'parser-'));
  const file = path.join(dir, 'rows.json');
  await writeFile(file, JSON.stringify(rows));
  const logger = { warn: jest.fn() };
  const parser = new ProviderFileParser({ dataDir: dir, logger });
  return { ...(await parser.parse(file)), logger };
}

describe('ProviderFileParser.parse', () => {
  it('converts offsets to UTC', async () => {
    const { events } = await parseRows([row('e1', '2026-10-11T21:10:00+03:00')]);
    expect(events[0].startTime.toISOString()).toBe('2026-10-11T18:10:00.000Z');
  });

  it('counts invalid rows and logs each reason', async () => {
    const { events, invalid, logger } = await parseRows([
      row('ok', '2026-10-11T18:00:00Z'),
      row('no-offset', '2026-10-11T18:00:00'),
      row('one-participant', '2026-10-11T18:00:00Z', ['Only One']),
      { start_time: '2026-10-11T18:00:00Z', participants: [] },
      row('blank-name', '2026-10-11T18:00:00Z', ['Ann Lee', '   ']),
    ]);
    expect(events.map((e) => e.externalId)).toEqual(['ok']);
    expect(invalid).toBe(4);
    expect(logger.warn).toHaveBeenCalledTimes(4);
  });

  it('keeps the last row of a duplicate event_id', async () => {
    const { events, logger } = await parseRows([
      row('dup', '2026-10-11T18:00:00Z', ['First One', 'Second One']),
      row('dup', '2026-10-11T19:00:00Z', ['Third One', 'Fourth One']),
    ]);
    expect(events).toHaveLength(1);
    expect(events[0].names).toEqual(['Third One', 'Fourth One']);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe('ProviderFileParser.resolvePath', () => {
  const parser = new ProviderFileParser({
    dataDir: path.resolve(process.cwd(), 'data'),
    logger: { warn: jest.fn() },
  });

  it('accepts a file inside the data directory', () => {
    expect(parser.resolvePath('data/provider1_events.json')).toBe(
      path.resolve(process.cwd(), 'data/provider1_events.json'),
    );
  });

  it.each(['../.env.dev', 'data/../.env.dev', '/etc/passwd', 'data', 'data/../data/../src/app.js'])(
    'rejects %s',
    (file) => {
      expect(() => parser.resolvePath(file)).toThrow(
        expect.objectContaining({ code: 'INVALID_FILE_PATH' }),
      );
    },
  );
});
