// One private root for the records local products keep on this computer, with one folder for each product.
// It is outside every repository. Only this user account can open it. Nothing here is encrypted.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Names the folders and touches nothing. `folders` are the product's own, such as `chat-log`. */
export function privatePaths(product, folders = [], { root, home = homedir() } = {}) {
  for (const name of [product, ...folders]) if (typeof name !== 'string' || !NAME.test(name)) throw new TypeError('Name a private folder with lowercase letters, digits and hyphens');
  const base = root || join(home, '.agentic', 'private');
  if (!isAbsolute(base)) throw new TypeError('The private root must be an absolute folder');
  const folder = join(base, product);
  return { root: base, folder, folders: Object.fromEntries(folders.map(name => [name, join(folder, name)])) };
}

/** Creates the folders, or closes existing ones to every other user account. */
export function openPrivateFolders(product, folders = [], options = {}) {
  const paths = privatePaths(product, folders, options);
  for (const path of [paths.root, paths.folder, ...Object.values(paths.folders)]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    chmodSync(path, 0o700);
  }
  return paths;
}

/** A linked worktree usually runs unfinished code, so a host can keep it away from the real records. */
export function isLinkedWorktree(checkout) {
  const [own, shared] = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
    { cwd: checkout, encoding: 'utf8' }).trim().split('\n');
  return own !== shared;
}
