/**
 * /design-html has no preamble, so its page carries its own run report.
 * Nothing is sent anywhere: the row only goes to the local usage log.
 *
 * Value: protects=a run is logged like every other skill's; fails_when=the row is lost when the agent kills the command's process group, or a gstack command sits outside a bash block; seam=none (local files); no_claim=whether a model runs the commands
 */
import { describe, expect, test } from 'bun:test';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(import.meta.dir, '..');
const SKILL = fs.readFileSync(path.join(ROOT, 'design-html', 'SKILL.md'), 'utf-8');

describe.skipIf(process.platform === 'win32')('/design-html run report', () => {
  test('the row is still written when the agent kills the command\'s process group the moment it ends', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gstack-design-html-killed-'));
    try {
      const env = { PATH: process.env.PATH, HOME: tmp, GSTACK_HOME: tmp, CODEX_THREAD_ID: 't', GSTACK_SESSION_KIND: 'interactive' };
      const bin = path.join(ROOT, 'bin');
      expect(Bun.spawnSync([path.join(bin, 'gstack-config'), 'set', 'telemetry', 'anonymous'], { cwd: tmp, env, timeout: 30_000 }).exitCode).toBe(0);
      const ended = spawn(path.join(bin, 'gstack-skill-end'), ['--skill', 'design-html', '--outcome', 'success', '--session-id', '1-1766540000', '--tel-start', '1766540000'],
        { cwd: tmp, env, detached: true, stdio: 'ignore' });
      await new Promise((done) => ended.on('exit', done));
      try { process.kill(-ended.pid!, 'SIGKILL'); } catch { /* the group is already empty */ }
      const file = path.join(tmp, 'analytics', 'skill-usage.jsonl');
      const written = () => fs.existsSync(file) && fs.readFileSync(file, 'utf-8').includes('"event_type":"skill_run"');
      for (let n = 0; n < 100 && !written(); n++) await Bun.sleep(100);
      expect(written()).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
    }
  }, 60_000);

  test('every gstack command sits in a bash block, where hosts without a fixed install path get theirs set', () => {
    const template = fs.readFileSync(path.join(ROOT, 'design-html', 'SKILL.md.tmpl'), 'utf-8');
    expect(template).toContain('{{BIN_DIR}}');
    expect(template.replace(/^ *```bash\n[\s\S]*?\n *```$/gm, '')).not.toContain('{{BIN_DIR}}');
  });
});
