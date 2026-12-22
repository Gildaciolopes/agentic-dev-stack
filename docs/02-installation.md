# 02. Installation guide (macOS, Linux, Windows)

Estimated time: 20-30 min, most of it spent creating accounts and keys.

The installer is a cross-platform, zero-dependency Node CLI. It is idempotent: running it again does not duplicate anything.

## 0. Prerequisites

| Item | macOS | Linux (Debian/Ubuntu) | Windows |
|---|---|---|---|
| Node.js >= 18 | `brew install node` | `sudo apt install nodejs npm` (or nvm / NodeSource for a recent version) | `winget install OpenJS.NodeJS.LTS` |
| git | `brew install git` | `sudo apt install git` | `winget install Git.Git` |
| Python >= 3.9 (alethe, curator, digest) | `brew install python` | `sudo apt install python3` | `winget install Python.Python.3.12` |
| Claude Code, logged in | `brew install --cask claude-code`, then `claude` | install per the Claude Code docs, then `claude` | install per the Claude Code docs, then `claude` |

A Claude Pro/Max subscription or an API key is required. On Windows, **WSL2 is recommended** (see the Windows section).

## 1. Run the setup wizard (recommended)

```bash
npx agentic-dev-stack
```

It works like `create-next-app`: a few questions with arrow keys, then it installs everything and tells you what is left. Run it again at any time: it opens pre-filled with your answers and offers **Update / repair**, **Change settings**, **Wire more projects**, **Create a new project**, **doctor** and **Uninstall**.

What it asks, and what it automates for you:

| Step | Question | What happens without you |
|---|---|---|
| Language | English or Português | All messages, the project blocks and the Hermes summaries follow it |
| Preset | Recommended / Token savers only / Custom | Custom shows a checklist of every component, with what is already installed marked ✓ |
| caveman | Default intensity (caveman, megacave, ultracave, off) | Installs the Claude Code plugin and writes `~/.config/caveman/config.json` |
| Spec Kit, graphify | (part of the checklist) | Installs `uv` if needed, then `specify-cli` and `graphifyy` + the `/graphify` skill |
| Free models | Your NVIDIA key (hidden), a new 9Router dashboard password, curator frequency | Connects the NVIDIA provider, creates the `free` combo with the best current models, creates the API key, points OpenCode at `9router/free`, runs the curator once |
| Hermes | Discord, Telegram or none; bot token (hidden); your user ID | Verifies the token, prints the Discord invite link, auto-detects your Telegram ID when you message the bot |
| Digest | Time, sections (free models, tokens, updates, Spec Kit, AI radar, yesterday, hours, plan), language, combo alerts | Collector runs 10 min earlier; routines are created or updated |
| Projects | Which folder, which repos, block language | Wires each picked repo (append-only) and remembers them for future updates |
| Git email | Pre-filled from `git config` | Used by the digest to count your commits |

Nothing is written until you confirm the summary; declining leaves no trace. Answers go to `~/.config/agentic-dev-stack/stack.env` (secrets do not: tokens go to `~/.hermes/.env` with mode 600, the NVIDIA key only into 9Router).

### Already running a setup you built by hand?

If you set up a curator, a digest, 9Router autostart or Hermes routines yourself (or with an older copy of these scripts), the stack would run a second copy next to yours. The wizard checks for that before installing, and you can run the check on its own:

```bash
npx agentic-dev-stack adopt --dry-run   # only lists what it found
npx agentic-dev-stack adopt             # for each one: replace with the stack's version, or keep yours
```

It looks at scheduled jobs (launchd, crontab, systemd user units, Task Scheduler) that run a curator, a digest collector or 9Router; Hermes jobs whose prompt reads the digest folder or the curator status; and an "Orchestration: plan big, execute small" section in `~/.claude/CLAUDE.md` outside the stack's block.

- **Replace**: yours is backed up first (`~/.local/share/agentic-dev-stack/backups/`), then disabled. Hermes jobs are renamed to the stack's name, so their run history stays and the next install updates them in place.
- **Keep**: nothing of yours changes; the stack skips its own copy (saved as `KEEP_EXISTING` in `stack.env`, not asked again).

Non-interactive runs (`--yes`, `ADS_ANSWERS`) and `install` always keep; replace later with `adopt` (or `"adopt_<kind>": "replace"` in the answers file).

### Non-interactive (CI, dotfiles, a fleet of machines)

```bash
npx agentic-dev-stack setup --yes                       # accept the recommended answers
ADS_ANSWERS=answers.json npx agentic-dev-stack setup    # answer from a file
```

