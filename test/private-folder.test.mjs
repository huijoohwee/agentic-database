import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isLinkedWorktree, openPrivateFolders, privatePaths } from '../src/private-folder.mjs';

function folder(t) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'private-folder-')));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const mode = path => statSync(path).mode & 0o777;

test('each product has its own folder under one private root', () => {
  assert.deepEqual(privatePaths('sample-product', ['chat-log'], { home: '/home/me' }), {
    root: '/home/me/.agentic/private', folder: '/home/me/.agentic/private/sample-product',
    folders: { 'chat-log': '/home/me/.agentic/private/sample-product/chat-log' },
  });
  for (const name of ['..', '', 'a/b', '/etc', 'A', '-a', '__proto__', null]) {
    assert.throws(() => privatePaths(name), /lowercase/, String(name));
    assert.throws(() => privatePaths('ok', [name]), /lowercase/, String(name));
  }
  assert.throws(() => privatePaths('ok', [], { root: 'here' }), /absolute/);
});

test('opening the folders closes them to other accounts, also when they already exist', t => {
  const root = join(folder(t), 'private');
  assert.equal(existsSync(root), false);
  const { folder: product, folders } = openPrivateFolders('sample-product', ['chat-log', 'deals'], { root });
  if (process.platform !== 'win32') {
    chmodSync(folders.deals, 0o755);
    openPrivateFolders('sample-product', ['chat-log', 'deals'], { root });
    assert.deepEqual([root, product, folders['chat-log'], folders.deals].map(mode), [0o700, 0o700, 0o700, 0o700]);
  }
});

test('a linked worktree is told apart from the main checkout', t => {
  const main = join(folder(t), 'main'), linked = join(folder(t), 'linked');
  const git = (...args) => execFileSync('git', args, { cwd: main, stdio: 'ignore' });
  mkdirSync(main);
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'x');
  git('worktree', 'add', '-q', linked);
  assert.deepEqual([isLinkedWorktree(main), isLinkedWorktree(linked)], [false, true]);
  assert.throws(() => isLinkedWorktree(folder(t)), 'a folder outside Git has no answer');
});
