import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/index.mjs';
import { importDirectory } from '../src/directory.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const document = () => ({
  type: 'FeatureCollection',
  attribution: { source: 'Synthetic', licence: 'Test only', asOf: '2026-01-01', accessedOn: '2026-01-02' },
  features: ['alpha', 'beta'].map(id => ({
    type: 'Feature', id, geometry: { type: 'Point', coordinates: [103.8, 1.3] },
    properties: { name: id, category: 'Garden', area: 'Centre', areaId: 'zone:c', summary: 'Fixture',
      status: 'approved', privateNotes: 'never store', consentRef: 'never store' },
  })),
});
function target(t) {
  const dir = mkdtempSync(join(tmpdir(), 'directory-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, path: join(dir, 'new.sqlite') };
}

test('competing imports publish one complete, private, reopenable Base table', async t => {
  const { dir, path } = target(t);
  const bytes = Buffer.from(JSON.stringify(document()));
  const results = await Promise.allSettled([1, 2].map(() => importDirectory(bytes, digest(bytes), path)));
  assert.equal(results.find(r => r.status === 'rejected').reason.code, 'EEXIST');
  const { baseId, tableId, revision, count } = results.find(r => r.status === 'fulfilled').value;
  assert.equal(count, 2);
  assert.deepEqual(readdirSync(dir), ['new.sqlite']);
  assert.equal(statSync(path).mode & 0o077, 0);
  assert.equal(readFileSync(path).includes('never store'), false);
  const db = openDatabase({ filename: path, authorize: ({actorId, operation}) =>
    actorId === 'reader' && operation === 'record.list' });
  t.after(() => db.close());
  const list = actor => db.execute(actor, { contractVersion: db.contractVersion,
    operation: 'record.list', payload: { baseId, tableId } });
  assert.equal((await list('guest')).error.code, 'FORBIDDEN');
  const { data } = await list('reader');
  assert.equal(data.revision, revision);
  assert.deepEqual(data.items.map(r => r.id), ['alpha', 'beta']);
  assert.deepEqual(data.items[0].values, { ...document().attribution, datasetSha256: digest(bytes),
    name: 'alpha', category: 'Garden', area: 'Centre', areaId: 'zone:c', summary: 'Fixture',
    longitude: 103.8, latitude: 1.3 });
});

test('tampering, incomplete fields, invalid points and late Base failures leave no destination', async t => {
  const { dir, path } = target(t);
  await assert.rejects(importDirectory(Buffer.from('{}'), 'wrong', path), /digest/);
  await assert.rejects(importDirectory(Buffer.alloc(500_000), 'wrong', path), /500 kB/);
  for (const change of [
    d => { d.attribution.licence = ' '; },
    d => { d.features[0].geometry.coordinates = [1, 120]; },
    d => { d.features[1].id = 'alpha'; },
    d => { d.features[1].id = 'invalid id'; },
    d => { delete d.features[0].properties.areaId; },
    d => { d.attribution.sourceUrl = 'http://example.org/insecure'; },
    d => { d.features[0].geometry = { type: 'Polygon', coordinates: [[[103, 1], [104, 1], [104, 2], [103, 1]]] }; },
  ]) {
    const data = document();
    change(data);
    const bytes = Buffer.from(JSON.stringify(data));
    await assert.rejects(importDirectory(bytes, digest(bytes), path));
    assert.deepEqual(readdirSync(dir), []);
  }
});

function withUnit() {
  const data = document();
  data.attribution.units = { ...data.attribution, source: 'Test register', sourceUrl: 'https://example.org/data',
    licenceUrl: 'https://example.org/terms', inputSha256: digest('test register') };
  data.features[0].properties.units = [
    { id: 'unit-a', parentId: 'alpha', unit: '#01-07', name: 'Fixture unit', contact: 'private contact' },
  ];
  return data;
}

test('a site has one required Base link and its parent cannot be deleted while referenced', async t => {
  const { path } = target(t);
  const data = withUnit(), bytes = Buffer.from(JSON.stringify(data));
  const { baseId, tableId, unitTable, revision, count, unitCount } = await importDirectory(bytes, digest(bytes), path);
  assert.deepEqual([count, unitTable, unitCount], [2, 'units', 1]);
  assert.equal(readFileSync(path).includes('private contact'), false);
  const db = openDatabase({ filename: path, authorize: ({ actorId, operation }) =>
    actorId === 'tester' && ['record.list', 'record.get', 'record.delete'].includes(operation) });
  t.after(() => db.close());
  const run = (operation, payload) => db.execute('tester', {
    contractVersion: db.contractVersion, operation, payload: { baseId, ...payload },
  });
  const { data: children } = await run('record.list', { tableId: unitTable });
  assert.equal(children.items[0].id, 'unit-a');
  assert.deepEqual(children.items[0].values, { ...data.attribution.units, name: 'Fixture unit', unit: '#01-07',
    datasetSha256: digest(bytes), parent: ['alpha'] });
  const { data: venues } = await run('record.list', { tableId });
  const parent = venues.items.find(item => item.id === children.items[0].values.parent[0]);
  const deletion = await run('record.delete', { tableId, recordId: parent.id, expectedRevision: revision,
    expectedRecordRevision: parent.revision });
  assert.equal(deletion.error.code, 'CONFLICT');
  assert.match(deletion.error.message, /incoming record links/);
});

test('invalid, unattributed, orphaned or duplicated units cannot publish even a partial database', async t => {
  const { dir, path } = target(t);
  for (const change of [
    d => { delete d.attribution.units; },
    d => { d.attribution.units.inputSha256 = 'bad'; },
    (d, rows) => { rows[0].parentId = 'beta'; },
    (d, rows) => { delete rows[0].parentId; },
    (d, rows) => { rows[0].id = 'beta'; },
    (d, rows) => { rows.push({ ...rows[0], id: 'other' }); },
    (d, rows) => { rows.push({ ...rows[0], unit: '#01-10' }); },
    (d, rows) => { rows[0].id = 'bad id'; },
    (d, rows) => { rows.length = 0; },
  ]) {
    const data = withUnit();
    change(data, data.features[0].properties.units);
    const bytes = Buffer.from(JSON.stringify(data));
    await assert.rejects(importDirectory(bytes, digest(bytes), path));
    assert.deepEqual(readdirSync(dir), []);
  }
});

test('stop and route links survive reopen, unresolved access fails before publishing', async t => {
  const { path, dir } = target(t);
  const data = withUnit();
  data.attribution.transit = { ...data.attribution.units, kind: 'schedule', maxWalkMeters: 1500 };
  data.transit = { stops: ['01.a','01.b'].map(id => ({ id, codes:[id], name:id, coords:[103,1] })),
    routes:[{id:'01',mode:'Bus',name:'Fixture',stops:['01.a','01.b']}] };
  data.features[0].properties.access = {id:'01.a',meters:0};
  data.features[1].properties.access = null;
  for (const change of [
    d => { d.transit.stops.push(d.transit.stops[0]); },
    d => { d.features[0].properties.access.id = 'missing'; },
    d => { d.features[0].properties.access.meters = 1501; },
    d => { d.transit.routes[0].stops.pop(); },
    d => { d.transit.routes[0].stops[1] = 'unknown'; },
    d => { delete d.attribution.transit; },
  ]) {
    const broken = structuredClone(data);
    change(broken);
    const bytes = Buffer.from(JSON.stringify(broken));
    await assert.rejects(importDirectory(bytes, digest(bytes), path));
    assert.deepEqual(readdirSync(dir), []);
  }
  const bytes = Buffer.from(JSON.stringify(data));
  const saved = await importDirectory(bytes, digest(bytes), path);
  assert.deepEqual([saved.linkedVenues,saved.stopCount,saved.connectionCount],[1,2,1]);
  const db = openDatabase({filename:path,authorize:({operation})=>operation==='record.list'});
  t.after(()=>db.close());
  const list = async tableId => (await db.execute('reader', {contractVersion:db.contractVersion,operation:'record.list',
    payload:{baseId:'places',tableId}})).data.items;
  const stops = await list('stops'), edge = (await list('connections'))[0].values;
  assert.deepEqual(edge.from,[stops.find(s=>s.values.code==='01.a').id]);
  assert.deepEqual(edge.to,[stops.find(s=>s.values.code==='01.b').id]);
  assert.deepEqual((await list('directory'))[0].values.station,edge.from);
});
