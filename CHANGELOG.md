# Changelog

All notable changes are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

### Fixed
- `add-project --local`: a `CLAUDE.md` linked to a file that does not exist yet no longer leaves that file visible to git, and a symlinked `.claude` or `.claude/skills` is skipped with the real reason.
- `add-project --refresh` leaves a block alone when its own headings were renamed or repeated, or when it has a heading of yours outside Gates and Natural parallel units, and says which one, instead of duplicating rules or dropping text.
- Curator: knows the current NVIDIA NIM families (Kimi K3, Qwen 4, Nemotron 3.5, Step 5 and others), no longer drops `30b-a3b` names as small models, and probes the rest of the catalogue when no known family passes. `doctor` reports a `free` combo with no healthy model.

## [1.4.0] - 2026-12-24

### Added
- `add-project --local` for shared repositories: everything the command creates or changes is excluded through `.git/info/exclude`, and a tracked `CLAUDE.md`/`AGENTS.md` is left alone (the block goes to `CLAUDE.local.md`).
- `agent-model-guard`: project policy `.claude/model-policy.json` (`{"allow_opus_subagents": true}`), and agents whose own definition sets haiku or sonnet no longer need an explicit model.
- alethe command recipe in `<alethe config dir>/RECIPE.md`, and a "depth of verification" table (by risk) in the project block.
- Website in `site/` (Next.js): landing page with an interactive architecture diagram, docs and changelog rendered from this repo, `llms.txt`. It is not part of the npm package, and its own workflow (`.github/workflows/site.yml`) runs only when the site, docs or README change.

### Changed
- **Node 22 is now the minimum** (18 and 20 are past end of life). On an older Node the CLI stops with a clear message; `doctor` (without `--fix`), `uninstall` and `add-project --remove` still run.
- Measured numbers refreshed: full November for RTK, and a first small test for caveman. A test keeps the README and the site in agreement.
- Shorter, condition-based wording in the `builder`/`reviewer`/`scout` agents, the global block ("delegate when it pays") and the project block. An existing global block is not rewritten; project blocks update with `add-project --refresh`.
- `add-project --refresh` keeps the content of the Gates and Natural parallel units sections, and moves text found right after the BEGIN marker above the block instead of dropping it.
- rtk no longer filters `git diff`, `git show` and `gh pr diff` (the filtered diff hides deleted lines).
- Pins: Spec Kit v1.5.1, RTK v1.4.0, caveman v5.1.0, graphify 0.9.132, 9Router 0.6.3. In caveman 5, `ultracave` is its own skill that only the config or the user can turn on; `defaultMode` keeps working.
- CI runs on Node 22 and 24 (Node 20 reached end of life in April 2026); GitHub Actions bumped to `checkout@v7`, `setup-node@v7`, `setup-python@v7`, which run on Node 24.
- Site: Next.js 16.5.3 and updated build tools, with no known vulnerable dependency left. Dependabot now watches `site/` too.

### Fixed
- Site: the home page shows the rules of `agent-model-guard` that deny a subagent again, and mentions `add-project --local`. Source references point to headings and a test checks them.
- `agent-model-guard` let an explicit `model: opus` through for `scout`, `builder` and `reviewer`, and accepted a definition of theirs that sets no model.
- `add-project --remove` keeps text the user wrote right after the BEGIN marker.
- `install --core` overwrote the caveman `defaultMode` when `CAVEMAN_MODE` was unset, and a caveman config file alone counted as an install.
- `add-project` could write wrong `.git/info/exclude` paths when the project path went through a symlink.
- Backups: the first copy of a file in a run is kept (a second backup used to overwrite the original), and symlinked files are copied by content.
- `setup --yes` works on a machine without a projects folder; the token-savers preset no longer fails when wiring projects.
- Projects removed with `add-project --remove` or unchecked in the wizard are no longer wired again by Update / repair.
- Read-only commands such as `doctor` no longer create `stack.env`.
- Declining the combo alert removes its existing job, and adoption no longer offers to replace a job whose component is disabled.
- A systemd unit that could not be disabled is kept instead of being reported as replaced.
- OpenCode receives the 9Router API key.
- Windows: the unsandboxed free worker now needs an explicit yes (`allow_unsandboxed` in `ADS_ANSWERS`). A pending Telegram sender is only allowed after confirmation (`telegram_allow`).
- Digest: prompts that start with a code block are kept, and `package@version` is no longer masked as an e-mail. Curator: works on Python 3.10, and models not probed within the time budget keep their place.
- The wizard keeps a saved summary language, and prompts no longer pile up exit listeners.

