<!-- BEGIN ALETHE ORCHESTRATION -->
## Multi-agent orchestration (alethe): how we work

This project uses the `alethe` skill (`.claude/skills/alethe`) with **passive mode on**. The main session (Opus) is the **lead**: it plans, decides, integrates and validates. Delegate without waiting for a user command, and say in one line when you do.

Before the first alethe command, read `~/.config/alethe/RECIPE.md` (Windows: `%APPDATA%\Alethe\RECIPE.md`): exact commands, flags and brief rules.

### Who does what (profile `base`: more tokens, zero quality loss)
| Work | Who |
|---|---|
| Planning, design decisions, integration, final validation | lead (Opus) |
| Reading/sweeping lots of code, mapping, research (read-only) | agy Gemini Flash (uses Google quota; file-read tools only, no shell). If the unit needs shell: subagent `scout` (haiku) |
| Implementing an already planned unit | Sonnet (default). Opus when the unit is `deep` or `risky` (playbook rules decide) |
| Independent diff review (bug hunting) | agy Claude Opus (or Codex). Final validation is the lead's |
| Mechanical edit with an automatic check (rename, boilerplate, i18n, docs, test scaffolding) | opencode `9router/free` (free, via `opencode-safe`), always in an isolated worktree. If the check fails, escalate to Sonnet |
| Small, coupled or ambiguous task | the lead does it directly; delegating would cost more |

Secrets **never** leave the machine: `.env*`, keys (`*.pem`, `*.key`), credentials/service-account JSON. Never put them in `seedPaths`, never quote or copy them into a brief.
The free worker runs inside a kernel sandbox (`~/.local/bin/opencode-safe`) that blocks reading those files even if the model tries.
`risky` units (auth, payments, migrations, state machines) do not go to the free worker for **quality** reasons: Sonnet/Opus with `review-gate`.

### Depth of verification (escalate by risk, not by file count)
| Level | When | What |
|---|---|---|
| Light | text, layout, localized bug | the lead edits and runs the check |
| Standard | one module | builder or lead, tests, one review of the diff |
| Full | migration, schema, auth, money, public contract, more than one repo | written plan; separate review lenses for correctness, security/data and requirements; after fixes, re-review only the delta. If the same blocker survives three rounds, stop and ask the user |

A regression test must fail when the fix is removed. A check that could not run is reported as not verified.

{{WORKFLOW_SECTION}}
- Worker briefs point to files (spec/plan/tasks, this CLAUDE.md) instead of copying content. Every brief includes this file's non-negotiable rules and the check command.
- Query graphify before grep or broad reading, and tell scouts to do the same. RTK is automatic. caveman applies only to replies to the user: briefs, code and commits stay in normal prose.

### Gates (checks that accept a worker's output)
{{GATES}}

### Natural parallel units
{{UNITS}}

### Rules
- More than 2 parallel workers, or an expensive unit: show the `dry-run` and wait for an ok.
- Workers never commit or push; the lead integrates. Commit/push only when the user asks.
- If `ALETHE_ORCHESTRATE_WORKER=1`, you are a worker: do not delegate, do only the brief, end with `STATUS:` and `SUMMARY:` lines.
- `.claude/skills/alethe`, `.claude/settings.local.json` and `.alethe/` are local (git exclude) and never go into git.
- Policy and playbooks are global in `~/.config/alethe/`. To switch profile the user says "use savings", "go aggressive" or "use base".
<!-- END ALETHE ORCHESTRATION -->
