import { fork } from 'node:child_process';
import { statSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKER = fileURLToPath(new URL('./table-worker.mjs', import.meta.url));
const failure = (code, message) => Object.assign(new Error(message), { code });

/** Finds the file that changes whenever a source is exported again or saved: the package description, or the database. */
function sourceFile(path) {
  const full = resolve(path), found = statSync(full, { throwIfNoEntry: false });
  if (!found) throw failure('TABLE_SOURCE_MISSING', `Not found: ${path}`);
  const file = found.isDirectory() ? join(full, 'datapackage.json') : full;
  if (!statSync(file, { throwIfNoEntry: false })) throw failure('TABLE_SOURCE_MISSING', `No datapackage.json in ${path}`);
  return file;
}

/**
 * Offers local tables for listing, describing, profiling and read-only SQL.
 * Each path is a folder with a datapackage.json or one Agentic Database file. The queries run on a copy in memory.
 */
export function openTableSource({ env = process.env, paths = env.AGENTIC_TABLES?.split(delimiter).filter(Boolean), timeoutMs = 10_000 } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) throw new RangeError('timeoutMs must be from 100 to 60000');
  if (!Array.isArray(paths) || !paths.length)
    throw failure('TABLE_SOURCE_REQUIRED', 'Set AGENTIC_TABLES to a folder with a datapackage.json or to one database file');
  const sources = paths.map(path => resolve(path)), files = paths.map(sourceFile);
  const currentVersion = () => files.map(file => {
    const found = statSync(file, { throwIfNoEntry: false });
    if (!found) throw failure('TABLE_SOURCE_MISSING', 'A table source is no longer there. Export it again.');
    return [found.ino, found.size, found.mtimeMs].join(':');
  }).join('|');
  let child = null, version = null, turn = Promise.resolve(), calls = 0, closed = false;

  function stop() {
    child?.kill('SIGKILL');
    child = null;
  }

  function start() {
    version = currentVersion();
    // The host may speak a protocol on its own output, so the child gets none of it.
    child = fork(WORKER, [JSON.stringify({ paths: sources, timeoutMs })], { execArgv: ['--no-warnings'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  }

  function ask(method, args, signal) {
    signal?.throwIfAborted();
    if (closed) throw failure('TABLE_SOURCE_CLOSED', 'The table source is closed');
    if (child && (!child.connected || version !== currentVersion())) stop();
    if (!child) start();
    const worker = child, id = ++calls;
    worker.ref();
    worker.channel.ref();
    return new Promise((done, fail) => {
      const settle = finish => value => {
        worker.off('message', onMessage);
        worker.off('exit', onExit);
        worker.off('error', onExit);
        signal?.removeEventListener('abort', onAbort);
        // An idle child must not keep the host running.
        worker.unref();
        worker.channel?.unref();
        finish(value);
      };
      const resolved = settle(done), rejected = settle(fail);
      const onMessage = reply => {
        if (reply.id !== id) return;
        if (!reply.error) return resolved(reply.result);
        // Load the sources again next time: a lock may be gone, or the operator may have repaired them.
        if (reply.loadFailed) stop();
        rejected(failure(reply.error.code, reply.error.message));
      };
      const onExit = () => {
        if (child === worker) child = null;
        rejected(closed ? failure('TABLE_SOURCE_CLOSED', 'The table source was closed') : failure('QUERY_STOPPED', `The query was stopped. It ran longer than ${timeoutMs / 1000} seconds or used too much memory. Filter earlier or read fewer rows.`));
      };
      const onAbort = () => { stop(); rejected(signal.reason); };
      worker.on('message', onMessage);
      worker.on('exit', onExit);
      worker.on('error', onExit);
      signal?.addEventListener('abort', onAbort, { once: true });
      worker.send({ id, method, args });
    });
  }

  const call = method => (args = {}, { signal } = {}) => {
    const result = turn.then(() => ask(method, args, signal));
    turn = result.catch(() => {});
    return result;
  };

  return Object.freeze({
    list: call('list'),
    describe: call('describe'),
    profile: call('profile'),
    query: call('query'),
    close() { closed = true; stop(); },
  });
}
