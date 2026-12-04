import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createProviderChecks, openDatabase } from '../src/index.mjs';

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

test('provider checks use one native Gateway call and never switch providers', async () => {
  assert.throws(() => createProviderChecks({}), /Gateway/u);
  const projectRef = 'abcdefghijklmnopqrst';
  const options = { signal: new AbortController().signal };
  const requests = [];
  const reply = { content: [{ type: 'text', text: 'fixture result' }] };
  const unavailable = new Error('provider unavailable');
  const checks = createProviderChecks({
    async callTool(request, receivedOptions) {
      requests.push({ request, receivedOptions });
      if (request.tool === 'list_extensions') throw unavailable;
      return reply;
    },
  });

  assert.equal(await checks.whoami(options), reply);
  assert.equal(await checks.listTables(projectRef, { schemas: ['public'] }, options), reply);
  await assert.rejects(checks.listExtensions(projectRef, options), error => error === unavailable);
  assert.equal(await checks.listMigrations(projectRef, options), reply);
  assert.deepEqual(requests, [
    { request: { tool: 'whoami' }, receivedOptions: options },
    { request: { provider: 'supabase', projectRef, tool: 'list_tables', arguments: { schemas: ['public'] } }, receivedOptions: options },
    { request: { provider: 'supabase', projectRef, tool: 'list_extensions' }, receivedOptions: options },
    { request: { provider: 'supabase', projectRef, tool: 'list_migrations' }, receivedOptions: options },
  ]);
});
