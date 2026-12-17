import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { openDatabase } from '../src/index.mjs';

const poiModuleUrl = new URL('../src/index.mjs', import.meta.url).href;
const poiWorkerSource = `
  import { createInterface } from 'node:readline';
  import { openDatabase } from ${JSON.stringify(poiModuleUrl)};
  const options = JSON.parse(process.env.AGENTIC_DATABASE_E2E);
  const authorize = ({ actorId, operation, baseId }) =>
    actorId === options.actorId && baseId === options.baseId && operation === 'record.update';
  const db = openDatabase({ filename: options.filename, authorize });
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  process.stdout.write(JSON.stringify({ type: 'ready' }) + '\\n');
  input.once('line', async () => {
    try {
      const result = await db.execute(options.actorId, {
        contractVersion: db.contractVersion,
        operation: 'record.update',
        payload: {
          baseId: options.baseId,
          tableId: options.tableId,
          recordId: options.recordId,
          expectedRevision: options.expectedRevision,
          expectedRecordRevision: options.expectedRecordRevision,
          values: options.values,
        },
      });
      process.stdout.write(JSON.stringify({ type: 'result', result }) + '\\n');
    } finally {
      input.close();
      db.close();
    }
  });
  process.on('SIGTERM', () => {
    input.close();
    db.close();
  });
`;

function withTimeout(promise, milliseconds, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), milliseconds);
    }),
  ]).finally(() => clearTimeout(timer));
}