`answers.json` uses the question ids, for example:

```json
{ "lang": "en", "preset": "custom", "components": ["caveman", "speckit", "graphify", "agy", "opencode", "free"],
  "caveman_mode": "ultracave", "curator": "07:30 13:30 19:30", "timezone": "Europe/Berlin",
  "projects_dir": "/home/me/code", "projects": ["/home/me/code/api"], "docs_lang": "en", "confirm": true }
```

### New project in one command

```bash
npx agentic-dev-stack new my-app
```

It asks where to create it and whether to start from a framework (Next.js, Vite, Astro, Python with `uv`; the framework's own questions run in your terminal), runs `git init`, optionally `specify init`, and wires it to the stack.

## 1b. Other install methods

All of them run the same CLI and accept the same flags.

### Method A: `npx`, by phase (any OS, nothing to clone)
```bash
npx agentic-dev-stack install --all     # or pick phases, see the table below
```

### Method B: clone and run the wrapper
```bash
git clone https://github.com/Gildaciolopes/agentic-dev-stack ~/agentic-dev-stack && cd ~/agentic-dev-stack
./install.sh --all          # macOS / Linux
```
```powershell
git clone https://github.com/Gildaciolopes/agentic-dev-stack $HOME\agentic-dev-stack; cd $HOME\agentic-dev-stack
.\install.ps1 --all         # Windows PowerShell
```

### Method C: call the CLI directly
```bash
node bin/cli.mjs install --all
```

### Phases and flags

| Flag | What it does |
|---|---|
| `--core` | RTK, agents, `agent-model-guard` hook, global `CLAUDE.md` block, caveman, Spec Kit, graphify |
| `--workers` | alethe (pinned commit), agy, OpenCode, optional Codex, profile generation |
| `--free-models` | 9Router, `opencode-safe` sandbox wrapper, model curator and its schedule |
| `--extras` | yt-dlp, uv, optional Headroom |
| `--hermes` | Hermes Agent, daily digest, scheduled summaries |
| `--all` | every phase above |
| `--dry-run` | print what would happen, change nothing |

Each phase:
- is idempotent;
- backs up every config it changes to `~/.local/share/agentic-dev-stack/backups/<date>/`;
- only **appends** to `~/.claude/CLAUDE.md`, never deletes.

At the end it prints the list of manual steps (section 3).

## 2. Configure

On first run the CLI copies `config/stack.env.example` to `~/.config/agentic-dev-stack/stack.env`. Edit that copy (and re-run the phase you changed):

```bash
$EDITOR ~/.config/agentic-dev-stack/stack.env
```

Important keys:
- `PROJECTS_DIR`: where your repos live (the daily digest discovers projects there).
- `TIMEZONE`, `CURATOR_TIMES`, `DIGEST_COLLECT_TIME`, `DIGEST_SEND_TIME`.
- `HERMES_PLATFORM`: `discord`, `telegram` or `none`.
- `SUMMARY_LANGUAGE`: language of the Hermes summaries (for example `English`).
- `PROJECT_DOCS_LANG`: `en` or `pt-BR`, the language of the block `add-project` appends to `CLAUDE.md`/`AGENTS.md`.
- `WITH_AGY`, `WITH_OPENCODE`, `WITH_CODEX`, `WITH_HEADROOM`.
- `ALETHE_COMMIT`: the audited alethe commit. Change it only after auditing another.
- `ALLOW_UNSANDBOXED_FREE_WORKER`: Windows only, see below.

Where tools come from: `opencode` (`opencode-ai`), `codex` (`@openai/codex`) and `9router` are installed with npm. `agy` is a Homebrew cask on macOS and a manual download elsewhere (https://antigravity.google/product/antigravity-cli). RTK comes from Homebrew or `cargo`; on Windows download the zip from the RTK releases page.

## Per-OS notes

### macOS
Fully supported, including the kernel sandbox.
- Free worker sandbox: `sandbox-exec` via `bin/opencode-safe`.
- Schedules (curator, digest) and 9Router autostart: launchd (`com.agentic-dev-stack.*` agents in `~/Library/LaunchAgents`).
- agy: `brew install --cask` (handled by the installer when `WITH_AGY=1`).

### Linux (Debian/Ubuntu)
- Install the sandbox dependency first: `sudo apt install bubblewrap`. `bin/opencode-safe-linux` is installed as `~/.local/bin/opencode-safe`.
- Schedules: your user `crontab` (the installer adds tagged lines).
- 9Router autostart: `systemd --user` unit named `agentic-dev-stack-9router`. If you want it to run without an active login, enable lingering: `loginctl enable-linger $USER`.
- Hermes also uses a systemd user service (`hermes gateway install`).
- agy: no package; download it manually from the link above. Without it, the independent reviewer falls back to Codex or Claude itself (`configure-alethe` decides automatically).

### Windows (PowerShell, with WSL2 recommended)
Native Windows works for everything **except** the kernel sandbox:
- Schedules: Task Scheduler. 9Router autostart: a `schtasks` `ONLOGON` task named `agentic-dev-stack-9router`.
- Free worker: **disabled by default**, because there is no kernel sandbox to deny reads of secrets. Set `ALLOW_UNSANDBOXED_FREE_WORKER=1` in `stack.env` to create an **unsandboxed** `opencode-safe.cmd` (protection is limited to isolated worktrees plus OpenCode permissions). Only do this on repos without secrets.
- RTK: download the zip from the RTK releases and put the binary on your `PATH`.
- agy: manual download from the link above.

**Recommended:** install WSL2 (`wsl --install -d Ubuntu`) and follow the Linux instructions inside it. You get bubblewrap sandboxing, cron and systemd, and the same behavior as the reference setup.

```powershell
npx agentic-dev-stack install --all
# or, from a clone
.\install.ps1 --all
```

## 3. Manual steps (only you can do these)

> Used the wizard? Most of this section was done for you; it prints only what is left (usually: sign in to agy, and `/sethome` in your Discord channel). The steps below are for the phase-by-phase install, or for doing things by hand.

### 3.1 caveman
```bash
claude plugin marketplace add JuliusBrussee/caveman && claude plugin install caveman@caveman
```
The plugin starts in every session on its own. Default intensity: `{"defaultMode": "ultracave"}` in `~/.config/caveman/config.json` (`caveman`, `megacave`, `ultracave` or `off`); switch per session with `/caveman`, `/ultracave` or `/megacave`. Re-running the installer keeps your `defaultMode` unless `CAVEMAN_MODE` is set in `stack.env`. `ultracave` can only be turned on by the config or by you (the model cannot load it as a skill), so a `CLAUDE.md` rule does not activate it. An existing plugin install is not upgraded: run `claude plugin marketplace remove caveman`, then the two commands above.

### 3.2 Log in to agy
Run `agy` once and sign in with your Google account. Confirm with `agy models`.

> **Gemini CLI:** personal-account login was discontinued ("This client is no longer supported for Gemini Code Assist for individuals"). Use agy, or a free AI Studio key as a provider in 9Router.

### 3.3 9Router and the free NVIDIA models
The wizard does steps 2 to 6 through 9Router's local API when you give it the key. By hand:
1. Create a free key at **build.nvidia.com** (avatar, API Key, Generate). The limit is 40 requests/min. You do not need an NVIDIA GPU.
2. Open `http://127.0.0.1:20128` (the installer already starts 9Router at login). The initial password is `123456`: **change it in Settings, Security**.
3. Under **Providers, NVIDIA NIM, Add connection**, paste the key and validate it.
4. Under **Combos, Create**, make a combo named `free` with the **Fallback** strategy and any model that passes **Test**.
5. Under **CLI Tools, OpenCode**, select the `free` combo and click **Apply**.
6. Run the curator once by hand. It replaces the combo with the best currently working models:
   ```bash
   python3 -I ~/.local/share/agentic-dev-stack/model-curator/curate.py
   ```
   (On Windows use `py -3 -I %USERPROFILE%\.local\share\agentic-dev-stack\model-curator\curate.py` or the path printed by the installer.)

### 3.4 Projects
For each repo:
```bash
npx agentic-dev-stack add-project ~/projects/my-app --dry-run   # preview the block that would be appended
npx agentic-dev-stack add-project ~/projects/my-app
```
From a local clone, use `node bin/cli.mjs add-project ...`. Options: `--dry-run`, `--no-docs` (skip the docs block), `--lang en|pt-BR`, `--refresh`, `--remove`, `--local`.

Review the **Gates** (check commands) and **Parallelization units** at the end of the project's `CLAUDE.md`: they are detected automatically from Makefile, package.json, pyproject, Cargo and go.mod.

**Nothing in the folder is deleted.** Existing `CLAUDE.md`/`AGENTS.md` only get a block appended between `BEGIN/END ALETHE ORCHESTRATION` markers; missing ones are created. `.claude/settings.local.json` is merged. Running it twice changes nothing.

#### Starting a brand-new project
The block is generated from what the folder contains *at that moment*, so an empty folder gets generic gates. Two ways to get it right:

```bash
mkdir shop && cd shop && git init      # git first: local files are then git-excluded automatically
# scaffold: package.json/pyproject with test, lint, typecheck scripts
specify init .                         # optional: Spec Kit -> the block switches to the SDD flow
npx agentic-dev-stack add-project .
```

Or wire it on day one and refresh after scaffolding:

```bash
npx agentic-dev-stack add-project .            # day one, empty folder
# ...scaffold, add scripts, specify init...
npx agentic-dev-stack add-project . --refresh  # regenerates only our block; your text around it and in Gates / Natural parallel units stays
```

#### Refreshing
`--refresh` rewrites the block but keeps what you have in **Gates** and **Natural parallel units** (only the automatic "nothing detected" line is replaced by a new detection). To re-detect a section, empty it first.

The block is short on purpose: the alethe commands live in `~/.config/alethe/RECIPE.md` (Windows: `%APPDATA%\Alethe\RECIPE.md`), installed with alethe.

#### Shared repositories: `--local`
```bash
npx agentic-dev-stack add-project ~/projects/team-app --local
```
Every file the command creates or changes stays out of version control through `.git/info/exclude` (never `.gitignore`), worktrees included. A `CLAUDE.md`/`AGENTS.md` already tracked by git is not touched: the block goes to `CLAUDE.local.md`. `--refresh` and `--remove` detect the mode on their own. Before writing, the command asks `git check-ignore`; a file that git would still see (for example re-included by a `!*.md` rule in `.gitignore`) is not created or changed, and the command says why. A block left in a tracked doc by an earlier wiring is reported, not edited. Because `.git/info/exclude` is shared by the worktrees of a repo, `--remove` keeps the lines another worktree still needs.

#### Unwiring a project
```bash
npx agentic-dev-stack add-project ~/projects/my-app --remove   # add --dry-run to preview
```
It removes our block, the alethe link, the alethe hooks in `settings.local.json` and our `.git/info/exclude` lines. A `CLAUDE.md`/`AGENTS.md` that only contained our block is deleted; anything you wrote stays.

> **Versioned repos:** the block is appended to `CLAUDE.md`/`AGENTS.md`, which are usually tracked by git, so it shows up in `git status`. Commit it if your team uses the stack; skip it if it is just yours. The skill, the hook and the `.alethe/` folder are kept out of git through `.git/info/exclude`. To keep the block out too, use `--local`.

### 3.5 Hermes
See [06-hermes.md](06-hermes.md): create the Discord or Telegram bot and get your user ID. The installer asks for the token with hidden input, so it never shows on screen or in shell history.

### 3.6 Codex (optional)
See [04-codex-and-other-clis.md](04-codex-and-other-clis.md).

## 4. Verify

```bash
npx agentic-dev-stack doctor                                     # checks tools, hooks, config and schedules
npx agentic-dev-stack doctor --fix                               # re-runs only the phases that own a failing check
rtk gain                                                         # RTK counting savings
python3 -I ~/.agents/skills/alethe/scripts/orchestrate.py doctor # alethe: playbooks/policy valid
python3 -I ~/.agents/skills/alethe/scripts/orchestrate.py usage --refresh-claude --refresh-agy
opencode run -m 9router/free "Reply only: OK"                    # free combo responding
~/.local/bin/hermes gateway status                               # Hermes supervised
```

Guard test: inside claude, ask "launch an Explore subagent to list files". It must be **denied**, with a message pointing to `scout`.

## 5. Uninstall

```bash
npx agentic-dev-stack uninstall --dry-run   # see what would be removed
npx agentic-dev-stack uninstall             # add --purge to also remove the alethe skill and your stack.env
```

It removes only what the installer created or appended:
- the `AGENTIC-DEV-STACK` block in `~/.claude/CLAUDE.md` (your text stays);
- the guard hook and `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` in `~/.claude/settings.json` (other keys stay; a different model value you set stays);
- the guard script and the `scout`/`builder`/`reviewer` subagents, **unless you edited them**;
- the curator, digest and 9Router schedules (launchd, crontab/systemd or Task Scheduler);
- `opencode-safe`, the sandbox profile and the scheduled scripts.

Every edited file is backed up first to `~/.local/share/agentic-dev-stack/backups/<timestamp>/`, keeping its original path. Third-party tools stay installed; the command prints how to remove each one (RTK hook: `rtk init -g --uninstall`; Hermes routines: `hermes cron list`). Wired projects are unwired one by one with `add-project <dir> --remove`.

## Troubleshooting

See [08-troubleshooting.md](08-troubleshooting.md). For security details of the sandbox, see [07-security.md](07-security.md).
