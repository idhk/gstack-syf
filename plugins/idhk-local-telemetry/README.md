# IDHK local-only telemetry

This fork carries the privacy change from [#1](https://github.com/idhk/gstack-syf/pull/1)
as a process-level policy. Run `./setup` from **this fork** to install or
refresh a host. The policy travels with the fork's `bin/` directory.
An upstream install or an older copy does not inherit this protection.

## Choose the policy

| Environment for the host or command | Effect |
| --- | --- |
| Unset, `local`, or any unknown value | IDHK mode. No usage uploads, install pings, community dashboard requests, usage prompts or telemetry egress grant. |
| `GSTACK_TELEMETRY_POLICY=upstream` | Use upstream defaults, consent, tiers and transport. A saved tier may permit an immediate upload. |

Start the host with `GSTACK_TELEMETRY_POLICY=local` to enforce local mode
or `GSTACK_TELEMETRY_POLICY=upstream` to disable it. Remove the variable
and restart the host to return to the default. Switching modes does not
edit global settings or delete an existing log.

A fresh setup leaves usage logging off. In IDHK mode,
`bin/gstack-config set telemetry anonymous` enables local analytics and
`bin/gstack-config set telemetry off` turns it off. A saved community
tier also works locally without creating a device ID. Capy's preference can
enable local logging. Do Not Track still takes precedence. Read the local
history with `bin/gstack-analytics all` or `/retro`.

**Before enabling upstream mode**, use a fresh state directory if existing
history must remain private. Older records, including those from the original
fork, may be eligible for upload. The policy leaves them untouched.
New IDHK logger rows start with `{"local_only":true,` so the upstream queue,
which accepts only rows starting with `{"v":1,`, skips them.

## Verify without uploading

Run these commands from the fork root in Bash.

```bash
GSTACK_TELEMETRY_POLICY=local bin/gstack-telemetry-tier --send
GSTACK_TELEMETRY_POLICY=local bin/gstack-telemetry-sync --show
GSTACK_TELEMETRY_POLICY=upstream bin/gstack-telemetry-tier --send
bun test test/idhk-local-telemetry.test.ts
```

The first command prints `off`. The second says nothing is sent.
The third reads the upstream effective tier without syncing. The test uses
a temporary home, a curl stub and fixture URLs. It exercises setup detection,
skill prompts, stale and normal records, Capy, Do Not Track, grants, version
checks and a mixed-log upstream preview.

## Scope and maintenance

The shared Bash state helper and the CLI entry points enforce the policy.
The version check still contacts GitHub unless disabled with
`bin/gstack-config set update_check false`. External reviews, user-configured
sync, local browser diagnostics and unrelated Supabase features keep their
own controls. The upstream backend source, endpoint configuration and tests
stay in the tree. This policy does not deploy them or control other programs
reading the same state directory.

For the sync replacing [#2](https://github.com/idhk/gstack-syf/pull/2),
the merge commit retains both parents with the upstream tree. Review the
following commit for the complete fork delta. On future syncs, check new
network clients and run the mixed-log test before release.