## [1.3.2] - 2026-11-15

### Fixed
- Hermes routines failed with `HTTP 422: input rejected by content safety screening` on some NVIDIA NIM models (for example `minimax-m3.1-flash`). NVIDIA returns that error for any `reasoning_effort` field, and Hermes sends `medium` to custom endpoints by default. `install --hermes` now keeps the field off the wire (`agent.reasoning_effort` unset, `model_overrides.custom.free.supports_reasoning false`).
- A hung free model held a Hermes routine for 47 minutes: a local endpoint gets a 1800 s timeout and no stale-call detector. `install --hermes` sets `providers.custom.request_timeout_seconds 180`, `stale_timeout_seconds 240` and `agent.api_max_retries 1`.
- Curator: urllib's timeout applies to each socket read, so a server that sends bytes slowly kept a run going for 6 hours. Each call now has a hard deadline (SIGALRM, not on Windows), and the whole run has an 11-minute budget.
- Combo alert missed combo changes: `ranAt` recorded when the curator started, so a slow run looked stale as soon as it was written, and the alert ran only 5 minutes after the curator (with no carry into the next hour, so a 07:58 curator got a 07:03 alert). `ranAt` is now when the result is written (`startedAt` keeps the start), and the alert runs at least 15 minutes after the curator (the latest curator minute sets it when they differ).
- Combo alert prompt: the final combo lists only the models in `after`; the model used to list every probe that answered, including ones over the latency limit.

### Security
- 9Router binds `0.0.0.0` by default, which exposes its API and web UI to the local network. The autostart (launchd, systemd, Task Scheduler) now passes `--host 127.0.0.1`.

## [1.3.1] - 2026-11-12

### Fixed
- `doctor` reported caveman as missing when it was installed as a skill copy (`~/.claude/skills/caveman`, `~/.agents/skills/caveman`) or as a plugin without `~/.config/caveman/config.json`; the installer no longer adds the plugin next to an existing skill copy.

### Security
- Daily digest: text pasted into Claude Code prompts (`<pasted_content>` blocks, code fences, JSON dumps) no longer reaches the dev diary, and e-mails, CPF/CNPJ and phone numbers are masked in every section, so query results and customer data are not sent to the summary model or the chat.

## [1.3.0] - 2026-11-12

### Added
- `adopt`: finds a setup you already run by hand (scheduled curator, digest collector, 9Router autostart on launchd/crontab/systemd/Task Scheduler; Hermes digest and combo-alert jobs; an orchestration section in `~/.claude/CLAUDE.md`) that would run twice next to the stack's. For each one: **replace** (backed up, then disabled; Hermes jobs are renamed so history stays) or **keep** (the stack skips its own copy, `KEEP_EXISTING`). The wizard runs it before installing.
- `doctor --fix`: re-runs only the phases that own a failing check, recreates the 9Router `free` combo, then checks again. doctor now follows what you enabled (disabled components show as such) and checks the CLAUDE.md block, caveman, Spec Kit, graphify, 9Router health, provider, combo and the schedules.
- "Update available" notice (cached daily, 1.5 s budget, silent offline, `NO_UPDATE_NOTIFIER=1`).
- Wizard test in a real pseudo-terminal (arrows, space, typing, Ctrl+U) in CI on macOS and Linux.
- `scripts/model-curator/models.json`: one model ranking shared by the curator and the wizard.

