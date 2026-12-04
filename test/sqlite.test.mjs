import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openSqliteStore } from '../src/sqlite.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'agentic-database-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, 'catalog.sqlite');
}

const snapshot = (revision, records = []) => ({
  base: { id: 'places', revision }, tables: [], records,
});

test('connections share durable snapshots and a stale commit cannot replace them', t => {
  const filename = fixture(t);
  const first = openSqliteStore(filename);
  const second = openSqliteStore(filename);
  t.after(() => { first.close(); second.close(); });
  if (process.platform !== 'win32') assert.equal(statSync(filename).mode & 0o777, 0o600);
  assert.equal(first.load('places'), null);
  assert.deepEqual(first.commit('places', { expectedRevision: 0, snapshot: snapshot(1) }), { committed: true });
  assert.deepEqual(second.load('places'), snapshot(1));

  const written = snapshot(2, [{ id: 'bedok' }]);
  assert.deepEqual(second.commit('places', { expectedRevision: 1, snapshot: written }), { committed: true });
  assert.deepEqual(first.commit('places', { expectedRevision: 1, snapshot: snapshot(2) }),
    { committed: false, actualRevision: 2 });
  assert.equal(first.load('other'), null);
  assert.deepEqual(first.load('places'), written);
  first.close();
  second.close();
  copyFileSync(filename, filename + '.backup');
  const restored = openSqliteStore(filename + '.backup');
  t.after(restored.close);
  assert.deepEqual(restored.load('places'), written);
});

test('refuses unrelated SQLite files and future versions without changing them', t => {
  const filename = fixture(t);
  const foreign = new DatabaseSync(filename);
  foreign.exec('CREATE TABLE other (id INTEGER PRIMARY KEY)');
  foreign.close();
  assert.throws(() => openSqliteStore(filename), /unsupported database/iu);

  const verify = new DatabaseSync(filename);
  assert.deepEqual(verify.prepare('SELECT name FROM sqlite_schema').all().map(row => row.name), ['other']);
  verify.close();

  const future = filename + '.future';
  openSqliteStore(future).close();
  const newer = new DatabaseSync(future);
  newer.exec('PRAGMA user_version = 2');
  newer.close();
  assert.throws(() => openSqliteStore(future), /unsupported database/iu);
  const read = new DatabaseSync(future);
  t.after(() => read.close());
  assert.equal(read.prepare('PRAGMA user_version').get().user_version, 2);
});
