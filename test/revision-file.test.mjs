import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRevisionMemory, openRevisionFile } from '../src/revision-file.mjs';

function folder(t) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'revision-file-')));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const start = () => ({ revision: 1, name: 'New' });
const parse = value => { if (!Number.isInteger(value?.revision)) throw Object.assign(new Error('not a record'), { code: 'invalid-record' }); return value; };
const after = (record, name) => ({ ...record, revision: record.revision + 1, name });

test('a write keeps earlier revisions, and an older window cannot replace a newer one', async t => {
  const dir = folder(t), path = join(dir, 'record.json');
  const first = await openRevisionFile(path, { start, parse, keep: 2 }), second = await openRevisionFile(path, { start, parse, keep: 2 });
  const { current } = await first.read();
  await first.write(after(current, 'Corner shop'), current);
  await assert.rejects(second.write(after(current, 'Lost update'), current), { code: 'stale-revision', revision: 2 });
  assert.deepEqual((await second.read()).current, { revision: 2, name: 'Corner shop' });
  for (const name of ['three', 'four']) { const now = (await second.read()).current; await second.write(after(now, name), now); }
  assert.deepEqual((await first.read()).earlier.map(item => item.revision), [2, 3], 'only the newest earlier revisions stay');
  assert.deepEqual(readdirSync(dir), ['record.json'], 'no lock or staged file is left');
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('two writers at once leave one winner and a whole file', async t => {
  const path = join(folder(t), 'record.json'), files = await Promise.all(Array.from({ length: 6 }, () => openRevisionFile(path, { start, parse, create: false })));
  const { current } = await files[0].read();
  const results = await Promise.allSettled(files.map((file, index) => file.write(after(current, 'writer ' + index), current)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  for (const { reason } of results.filter(result => result.status === 'rejected')) assert.ok(['revision-file-busy', 'stale-revision'].includes(reason.code), reason.code);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).current.revision, 2);
});

test('create: false writes nothing until the first save, and the unsaved record stays the same', async t => {
  const dir = folder(t), path = join(dir, 'record.json'); let made = 0;
  const file = await openRevisionFile(path, { start: () => ({ revision: 1, name: 'draft ' + ++made }), parse, create: false });
  assert.deepEqual([(await file.read()).current.name, (await file.read()).current.name, readdirSync(dir)], ['draft 1', 'draft 1', []]);
  const { current } = await file.read(); await file.write(after(current, 'kept'), current);
  assert.equal((await (await openRevisionFile(path, { start, parse })).read()).current.name, 'kept');
  // A file deleted while it is in use is reported, and never replaced by an empty record.
  rmSync(path); await assert.rejects(file.read(), { code: 'ENOENT' });
});

test('a lock held by another process is respected and left in place', async t => {
  const path = join(folder(t), 'record.json'), file = await openRevisionFile(path, { start, parse }), { current } = await file.read();
  writeFileSync(path + '.lock', '');
  await assert.rejects(file.write(after(current, 'Busy'), current), { code: 'revision-file-busy', lock: path + '.lock' });
  assert.ok(existsSync(path + '.lock'));
});

test('damaged, foreign and misplaced files are refused and left as they were', async t => {
  const dir = folder(t), path = join(dir, 'record.json');
  for (const [text, code] of [['{', 'revision-file-damaged'], ['[]', 'revision-file-foreign'], ['{"current":{"revision":1},"earlier":[],"more":1}', 'revision-file-foreign'], ['{"current":{},"earlier":[]}', 'invalid-record']]) {
    writeFileSync(path, text);
    await assert.rejects(openRevisionFile(path, { start, parse }), { code }, text);
    assert.equal(readFileSync(path, 'utf8'), text);
  }
  await assert.rejects(openRevisionFile('record.json', { start }), { code: 'revision-file-path' });
  await assert.rejects(openRevisionFile(join(dir, 'record.txt'), { start }), { code: 'revision-file-path' });
  await assert.rejects(openRevisionFile(join(dir, 'missing', 'record.json'), { start }), { code: 'revision-file-folder' });
  await assert.rejects(openRevisionFile(join(dir, 'other.json'), { start, outside: [dir] }), { code: 'revision-file-inside' });
  assert.equal(existsSync(join(dir, 'other.json')), false);
});

test('the memory version keeps the same rules', async () => {
  const memory = createRevisionMemory({ start, keep: 1 }), { current } = await memory.read();
  await memory.write(after(current, 'a'), current);
  await assert.rejects(memory.write(after(current, 'b'), current), { code: 'stale-revision' });
  const now = (await memory.read()).current; await memory.write(after(now, 'c'), now);
  assert.deepEqual([memory.saved, (await memory.read()).current.name, (await memory.read()).earlier.length], [false, 'c', 1]);
});
