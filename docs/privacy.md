# Privacy & Telemetry

gstack has no remote telemetry. It never uploads how you use it: the Supabase
telemetry backend, the upload client (`gstack-telemetry-sync`), the community
dashboards and the first-run consent prompt are gone. Two kinds of network
traffic remain, and each has its own switch.

**Local usage log (opt-in, default off).** `gstack-config set telemetry
anonymous` (or `community`; the two now behave the same) logs each skill run to
`~/.gstack/analytics/skill-usage.jsonl` under your state root (see
[docs/state-root.md](state-root.md)), with the repo name and branch, so
`gstack-analytics` and `/retro` can show your own dashboard. The file never
leaves your machine unless you copy it somewhere. With the setting off (the
default), gstack logs no usage analytics at all.

**Update check (on by default).** Every interactive
skill start runs `gstack-update-check`. When its cache is stale (60 minutes after an
up-to-date result, 12 hours while an upgrade is pending, 10 minutes after a
failure) it asks GitHub for the latest version: a `git ls-remote` of
`github.com/garrytan/gstack`, a GET of the `VERSION` file from
`raw.githubusercontent.com` and, when that version equals yours but `main` has
moved past your checkout, a GET of `api.github.com`'s compare endpoint for the
two commit SHAs. GitHub sees your IP address; nothing about you or your code is
sent. Turn the check off with
`gstack-config set update_check false`. `/gstack-upgrade` still asks GitHub for
the newest version when you run it.

**Outside reviews (on by default; the first one prints a notice).** Plan
reviews, `/autoplan --full`, `/review` and `/gstack-ship` adversarial passes, `/gstack-ship`'s design
check and `/design-consultation` can
ask a second model for an independent review: Codex under Claude Code, Claude
Code under Codex. That sends the review prompt and the relevant code, diff or
plan to that provider, using your own Codex or Claude Code login. The first
send on a machine says which provider and which account. Turn it off with
`gstack-config set codex_reviews disabled`; the binaries that send then refuse
(`not_run`, `consent_missing`) and start nothing, and an unreadable config
counts as disabled. `/codex` and `/claude-code` still run when you ask for
them by name.

**Local state that is not telemetry.** gstack keeps a few local files whatever
your telemetry setting. They are functional state, not usage logs, and the
files are never sent:

- **Session markers:** `~/.gstack/sessions/<pid>`, one file per live agent
  session, touched at skill start and deleted after 120 idle minutes. With
  the local usage log on it holds that session's random `harness_session_id`.
  The count lets skills notice several sessions on one machine.
- **Project timeline:** `~/.gstack/projects/<repo>/timeline.jsonl` records skill
  starts and finishes with the branch name, for `/context-restore` and `/retro`.
  It leaves the machine only if you turn on `artifacts_sync_mode full`
  ([docs/gbrain-sync.md](gbrain-sync.md)).

**Every off-machine send is receipted.** Any gstack-initiated network send
writes a hash-chained, tamper-evident receipt to
`~/.gstack/security/egress.jsonl` before the send; sensitive sinks refuse to
send at all if the receipt can't be written. Audit with `gstack-egress list`,
verify the chain with `gstack-egress verify` (exit 3 on tamper), and see the
standing consent settings with `gstack-egress grants`. The ledger records
attempted sends so accidents are auditable; it's an audit trail, not a network
firewall.

**Optional third-party bridges are off by default and receipted too.** The one
that exists today, the [Memorable recall bridge](memorable-workflow-memory.md),
hands your prompt to a locally installed vendor binary only after you run
`gstack-memorable enable`; every hand-off writes a receipt first, the consent
shows up in `gstack-egress grants`, and what the vendor then sends is
documented as the vendor's claim.
