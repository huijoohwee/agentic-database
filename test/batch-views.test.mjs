import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRecordHistory } from '@agentic-base/views-react';
import { openDatabase } from '../src/index.mjs';

const ids = { baseId: 'places', tableId: 'visits' };
const create = (id, count) => ({ operation: 'create', id, values: { name: id, count } });

async function seeded(t) {
  const directory = mkdtempSync(join(tmpdir(), 'agentic-database-batch-'));
  const open = authorize => {
    const database = openDatabase({ filename: join(directory, 'shared.sqlite'), authorize });
    t.after(() => database.close());
    const call = async (operation, payload = {}) => {
      const result = await database.execute('editor', { contractVersion: database.contractVersion, operation, payload: { ...ids, ...payload } });
      return result.ok ? result.data : result.error;
    };
    return { database, call };
  };
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { database, call } = open(() => true);
  const execute = (operation, payload) => database.execute('editor', { contractVersion: database.contractVersion, operation, payload });
  await execute('base.create', { id: ids.baseId, name: 'Places' });
  await execute('table.create', { baseId: ids.baseId, id: ids.tableId, expectedRevision: 1, name: 'Visits', fields: [
    { id: 'name', name: 'Name', type: 'text' }, { id: 'count', name: 'Count', type: 'number' },
  ] });
  return { open, call, revision: 2 };
}

test('a batch is one durable revision that another client sees whole', async t => {
  const { open, call, revision } = await seeded(t);
  const other = open(() => true);
  const saved = await call('record.batch', { expectedRevision: revision, changes: [create('a', 1), create('b', 2), create('c', 3)] });
  assert.equal(saved.revision, revision + 1);
  assert.equal((await other.call('record.list')).total, 3);
  const refused = await other.call('record.batch', { expectedRevision: saved.revision, changes: [
    { operation: 'delete', recordId: 'a', expectedRecordRevision: 1 }, { operation: 'delete', recordId: 'missing', expectedRecordRevision: 1 },
  ] });
  assert.equal(refused.code, 'NOT_FOUND');
  assert.deepEqual([(await call('record.list')).total, (await call('record.list')).revision], [3, saved.revision]);
});

test('two clients racing with one revision save exactly one batch', async t => {
  const { open, call, revision } = await seeded(t);
  const other = open(() => true);
  const outcomes = await Promise.all([call, other.call].map((send, index) => send('record.batch', {
    expectedRevision: revision, changes: [create(`${index}-first`, index), create(`${index}-second`, index)],
  })));
  assert.equal(outcomes.filter(outcome => outcome.code === 'CONFLICT').length, 1);
  const { items } = await call('record.list');
  assert.equal(items.length, 2);
  assert.equal(new Set(items.map(item => item.id[0])).size, 1, 'the winner is saved whole');
});

test('host policy decides each change inside a batch', async t => {
  const { open, call, revision } = await seeded(t);
  const saved = await call('record.batch', { expectedRevision: revision, changes: [create('a', 1)] });
  const limited = open(({ operation }) => operation !== 'record.delete');
  const changes = [create('b', 2), { operation: 'delete', recordId: 'a', expectedRecordRevision: 1 }];
  assert.equal((await limited.call('record.batch', { expectedRevision: saved.revision, changes })).code, 'FORBIDDEN');
  assert.deepEqual((await call('record.list')).items.map(item => item.id), ['a']);
});

test('a saved view and an undone batch survive closing the file', async t => {
  const { open, call, revision } = await seeded(t);
  let current = revision;
  const history = createRecordHistory(async changes => {
    const data = await call('record.batch', { expectedRevision: current, changes });
    if (data.code) throw new Error(data.message);
    current = data.revision;
    return data;
  });
  await history.apply([create('a', 1), create('b', 2), create('c', 3)]);
  await history.apply([{ operation: 'delete', recordId: 'b', expectedRecordRevision: 1 }]);
  await history.undo();
  const view = { id: 'busiest', name: 'Busiest', view: { kind: 'table', columns: ['name'] }, query: { sort: [{ fieldId: 'count', direction: 'desc' }] } };
  assert.equal((await call('view.set', { expectedRevision: current, savedView: view })).code, undefined);
  const reopened = open(() => true);
  const shown = await reopened.call('view.project', { viewId: 'busiest' });
  assert.deepEqual(shown.projection.rows.map(row => row.cells), [['c'], ['b'], ['a']]);
});