function startPoiWriter(options) {
  const stderr = [];
  let exited = false;
  const child = spawn(process.execPath, ['--input-type=module', '-e', poiWorkerSource], {
    env: { ...process.env, AGENTIC_DATABASE_E2E: JSON.stringify(options) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const output = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const lines = output[Symbol.asyncIterator]();
  child.stderr.on('data', chunk => stderr.push(chunk));
  const closed = new Promise(resolve => child.once('close', (code, signal) => {
    exited = true;
    output.close();
    resolve({ code, signal });
  }));
  return {
    next: async () => {
      const line = await withTimeout(lines.next(), 5000, 'child output');
      if (line.done) throw new Error('Child exited before its result: ' + Buffer.concat(stderr).toString('utf8'));
      return JSON.parse(line.value);
    },
    release: () => child.stdin.end('go\n'),
    closed,
    stderr: () => Buffer.concat(stderr).toString('utf8'),
    async stop() {
      if (!exited) {
        child.kill('SIGTERM');
        try {
          return await withTimeout(closed, 1500, 'child shutdown');
        } catch {
          child.kill('SIGKILL');
        }
      }
      return closed;
    },
  };
}

test('two product identities share writable records through Base and a third can only read', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-database-integrated-'));
  const filename = join(dir, 'shared.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => openDatabase({ filename }), /policy/u);
  assert.equal(existsSync(filename), false);
  const baseId = 'places';
  const tableId = 'directory';
  const fields = [{ id: 'name', name: 'Name', type: 'text' }];
  const authorize = ({ actorId, operation, baseId: dataset }) => {
    if (dataset !== baseId) return false;
    if (actorId === 'geo-curator') return true;
    if (actorId === 'launch-editor') return operation === 'record.create' || operation === 'record.list';
    return actorId === 'commerce-reader' && ['record.list', 'view.project'].includes(operation);
  };
  const first = openDatabase({ filename, authorize });
  const second = openDatabase({ filename, authorize });
  t.after(() => { first.close(); second.close(); });

  const call = (db, actor, operation, payload) =>
    db.execute(actor, { contractVersion: db.contractVersion, operation, payload });
  const created = await call(first, 'geo-curator', 'base.create', { id: baseId, name: 'Sample POIs' });
  assert.ok(created.ok, created.error?.message);
  const table = await call(first, 'geo-curator', 'table.create', {
    baseId, id: tableId, expectedRevision: created.data.revision, name: 'Directory', fields,
  });
  assert.ok(table.ok, table.error?.message);
  const create = (db, actor, id, expectedRevision = table.data.revision) => call(db, actor, 'record.create', {
    baseId, tableId, id, expectedRevision, values: { name: id },
  });
  assert.equal((await create(second, 'commerce-reader', 'denied')).error.code, 'FORBIDDEN');
  const winners = await Promise.all([
    create(first, 'geo-curator', 'first'),
    create(second, 'launch-editor', 'second'),
  ]);
  assert.equal(winners.filter(result => result.ok).length, 1);
  assert.equal(winners.find(result => !result.ok).error.code, 'CONFLICT');

  const visible = await call(second, 'commerce-reader', 'record.list', { baseId, tableId });
  assert.ok(visible.ok, visible.error?.message);
  assert.equal(visible.data.total, 1);
  const projected = await call(second, 'commerce-reader', 'view.project', {
    baseId, tableId, view: { kind: 'table' },
  });
  assert.ok(projected.ok, projected.error?.message);
  assert.equal(projected.data.projection.rows.length, 1);
  assert.equal(projected.data.projection.rows[0].id, winners.find(result => result.ok).data.record.id);

  const losingClient = winners[0].ok ? [second, 'launch-editor', 'second'] : [first, 'geo-curator', 'first'];
  const next = await create(...losingClient, visible.data.revision);
  assert.ok(next.ok, next.error?.message);
  const both = await call(first, 'commerce-reader', 'record.list', { baseId, tableId });
  assert.equal(both.data.total, 2);

  const forbiddenBase = await call(first, 'geo-curator', 'base.create', { id: 'another', name: 'Denied' });
  assert.equal(forbiddenBase.error.code, 'FORBIDDEN');
  const spoofed = await second.execute('commerce-reader', {
    contractVersion: 1, actorId: 'geo-curator', operation: 'record.list', payload: { baseId, tableId },
  });
  assert.equal(spoofed.error.code, 'INVALID_REQUEST');
});

test('six fictional MSME Launch POIs survive competing process updates and reopen', async t => {
  const fixtureBytes = readFileSync(new URL('./fixtures/msme-launch-sample-pois.json', import.meta.url));
  // msme-launch@c02ba23ee4cc415c55402ef2c3036e7f70acdb71:data/sample.json; sha256=df869046b2af763958ef50d23c5c49b16738d9b8b260b5d1f2aae61072853dd4
  assert.equal(createHash('sha256').update(fixtureBytes).digest('hex'), '29683efcfa5b6dcc6189ca9cfb20c954663a8b3a4ee60025463d3eaf4ecad201');
  const pois = JSON.parse(fixtureBytes.toString('utf8'));

  const dir = mkdtempSync(join(tmpdir(), 'agentic-database-msme-pois-'));
  const filename = join(dir, 'pois.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const baseId = 'msme-launch-sample';
  const tableId = 'poi-listings';
  const actorId = 'poi-curator';
  const authorize = ({ actorId: caller, operation, baseId: requestedBase }) =>
    caller === actorId && requestedBase === baseId
      && ['base.create', 'table.create', 'record.create', 'record.list', 'record.update'].includes(operation);
  const call = (db, operation, payload) => db.execute(actorId, {
    contractVersion: db.contractVersion, operation, payload,
  });
  const options = fieldId => [...new Set(pois.map(poi => poi[fieldId]))].sort();
  const fields = [
    { id: 'name', name: 'Name', type: 'text' },
    { id: 'category', name: 'Category', type: 'select', options: options('category') },
    { id: 'area', name: 'Area', type: 'select', options: options('area') },
    { id: 'summary', name: 'Summary', type: 'text' },
    { id: 'status', name: 'Status', type: 'select', options: options('status') },
    { id: 'sourceRecord', name: 'Source record JSON', type: 'text' },
  ];
  const valuesFor = poi => ({
    name: poi.name,
    category: poi.category,
    area: poi.area,
    summary: poi.summary,
    status: poi.status,
    sourceRecord: JSON.stringify(poi),
  });

  const seedHost = openDatabase({ filename, authorize });
  t.after(() => seedHost.close());
  const created = await call(seedHost, 'base.create', { id: baseId, name: 'MSME Launch sample POIs' });
  assert.ok(created.ok, created.error?.message);
  const table = await call(seedHost, 'table.create', {
    baseId, id: tableId, expectedRevision: created.data.revision, name: 'POI listings', fields,
  });
  assert.ok(table.ok, table.error?.message);
  let revision = table.data.revision;
  for (const poi of pois) {
    const result = await call(seedHost, 'record.create', {
      baseId, tableId, id: poi.id, expectedRevision: revision, values: valuesFor(poi),
    });
    assert.ok(result.ok, result.error?.message);
    revision = result.data.revision;
  }
  const seeded = await call(seedHost, 'record.list', { baseId, tableId });
  assert.ok(seeded.ok, seeded.error?.message);
  seedHost.close();

  const targetId = pois[0].id;
  const target = seeded.data.items.find(record => record.id === targetId);
  const workers = [];
  t.after(async () => Promise.all(workers.map(worker => worker.stop())));
  for (const marker of ['process-a-won', 'process-b-won']) {
    workers.push(startPoiWriter({
      filename, actorId, baseId, tableId, recordId: targetId,
      expectedRevision: seeded.data.revision,
      expectedRecordRevision: target.revision,
      values: { ...target.values, summary: marker },
    }));
  }
  const ready = await Promise.all(workers.map(worker => worker.next()));
  assert(ready.every(event => event.type === 'ready'));
  for (const worker of workers) worker.release();
  const messages = await Promise.all(workers.map(worker => worker.next()));
  assert.deepEqual(messages.map(event => event.type), ['result', 'result']);
  const outcomes = messages.map(event => event.result);
  const exits = await Promise.all(workers.map(worker => withTimeout(worker.closed, 5000, 'child exit')));
  assert.deepEqual(exits.map(exit => exit.code), [0, 0], workers.map(worker => worker.stderr()).join('\n'));
  assert.equal(outcomes.filter(result => result.ok).length, 1);
  assert.equal(outcomes.filter(result => result.error?.code === 'CONFLICT').length, 1);

  const reopened = openDatabase({ filename, authorize });
  t.after(() => reopened.close());
  const durable = await call(reopened, 'record.list', { baseId, tableId });
  assert.ok(durable.ok, durable.error?.message);
  assert.deepEqual(durable.data.items.map(record => record.id).sort(), pois.map(poi => poi.id).sort());
  const winner = outcomes.find(result => result.ok).data.record;
  const persistedWinner = durable.data.items.find(record => record.id === targetId);
  assert.equal(durable.data.revision, seeded.data.revision + 1);
  assert.equal(persistedWinner.values.summary, winner.values.summary);
});
