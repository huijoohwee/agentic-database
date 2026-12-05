import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.npm', '.cache', 'dist', '.agentic-os']);
const LINE_EXEMPT = new Set(['package-lock.json']);

export const countLines = text =>
  text.length === 0 ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

function walkFiles(dir, baseDir = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) walkFiles(join(dir, entry.name), baseDir, out);
    } else if (entry.isFile()) {
      out.push(relative(baseDir, join(dir, entry.name)).split('\\').join('/'));
    }
  }
  return out;
}

export function checkRepositoryBudgets({
  root = DEFAULT_ROOT,
  maxLines = 600,
  maxBytes = 500_000,
} = {}) {
  const files = walkFiles(root).sort();
  const findings = [];
  let largestLines = { path: null, lines: 0 };
  let largestBytes = { path: null, bytes: 0 };

  for (const rel of files) {
    const full = join(root, rel);
    const stats = statSync(full);
    if (stats.size > largestBytes.bytes) largestBytes = { path: rel, bytes: stats.size };
    if (stats.size >= maxBytes) {
      findings.push({ kind: 'byte-budget', path: rel, bytes: stats.size, maxBytes });
    }
    if (LINE_EXEMPT.has(rel)) continue;
    const lines = countLines(readFileSync(full, 'utf8'));
    if (lines > largestLines.lines) largestLines = { path: rel, lines };
    if (lines > maxLines) {
      findings.push({ kind: 'line-budget', path: rel, lines, maxLines });
    }
  }

  return {
    ok: findings.length === 0,
    checkedFiles: files.length,
    largestLines,
    largestBytes,
    findings,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const report = checkRepositoryBudgets();
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}
