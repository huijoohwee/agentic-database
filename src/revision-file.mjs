// One private JSON file that holds a record's current revision and its recent earlier ones.
// Use it for a single document one person edits. Agentic Base through openDatabase owns tables, queries and shared records.
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative } from 'node:path';

const fail = (code, message, detail = {}) => { throw Object.assign(new Error(message), { code, ...detail }); };
const kept = ({ current, earlier }, next, keep) => ({ current: next, earlier: [...earlier, current].slice(-keep) });

function privateFile(filename, outside) {
  if (typeof filename !== 'string' || !isAbsolute(filename) || !filename.endsWith('.json')) fail('revision-file-path', 'Give the file an absolute path ending in .json');
  const folder = dirname(filename);
  if (!existsSync(folder)) fail('revision-file-folder', 'The folder for the file does not exist');
  const full = join(realpathSync(folder), filename.slice(folder.length).replace(/^[/\\]+/, ''));
  for (const root of outside) {
    const inside = relative(realpathSync(root), full);
    if (!inside.startsWith('..') && !isAbsolute(inside)) fail('revision-file-inside', 'Keep the file outside ' + root);
  }
  return full;
}

async function writePrivate(filename, value) {
  const file = await open(filename, 'wx', 0o600);
  try { await file.writeFile(JSON.stringify(value, null, 1) + '\n'); await file.sync(); } finally { await file.close(); }
}

/** The same methods without a file. The record lasts until the process ends. */
export function createRevisionMemory({ start, keep = 20 }) {
  let value = { current: start(), earlier: [] };
  return Object.freeze({
    saved: false,
    read: async () => value,
    async write(next, before) {
      if (value.current.revision !== before.revision) fail('stale-revision', 'The record is now at revision ' + value.current.revision, { revision: value.current.revision });
      value = kept(value, next, keep);
      return value;
    },
  });
}

/**
 * start: makes the first record. parse: checks and returns one stored record, or throws.
 * create: false leaves the file out until the first write. outside: folders that must not contain the file, such as a repository.
 * A record is an object with an integer `revision`. A write names the record it changed, and is refused if that is no longer current.
 */
export async function openRevisionFile(filename, { start, parse = value => value, keep = 20, create = true, outside = [] }) {
  const path = privateFile(filename, outside);
  let unwritten = !create && !existsSync(path) ? { current: start(), earlier: [] } : null;

  async function read() {
    if (unwritten && !existsSync(path)) return unwritten;
    let value;
    try { value = JSON.parse(await readFile(path, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') throw error; fail('revision-file-damaged', 'The file could not be read. It has not been changed'); }
    if (!value || !Array.isArray(value.earlier) || Object.keys(value).sort().join() !== 'current,earlier') fail('revision-file-foreign', 'The file holds something else. It has not been changed');
    return { current: parse(value.current), earlier: value.earlier.map(item => parse(item)) };
  }

  if (create && !existsSync(path)) await writePrivate(path, { current: start(), earlier: [] });
  await read();

  return Object.freeze({
    saved: true,
    read,
    async write(next, before) {
      // The lock file makes the check and the replacement one step for every process that uses this file.
      const lock = path + '.lock', staged = path + '.' + randomUUID() + '.tmp';
      const held = await open(lock, 'wx', 0o600).catch(error => error.code === 'EEXIST'
        ? fail('revision-file-busy', 'Another process is writing the file', { lock }) : Promise.reject(error));
      try {
        const now = await read();
        if (now.current.revision !== before.revision) fail('stale-revision', 'The record is now at revision ' + now.current.revision, { revision: now.current.revision });
        const value = kept(now, next, keep);
        await writePrivate(staged, value);
        await rename(staged, path);
        unwritten = null;
        return value;
      } finally { await held.close(); await rm(staged, { force: true }); await rm(lock, { force: true }); }
    },
  });
}