### Security
- Third-party tools are pinned (`config/versions.json`): Spec Kit tag, RTK tag, caveman marketplace tag, graphify and 9Router versions. `PIN_<NAME>` overrides locally. A weekly workflow proposes bumps (releases at least 3 days old, tests run first); Dependabot updates GitHub Actions.

## [1.2.0] - 2026-11-12

### Added
- **Setup wizard**: `npx agentic-dev-stack` asks a few questions (arrow keys, like `create-next-app`) and installs and configures everything. English and Portuguese. Re-running it opens pre-filled with Update / repair, Change settings, Wire more projects, New project, doctor and Uninstall. Nothing is written until you confirm.
- 9Router configured through its local API: NVIDIA provider, `free` combo seeded with the best current models, API key, OpenCode wiring, new dashboard password; then the curator runs once.
- caveman (plugin + default intensity), Spec Kit and graphify are installed automatically (uv is installed when missing).
- Hermes: bot tokens are verified, the Discord invite link is generated, the Telegram user ID is auto-detected; digest time, sections and language are configurable, and routines are updated (not duplicated) on re-runs.
- `npx agentic-dev-stack new <name>`: new project with an optional framework (Next.js, Vite, Astro, Python/uv), `git init`, optional Spec Kit, already wired.
- Non-interactive setup: `setup --yes` or `ADS_ANSWERS=answers.json`.
- Release workflow can be re-run for an existing tag (`gh workflow run release.yml -f tag=vX.Y.Z`).

### Fixed
- Test mode (fake `ADS_HOME`) no longer touches real system services (launchd/crontab/Task Scheduler, Hermes, 9Router autostart).

## [1.1.0] - 2026-11-11

### Added
- `add-project --refresh`: regenerates only the orchestration block (re-detects gates, units and Spec Kit). Wire a project the day you create the folder, refresh after scaffolding.
- `add-project --remove`: unwires a project (block, alethe link, hooks, git-exclude lines). Files that only held our block are deleted; your content stays.
- `uninstall [--dry-run] [--purge]`: removes only what the installer created or appended, keeps edited subagents, backs up every edited file, and lists how to remove third-party tools.
- Release workflow: pushing a `v*` tag tests, publishes to npm with provenance (trusted publishing, no token) and creates the GitHub release.
- Community files: CONTRIBUTING, SECURITY (private reporting), CODE_OF_CONDUCT, issue and PR templates.
- Demo GIF and measured token savings in the README.

### Changed
- Backups keep the original path structure, so two `CLAUDE.md` files never overwrite each other's backup.

## [1.0.0] - 2026-11-11

### Added
- Cross-platform zero-dependency CLI (`npx agentic-dev-stack`): `install` (core, workers, free-models, extras, hermes), `add-project`, `configure-alethe`, `doctor`.
- `agent-model-guard` hook (Node) that denies Opus-bound subagents; default subagent model Sonnet.
- alethe install pinned to an audited commit, with a generated profile (agy scouts and reviews, Sonnet/Opus build, sandboxed free worker).
- `opencode-safe`: kernel sandbox for the free worker (`sandbox-exec` on macOS, bubblewrap on Linux).
- 9Router autostart and a free-model curator that rewrites the combo 3×/day.
- Hermes Agent hardening, daily digest collector and routines (Discord/Telegram).
- Smart vibe coding guide and 10 docs in English and Portuguese, dark Excalidraw diagrams, CLAUDE.md/AGENTS.md starter templates.
- CI on Ubuntu, macOS and Windows (Node 20 and 22).

[Unreleased]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.3.2...v1.4.0
[1.3.2]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Gildaciolopes/agentic-dev-stack/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Gildaciolopes/agentic-dev-stack/releases/tag/v1.0.0
