import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { importDirectory } from '../src/directory.mjs';
import { openDatabase } from '../src/index.mjs';

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'directory-batches-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const load = (venues, { credit = 'Synthetic', change = () => {} } = {}) => {
    const data = { type: 'FeatureCollection',
      attribution: { source: credit, licence: credit, asOf: '2026-01-01', accessedOn: '2026-01-02',
        sourceUrl: 'https://example.org/' + credit, licenceUrl: 'https://example.org/' + credit },
      features: Array.from({ length: venues }, (_, index) => ({ type: 'Feature', id: `venue-${index}`,
        geometry: { type: 'Point', coordinates: [103.8, 1.3] },
        properties: { name: `Venue ${index}`, category: 'Garden', area: 'Centre', areaId: 'zone:c', summary: 'Fixture' } })) };
    change(data);
    const bytes = Buffer.from(JSON.stringify(data)), filename = join(directory, `${venues}.sqlite`);
    return { filename, done: importDirectory(bytes, createHash('sha256').update(bytes).digest('hex'), filename) };
  };
  const read = async (filename, tableId = 'directory') => {
    const database = openDatabase({ filename, authorize: ({ operation }) => operation === 'record.list' }), items = [];
    try {
      for (let offset = 0; offset !== null;) {
        const { data } = await database.execute('reader', { contractVersion: database.contractVersion, operation: 'record.list',
          payload: { baseId: 'places', tableId, limit: 50, offset } });
        items.push(...data.items);
        offset = data.nextOffset;
        items.revision = data.revision;
      }
    } finally { database.close(); }
    return items;
  };
  return { directory, load, read };
}

test('a large directory is saved whole, in a few revisions', async t => {
  const { load, read } = setup(t);
  for (const [venues, batches] of [[250, 1], [251, 2]]) {
    const { filename, done } = load(venues);
    const { count, revision } = await done;
    // One revision each for the base and the table, then one per batch.
    assert.deepEqual([count, revision], [venues, 2 + batches]);
    const items = await read(filename);
    assert.equal(items.revision, revision);
    assert.equal(new Set(items.map(item => item.values.name)).size, venues);
    assert.ok(items.every(item => item.revision === 1));
  }
});

test('repeated long credits are split by size, not only by count', async t => {
  const { load, read } = setup(t);
  // 240 rows fit one batch by count, but their credits take over 1 MB.
  const { filename, done } = load(240, { credit: 'é'.repeat(570) });
  assert.ok((await done).revision > 3);
  assert.equal((await read(filename)).length, 240);
});

test('a bad row in a later batch leaves no file, and units still link across batches', async t => {
  const { directory, load, read } = setup(t);
  // The place format allows a full stop in an ID and Base does not, so only the last batch fails.
  await assert.rejects(load(300, { change: data => { data.features[299].id = 'venue.299'; } }).done, /INVALID_ID/);
  assert.deepEqual(readdirSync(directory), []);
  const { filename, done } = load(260, { change(data) {
    data.attribution.units = { ...data.attribution, inputSha256: 'a'.repeat(64) };
    for (const feature of data.features) feature.properties.units = [{ id: `unit-${feature.id}`, parentId: feature.id, unit: '#01', name: 'Unit' }];
  } });
  assert.equal((await done).unitCount, 260);
  assert.ok((await read(filename, 'units')).every(item => item.id === `unit-${item.values.parent[0]}`));
});
