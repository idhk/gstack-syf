#!/usr/bin/env bash
# Run via test/idhk-local-telemetry.test.ts, which owns the empty scratch directory.
set -euo pipefail
trap 'echo "IDHK check failed at line $LINENO" >&2' ERR
root=$(cd "$(dirname "$0")/../.." && pwd)
bin="$root/bin"
cd "${1:?provide an empty scratch directory}"
mkdir home shim
export HOME="$PWD/home" TMPDIR="$PWD" PATH="$PWD/shim:$PATH"
export GSTACK_DIR="$root" GSTACK_HOME="$HOME/.gstack" GSTACK_SESSION_KIND=interactive
export GSTACK_LEASE_DIR="$PWD/leases" GSTACK_TEST_BLOCK_LIVE_TELEMETRY=1
export GSTACK_REMOTE_URL=https://version.fixture.invalid/VERSION
export GSTACK_SUPABASE_URL=https://collector.fixture.invalid GSTACK_SUPABASE_ANON_KEY=fixture
export CALLS="$PWD/calls"
unset GSTACK_TELEMETRY_POLICY DO_NOT_TRACK GSTACK_STATE_DIR GSTACK_STATE_ROOT CLAUDE_PLUGIN_DATA
unset GSTACK_CAPY GSTACK_TEST_LEGACY_ROOT GSTACK_LAB_ACTIVE GSTACK_DRY_RUN
cat >shim/curl <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$CALLS"
case "$*" in *version.fixture.invalid/VERSION*) cat "$GSTACK_DIR/VERSION" ;; *) exit 1 ;; esac
SH
chmod +x shim/curl
: > "$CALLS"

# A clean machine must never get the default-on install path.
. "$bin/gstack-state-root.sh"
. "$bin/gstack-telemetry-default.sh"
gstack_teldef_look "$PWD"
[ "$_GSTACK_TELDEF_NEW" = 0 ]
gstack_teldef_finish "$PWD"
[ ! -e "$GSTACK_HOME/config.yaml" ]
log="$GSTACK_HOME/analytics/skill-usage.jsonl"
"$bin/gstack-telemetry-log" --skill quiet
[ ! -s "$log" ]

mkdir -p "$GSTACK_HOME/analytics"
printf 'telemetry: community\nupdate_check: false\n' > "$GSTACK_HOME/config.yaml"
"$bin/gstack-skill-start" --skill qa > cold
grep -q 'GSTACK_INSTRUCTION_BEGIN: lake-intro' cold
if grep -Eq 'GSTACK_INSTRUCTION_BEGIN: (telemetry|proactive)-prompt' cold; then exit 1; fi
touch "$GSTACK_HOME/.completeness-intro-seen"
echo stale-notice > "$GSTACK_HOME/.telemetry-notice"
"$bin/gstack-skill-start" --skill qa > start
grep -q 'GSTACK_INSTRUCTION_BEGIN: proactive-prompt' start
if grep -Eq 'telemetry-(prompt|notice)|stale-notice' start; then exit 1; fi
"$bin/gstack-telemetry-sync" --seen
[ -f "$GSTACK_HOME/.telemetry-notice" ]
mv "$GSTACK_HOME/.telemetry-notice" saved-notice
GSTACK_TELEMETRY_POLICY=upstream "$bin/gstack-skill-start" --skill qa > upstream-start
grep -q 'GSTACK_INSTRUCTION_BEGIN: telemetry-prompt' upstream-start

echo 'telemetry: community' > "$GSTACK_HOME/config.yaml"
echo 'telemetry_capy: anonymous' > prefs
tier="$bin/gstack-telemetry-tier"
[ "$("$tier")" = community ]
[ "$("$tier" --send)" = off ]
[ "$(GSTACK_TELEMETRY_POLICY=typo "$tier" --send)" = off ]
[ "$(GSTACK_CAPY=1 GSTACK_PREFERENCES_FILE="$PWD/prefs" "$tier" --send)" = off ]
echo '{"skill":"stale","session_id":"old","ts":"2026-01-01","gstack_version":"1"}' > "$GSTACK_HOME/analytics/.pending-old"
"$bin/gstack-telemetry-log" --skill localprobe --outcome success --session-id probe
DO_NOT_TRACK=1 "$bin/gstack-telemetry-log" --skill refused
[ ! -e "$GSTACK_HOME/installation-id" ]
"$bin/gstack-analytics" all > report
grep -q localprobe report
bun --no-env-file -e '
const rows = require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n").map(s => JSON.parse(s));
for (const skill of ["localprobe","stale"]) {
  if (!rows.some(r => r.skill === skill && r.local_only && !r.installation_id)) throw Error(skill);
}
if (rows.some(r => r.skill === "refused")) throw Error("DO_NOT_TRACK");
' "$log"

# Include a pre-existing, uploadable row. Wait for background transports via fd 9.
echo '{"v":1,"skill":"legacyprobe","event_type":"skill_run"}' >> "$log"
{
  "$bin/gstack-telemetry-sync"
  "$bin/gstack-telemetry-sync" --show > preview
  "$bin/gstack-community-dashboard" > dashboard
  "$bin/gstack-update-check" --force
} 9>&1 | cat
grep -q 'nothing is sent' preview
grep -q 'gstack-analytics' dashboard
grep -q 'version.fixture.invalid/VERSION' "$CALLS"
if grep -Eq 'collector.fixture.invalid|POST' "$CALLS"; then exit 1; fi
[ ! -e "$GSTACK_HOME/analytics/.last-sync-line" ]
bun --no-env-file "$bin/gstack-egress" grants --json > grants
grep -q '"brain-sync"' grants
if grep -q '"telemetry"' grants; then exit 1; fi

# With the same stub transport, a separate upstream session cannot
# accidentally queue the newly marked logs together with old upstream data.
export GSTACK_TELEMETRY_POLICY=upstream
[ "$("$tier" --send)" = community ]
"$bin/gstack-telemetry-sync" --show > upstream
grep -q legacyprobe upstream
if grep -Eq 'localprobe|stale' upstream; then exit 1; fi
bun --no-env-file "$bin/gstack-egress" grants --json > upstream-grants
grep -q '"telemetry"' upstream-grants
[ "$(DO_NOT_TRACK=1 "$tier" --send)" = off ]
# Positive control: the same fake collector must observe an upstream attempt.
"$bin/gstack-telemetry-sync"
grep -q 'collector.fixture.invalid/functions/v1/telemetry-ingest' "$CALLS"
echo "IDHK local-only and upstream controls passed."
