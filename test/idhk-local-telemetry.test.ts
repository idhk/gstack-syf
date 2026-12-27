import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('IDHK logs stay local across installs, skill runs, update checks and policy changes', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'idhk-local-'));
  try {
    const result = spawnSync('bash', ['plugins/idhk-local-telemetry/check.sh', scratch.replaceAll('\\', '/')], {
      cwd: join(import.meta.dir, '..'), encoding: 'utf8', timeout: 110_000,
    });
    expect(result.status, result.stdout + result.stderr + (result.error?.message ?? '')).toBe(0);
    expect(result.stdout).toContain('IDHK local-only and upstream controls passed.');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 120_000);
