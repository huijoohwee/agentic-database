import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const LINE_EXEMPT = new Set(['package-lock.json']);

export const countLines = text =>
  text.length === 0 ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

export function checkRepositoryBudgets({
  root = DEFAULT_ROOT,
  maxLines = 600,
  maxBytes = 500_000,
} = {}) {
  const tracked = [
    ...new Set(
      execFileSync(
        'git',
        ['--no-optional-locks', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        { cwd: root, encoding: 'utf8' },
      )
        .split('\0')
        .filter(Boolean),
    ),
  ].sort();
  const findings = [];
  let largestLines = { path: null, lines: 0 };
  let largestBytes = { path: null, bytes: 0 };

  for (const rel of tracked) {
    const full = join(root, rel);
    if (!existsSync(full)) continue;
    const stats = statSync(full);
    if (!stats.isFile()) continue;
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
    checkedFiles: tracked.length,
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
