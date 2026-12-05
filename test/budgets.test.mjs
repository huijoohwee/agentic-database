import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRepositoryBudgets } from '../scripts/check-budgets.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

test('repository files satisfy <=600 lines and <500 KB budgets and expose CI + ADLC scripts', () => {
  const report = checkRepositoryBudgets({ root: repoRoot });
  assert.equal(report.ok, true, JSON.stringify(report.findings));
  assert.equal(report.findings.length, 0);

  const workflowPath = join(repoRoot, '.github/workflows/ci.yml');
  assert.equal(existsSync(workflowPath), true);
  const workflow = readFileSync(workflowPath, 'utf8');
  assert.match(workflow, /npm run check/u);
  assert.match(workflow, /npm --prefix node_modules\/agentic-os run evals/u);

  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts?.check, 'node --check src/index.mjs && node --test test/sqlite.test.mjs');
  for (const script of ['setup', 'doctor', 'lane', 'land', 'successor', 'sync:canonical', 'budgets:check', 'check']) {
    assert.equal(typeof pkg.scripts?.[script], 'string', `missing script: ${script}`);
  }
});

test('checkRepositoryBudgets rejects >600-line authored files and >=500 KB files without requiring .git', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentic-db-budgets-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  writeFileSync(join(fixture, 'oversized-lines.mjs'), 'export const x = 1;\n'.repeat(601));
  writeFileSync(join(fixture, 'oversized-bytes.bin'), Buffer.alloc(500_000, 0x61));
  writeFileSync(join(fixture, 'package-lock.json'), '{}\n'.repeat(650));

  const report = checkRepositoryBudgets({ root: fixture });
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.findings.map(item => `${item.kind}:${item.path}`).sort(),
    ['byte-budget:oversized-bytes.bin', 'line-budget:oversized-lines.mjs'],
  );
});
