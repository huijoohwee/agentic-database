// The store against the gateway's own in-memory stores and engine, from the pinned gateway package.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {promisify} from 'node:util';
import {FileSyncEngine, FileSyncOutbox, FileSyncProviderRegistry, createInMemoryFileSyncLedgerStore, createInMemoryFileSyncOutboxStore} from 'agentic-gateway/transfer/file-sync';
import {createFolderSyncProvider} from 'agentic-gateway/transfer/file-sync-folder';
import {openFileSyncStore} from '../src/file-sync-store.mjs';

const folder = t => { const path = mkdtempSync(join(tmpdir(), 'file-sync-store-')); t.after(() => rmSync(path, {recursive: true, force: true})); return path; };
const plain = value => JSON.parse(JSON.stringify(value ?? null));

test('it gives the same answers as the gateway’s in-memory stores over 3,000 random calls', async t => {
  const path = join(folder(t), 'sync.sqlite'), ledger = createInMemoryFileSyncLedgerStore(), outbox = createInMemoryFileSyncOutboxStore();
  let kept = openFileSyncStore(path), seed = 20270102, now = 1000;
  const pick = (...values) => { seed = (seed + 0x6d2b79f5) | 0; let n = Math.imul(seed ^ seed >>> 15, 1 | seed); n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n; return values[((n ^ n >>> 14) >>> 0) % values.length]; };
  const id = () => 't' + pick(...Array(12).keys()), token = () => 'c' + pick(1, 2, 3), key = () => pick('a.md', 'b/“c” 🙂.md', "x';--");
  const record = () => ({id: id(), workspaceId: pick('w1', 'w2'), providerId: 'p', direction: 'push', fileKey: key(), attempts: pick(0, 1), state: pick('queued', 'retrying', 'failed'), createdAtMs: 1, updatedAtMs: now});
  const side = () => pick(null, {kind: 'file', sizeBytes: 1, hashes: [{algorithm: 'sha256', value: 'f0'}], revision: 'r' + pick(1, 2)});
  const calls = {
    enqueue: () => [record(), 8], list: () => [], remove: () => [id()], removeClaimed: () => [id(), token()],
    claimNext: () => [{workspaceId: pick('w1', 'w2'), claimOwner: 'o', claimToken: token(), nowMs: now, leaseMs: 50}],
  };
  for (let step = 0; step < 3000; step++) {
    now += pick(0, 1, 30);
    if (step % 3 === 0) {
      const value = {workspaceId: pick('w1', 'w2'), providerId: pick('p', 'q'), fileKey: key(), local: side(), remote: side(), status: 'transferred', updatedAtMs: now};
      await ledger.put(value); await kept.ledger.put(value);
      const at = [pick('w1', 'w2'), pick('p', 'q'), key()];
      assert.deepEqual(plain(await kept.ledger.get(...at)), plain(await ledger.get(...at)));
    }
    const name = pick('enqueue', 'enqueue', 'list', 'remove', 'claimNext', 'claimNext', 'removeClaimed', 'update', 'updateClaimed');
    let args = calls[name]?.();
    if (!args) {
      const current = pick(...await outbox.list(), undefined);
      if (!current) continue;
      const changed = {...current, state: pick('queued', 'retrying', 'failed'), attempts: current.attempts + 1};
      args = name === 'update' ? [changed] : [changed, token(), pick(true, false)];
    }
    assert.deepEqual(plain(await kept.outbox[name](...structuredClone(args))), plain(await outbox[name](...args)), step + ' ' + name);
    if (step % 250 === 0) { kept.close(); kept = openFileSyncStore(path); }
    assert.deepEqual(plain(await kept.outbox.list()), plain(await outbox.list()), 'after step ' + step);
  }
  kept.close();
});

const host = (root, remote, store) => {
  const providers = new FileSyncProviderRegistry();
  providers.register({...createFolderSyncProvider({root: remote}), providerId: 'github', backend: 'github', target: 'external-file-storage'});
  return new FileSyncEngine({workspaceId: 'w', cacheProvider: createFolderSyncProvider({root}), providers, ledger: store.ledger, outbox: new FileSyncOutbox(store.outbox), runtime: () => 'local'});
};

test('history survives a restart, so a later edit syncs and a deletion is noticed', async t => {
  const base = folder(t), here = join(base, 'here'), there = join(base, 'there'), path = join(base, 'sync.sqlite');
  mkdirSync(here); mkdirSync(there);
  writeFileSync(join(here, 'a.json'), '1'); writeFileSync(join(here, 'b.json'), '1');
  const run = async () => { const store = openFileSyncStore(path); try { return Object.fromEntries((await host(here, there, store).reconcile('github')).outcomes.map(o => [o.fileKey, [o.status, o.direction]])); } finally { store.close(); } };
  await run();
  writeFileSync(join(there, 'a.json'), '2'); rmSync(join(here, 'b.json'));
  assert.deepEqual(await run(), {'a.json': ['transferred', 'pull'], 'b.json': ['conflict', null]});
  assert.equal(readFileSync(join(here, 'a.json'), 'utf8'), '2');
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('two processes never take the same queued transfer', async t => {
  const base = folder(t), path = join(base, 'sync.sqlite'), store = openFileSyncStore(path);
  const entry = n => ({id: 'q' + n, workspaceId: 'w', providerId: 'p', direction: 'push', fileKey: n + '.md', attempts: 0, state: 'queued', createdAtMs: 1, updatedAtMs: 1});
  for (let n = 0; n < 40; n++) await store.outbox.enqueue(entry(n), 100);
  store.close();
  const script = `import {openFileSyncStore} from ${JSON.stringify(new URL('../src/file-sync-store.mjs', import.meta.url).href)};
    const {outbox, close} = openFileSyncStore(process.argv[1]), took = [];
    while ((await outbox.list()).length) { const claim = await outbox.claimNext({workspaceId: 'w', claimOwner: 'o', claimToken: crypto.randomUUID(), nowMs: Date.now(), leaseMs: 60000});
      if (claim && await outbox.removeClaimed(claim.record.id, claim.claimToken)) took.push(claim.record.id); }
    close(); console.log(JSON.stringify(took));`;
  const taken = (await Promise.all([1, 2, 3].map(() => promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, path], {timeout: 60_000})))).flatMap(({stdout}) => JSON.parse(stdout));
  assert.equal(taken.length, 40); assert.equal(new Set(taken).size, 40);
});

test('a foreign, newer or damaged file is refused and left as it was', t => {
  const base = folder(t);
  assert.throws(() => openFileSyncStore('sync.sqlite'), /absolute-path/);
  const foreign = join(base, 'foreign.sqlite'), other = new DatabaseSync(foreign);
  other.exec('CREATE TABLE mine (id INTEGER)'); other.close();
  const newer = join(base, 'newer.sqlite');
  openFileSyncStore(newer).close();
  const later = new DatabaseSync(newer); later.exec('PRAGMA user_version = 2'); later.close();
  const text = join(base, 'text.sqlite'); writeFileSync(text, 'not a database '.repeat(100));
  for (const path of [foreign, newer, text]) {
    const before = readFileSync(path);
    assert.throws(() => openFileSyncStore(path), {code: 'file-sync-store-unsupported'});
    assert.deepEqual(readFileSync(path), before);
  }
});
