/** The usage-log fields (docs/privacy.md) as the client writes them locally:
 * fixed lists, a random per-agent-session id, and a source label an explicit
 * setting always wins. Network is stubbed; nothing leaves the box. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(import.meta.dir, '..');
const BIN = path.join(ROOT, 'bin');
let tmp: string;

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...process.env as Record<string, string>,
    HOME: path.join(tmp, 'home'), GSTACK_HOME: tmp, GSTACK_STATE_ROOT: tmp, GSTACK_STATE_DIR: tmp,
    GSTACK_DIR: ROOT, GSTACK_SESSION_KIND: 'interactive',
    CI: '', GSTACK_TELEMETRY_SOURCE: '', EVALS_RUN_ID: '', GSTACK_EVAL_DIR: '',
    GSTACK_ACTIVE_HOST: '', CLAUDECODE: '', CODEX_THREAD_ID: '', CODEX_SANDBOX: '', GSTACK_MODEL: '', ANTHROPIC_MODEL: '',
    PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`,
    ...extra,
  };
}
function run(bin: string, args: string[], extra: Record<string, string> = {}) {
  const r = spawnSync(path.join(BIN, bin), args, { cwd: tmp, env: env(extra), encoding: 'utf-8', timeout: 20_000 });
  expect(r.status).toBe(0);
  return r.stdout;
}
function events(): any[] {
  const f = path.join(tmp, 'analytics', 'skill-usage.jsonl');
  const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf-8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return lines.filter(e => e.v === 1);
}
async function eventually(n: number): Promise<any[]> {
  for (let i = 0; i < 50 && events().length < n; i++) await Bun.sleep(100);
  return events();
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gstack-nexttel-'));
  fs.mkdirSync(path.join(tmp, 'home'));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin', 'curl'), '#!/bin/sh\nprintf 200\n', { mode: 0o755 });
  run('gstack-config', ['set', 'telemetry', 'anonymous']);
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe.skipIf(process.platform === 'win32')('gstack-telemetry-log next fields', () => {
  test('fixed-list fields pass through, off-list values become unknown, absent ones null', () => {
    run('gstack-telemetry-log', ['--skill', 'qa', '--outcome', 'success', '--host', 'codex', '--model-family', 'gpt',
      '--invoked', 'model', '--exit-reason', 'rm -rf /', '--checks', 'passed', '--routing', 'block']);
    const [e] = events();
    expect([e.host, e.model_family, e.invoked, e.exit_reason, e.checks, e.routing]).toEqual(['codex', 'gpt', 'model', 'unknown', 'passed', 'block']);
    expect([e.harness_session_id, e.from_version, e.upgrade_error]).toEqual([null, null, null]);
  });

  test('the session id must be 16 hex and from_version a version, or they are dropped', () => {
    run('gstack-telemetry-log', ['--event-type', 'upgrade_completed', '--outcome', 'error', '--harness-session', '0123456789abcdef',
      '--from-version', '1.2.3.4', '--upgrade-error', 'busy']);
    run('gstack-telemetry-log', ['--outcome', 'success', '--harness-session', 'not-a-session-id', '--from-version', '1.2; DROP']);
    const [a, b] = events();
    expect([a.harness_session_id, a.from_version, a.upgrade_error]).toEqual(['0123456789abcdef', '1.2.3.4', 'busy']);
    expect([b.harness_session_id, b.from_version]).toEqual([null, null]);
  });

  test('source: flag > GSTACK_TELEMETRY_SOURCE > eval run > CI > Capy > live, so CI never relabels a test row', () => {
    run('gstack-telemetry-log', ['--outcome', 'success', '--source', 'test'], { CI: 'true', EVALS_RUN_ID: 'r1' });
    run('gstack-telemetry-log', ['--outcome', 'success'], { CI: 'true', GSTACK_TELEMETRY_SOURCE: 'test' });
    run('gstack-telemetry-log', ['--outcome', 'success'], { CI: 'true', EVALS_RUN_ID: 'r1', GSTACK_CAPY: '1' });
    run('gstack-telemetry-log', ['--outcome', 'success'], { CI: 'true', GSTACK_CAPY: '1' });
    run('gstack-telemetry-log', ['--outcome', 'success'], { GSTACK_CAPY: '1' });
    run('gstack-telemetry-log', ['--outcome', 'success']);
    expect(events().map(e => e.source)).toEqual(['test', 'test', 'eval', 'ci', 'capy', 'live']);
  });
});

describe.skipIf(process.platform === 'win32')('gstack-skill-end next fields', () => {
  test('one random id per harness process, kept in its sessions marker without adding a session', async () => {
    fs.mkdirSync(path.join(tmp, 'sessions'));
    const marker = path.join(tmp, 'sessions', '4242');
    fs.writeFileSync(marker, '');
    const args = ['--skill', 'qa', '--outcome', 'success', '--session-id', '4242-1700000000-1', '--tel-start', '1700000000',
      '--exit-reason', 'completed', '--invoked', 'user', '--model-family', 'claude_opus', '--checks', 'not_run'];
    run('gstack-skill-end', args, { CLAUDECODE: '1' });
    run('gstack-skill-end', args, { CLAUDECODE: '1' });
    const [a, b] = await eventually(2);
    expect(a.harness_session_id).toMatch(/^[0-9a-f]{16}$/);
    expect(b.harness_session_id).toBe(a.harness_session_id);
    expect(fs.readFileSync(marker, 'utf-8')).toBe(a.harness_session_id);
    expect(fs.readdirSync(path.join(tmp, 'sessions'))).toEqual(['4242']);
    expect([a.host, a.exit_reason, a.invoked, a.model_family, a.checks, a.routing]).toEqual(['claude_code', 'completed', 'user', 'claude_opus', 'not_run', 'none']);
  });

  test('under a shared harness (capy-server) every session has one pid, so no session id is sent', async () => {
    fs.copyFileSync('/bin/sleep', path.join(tmp, 'capy-server'));
    fs.chmodSync(path.join(tmp, 'capy-server'), 0o755);
    const harness = spawn(path.join(tmp, 'capy-server'), ['30'], { stdio: 'ignore' });
    try {
      fs.mkdirSync(path.join(tmp, 'sessions'));
      fs.writeFileSync(path.join(tmp, 'sessions', String(harness.pid)), '');
      run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', `${harness.pid}-1700000000-1`, '--tel-start', '1700000000']);
      const [e] = await eventually(1);
      expect(e.harness_session_id).toBeNull();
      expect(fs.readFileSync(path.join(tmp, 'sessions', String(harness.pid)), 'utf-8')).toBe('');
    } finally { harness.kill('SIGKILL'); }
  });

  test('a recycled pid with a stale marker gets a new session id, never the old one', async () => {
    fs.appendFileSync(path.join(tmp, 'config.yaml'), 'update_check: false\n');
    fs.mkdirSync(path.join(tmp, 'sessions'));
    const marker = path.join(tmp, 'sessions', '4343');
    fs.writeFileSync(marker, 'aaaaaaaaaaaaaaaa');
    const threeHoursAgo = new Date(Date.now() - 3 * 3600_000);
    fs.utimesSync(marker, threeHoursAgo, threeHoursAgo);
    run('gstack-skill-start', ['--skill', 'qa', '--parent-pid', '4343']);
    expect(fs.readFileSync(marker, 'utf-8')).toBe('');
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '4343-1700000000-1', '--tel-start', '1700000000'], { CLAUDECODE: '1' });
    const [e] = await eventually(1);
    expect(e.harness_session_id).toMatch(/^[0-9a-f]{16}$/);
    expect(e.harness_session_id).not.toBe('aaaaaaaaaaaaaaaa');
  }, 30_000);

  test('an error run sends its exit reason as error_class, from the same fixed list; other runs and reasons send none', async () => {
    const end = (outcome: string, reason: string) => run('gstack-skill-end', ['--skill', 'qa', '--outcome', outcome, '--session-id', '99-1', '--exit-reason', reason]);
    end('error', 'test_failed'); end('error', 'made_up'); end('error', 'completed'); end('success', 'tool_error');
    const rows = await eventually(4);
    expect(rows.map(e => e.error_class)).toEqual(['test_failed', null, null, null]);
  });

  test('an unknown start time sends a null duration, not 0', async () => {
    const out = run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-1']);
    expect(out).toContain('duration_s=unknown');
    const [e] = await eventually(1);
    expect(e.duration_s).toBeNull();
  });

  test('omitted --exit-reason defaults to completed only for outcome=success and never guesses on error or abort', async () => {
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-1']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'error', '--session-id', '99-2']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'abort', '--session-id', '99-3']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-4', '--exit-reason', 'user_stopped']);
    const byId = new Map((await eventually(4)).map(e => [e.session_id, e]));
    expect(['99-1', '99-2', '99-3', '99-4'].map(id => byId.get(id)?.exit_reason)).toEqual(['completed', null, null, 'user_stopped']);
  });

  test('model_family falls back to GSTACK_MODEL/ANTHROPIC_MODEL when omitted and normalizes model ids without accepting arbitrary text', async () => {
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-10']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-11'], { GSTACK_MODEL: 'anthropic/claude-opus-5-5' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-12'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'claude-sonnet-5-5[1m]' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-13', '--model-family', 'google/gemini-4-neon']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-14', '--model-family', 'openai/gpt-6.2-astra']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-15', '--model-family', 'claude-fable-5-2']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-16', '--model-family', 'rm -rf /claude-opus']);
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-17', '--checks', 'none']);
    const byId = new Map((await eventually(8)).map(e => [e.session_id, e]));
    expect(['99-10', '99-11', '99-12', '99-13', '99-14', '99-15', '99-16'].map(id => byId.get(id)?.model_family))
      .toEqual([null, 'claude_opus', 'claude_sonnet', 'gemini', 'gpt', 'claude_other', 'unknown']);
    expect(byId.get('99-17')?.checks).toBe('not_run');
  });

  test('Bedrock and version-first Claude IDs normalize accurately, ANTHROPIC_MODEL only applies on Claude host, and unexpanded placeholders normalize across both sinks', async () => {
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-20'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-21'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'anthropic.claude-opus-5-5-v1:0' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-22'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'claude-3-5-sonnet-20241022' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-23'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'claude-3-opus-20240229' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-24'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'claude-3-5-haiku-20241022' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-25', '--error-message', 'E', '--failed-step', 'S', '--exit-reason', 'R', '--invoked', 'I', '--model-family', 'F', '--checks', 'C', '--used-browse', 'YN'], { GSTACK_MODEL: 'openrouter/anthropic/claude-opus-5-5' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-26'], { CODEX_THREAD_ID: 't1', ANTHROPIC_MODEL: 'claude-opus-5-5' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-27'], { CLAUDECODE: '1', CODEX_THREAD_ID: 't1', ANTHROPIC_MODEL: 'claude-opus-5-5' });
    run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-28', '--error-message', 'ERROR_MESSAGE', '--failed-step', 'FAILED_STEP'], { CLAUDECODE: '1', ANTHROPIC_MODEL: 'claude-3-5-sonnet@20240620' });
    const byId = new Map((await eventually(9)).map(e => [e.session_id, e]));
    expect(['99-20', '99-21', '99-22', '99-23', '99-24', '99-28'].map(id => byId.get(id)?.model_family))
      .toEqual(['claude_sonnet', 'claude_opus', 'claude_sonnet', 'claude_opus', 'claude_haiku', 'claude_sonnet']);
    expect(byId.get('99-25')).toMatchObject({ exit_reason: 'completed', invoked: null, model_family: 'claude_opus', checks: null, used_browse: false });
    expect(byId.get('99-26')?.model_family).toBeNull();
    expect(byId.get('99-27')?.model_family).toBeNull();
    for (const id of ['99-25', '99-28']) {
      expect(byId.get(id)).not.toHaveProperty('error_message');
      expect(byId.get(id)).not.toHaveProperty('failed_step');
    }
    const rawLines = fs.readFileSync(path.join(tmp, 'analytics', 'skill-usage.jsonl'), 'utf-8').trim().split('\n').map(l => JSON.parse(l));
    const local25 = rawLines.find(l => !l.v && l.session === '99-25');
    expect(local25?.browse).toBe('no');
  });

  test('missing flag values at end-of-command or before another flag neither hang nor swallow the next flag', async () => {
    const recentStart = String(Math.floor(Date.now() / 1000) - 42);
    const out1 = run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '99-30', '--tel-start', recentStart, '--used-browse', 'no', '--checks']);
    expect(out1).toContain('SKILL_END: recorded outcome=success');
    const out2 = run('gstack-skill-end', ['--skill', 'qa', '--outcome', 'success', '--session-id', '--tel-start', recentStart]);
    expect(out2).toContain('SKILL_END: recorded outcome=success');
    expect(out2).not.toContain('duration_s=unknown');
    const rows = await eventually(2);
    const r30 = rows.find(e => e.session_id === '99-30');
    const rBlank = rows.find(e => e.session_id === '');
    expect(r30?.checks).toBeNull();
    expect(rBlank?.duration_s).toBeGreaterThanOrEqual(40);
    expect(rBlank?.duration_s).toBeLessThan(120);
  });
});
