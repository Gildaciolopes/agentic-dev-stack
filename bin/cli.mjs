#!/usr/bin/env node
// agentic-dev-stack CLI. Cross-platform (macOS, Linux, Windows), zero dependencies.
//   npx agentic-dev-stack install --all
import fs from "node:fs";
import { addProject, removeProject } from "../lib/add-project.mjs";
import { adoptExisting, keepAllFound } from "../lib/adopt.mjs";
import { configureAlethe } from "../lib/alethe.mjs";
import { doctor } from "../lib/doctor.mjs";
import { checkForUpdate, updateNotice } from "../lib/update-check.mjs";
import { phaseCore } from "../lib/core.mjs";
import { phaseExtras, phaseFreeModels, phaseHermes, phaseWorkers } from "../lib/phases.mjs";
import { uninstall } from "../lib/uninstall.mjs";
import { forgetProjects, newProject, wizard, writeConfig } from "../lib/wizard.mjs";
import { interactive } from "../lib/prompt.mjs";
import { REPO, TODOS, backupLocation, has, home, loadConfig, log, p, python, readJSON, requireNode } from "../lib/util.mjs";

const VERSION = readJSON(p(REPO, "package.json")).version;
const HELP = `agentic-dev-stack ${VERSION}: smart vibe coding stack for Claude Code

Usage:
  agentic-dev-stack                      interactive setup (questions, like create-next-app); re-run any time
  agentic-dev-stack setup [--yes]        same; --yes accepts the recommended answers without asking
  agentic-dev-stack new [name]           create a project (optional framework + Spec Kit) already wired to the stack
  agentic-dev-stack install [phases] [--dry-run] [--config <file>]
  agentic-dev-stack add-project <dir> [--refresh | --remove] [--local] [--dry-run] [--no-docs] [--lang en|pt-BR]
  agentic-dev-stack configure-alethe [--force]
  agentic-dev-stack doctor [--fix]       check everything; --fix re-runs only what is broken
  agentic-dev-stack adopt [--dry-run]    find a setup you already run by hand (jobs, Hermes routines, CLAUDE.md
                                         section) and choose, for each, replace with the stack's or keep yours
  agentic-dev-stack uninstall [--dry-run] [--purge]

add-project:
  (default)      append the orchestration block to CLAUDE.md/AGENTS.md (never rewrites your content)
  --refresh      regenerate only that block (re-detects Spec Kit; keeps what is in Gates and Natural parallel units)
  --local        shared repos: keep every created/changed file out of git (.git/info/exclude, never .gitignore);
                 a tracked CLAUDE.md/AGENTS.md is not touched, the block goes to CLAUDE.local.md
  --remove       unwire the project: drop the block, the alethe link, its hooks and git-exclude lines

uninstall:       removes only what the installer created/appended (backups kept); --purge also removes
                 the alethe skill and your stack.env. Third-party tools stay installed.

Phases (install):
  --core         RTK, subagents scout/builder/reviewer, agent-model-guard hook, default subagent model, global CLAUDE.md block
  --workers      OpenCode, Antigravity CLI (agy), Codex (WITH_CODEX=1), claude-squad, sandboxed free worker, alethe + profile
  --free-models  9Router (+ autostart) and the free-model curator
  --extras       yt-dlp, uv, Headroom (WITH_HEADROOM=1)
  --hermes       Hermes Agent (hardened) + daily digest + alerts on Discord/Telegram
  --all          everything

Config: ~/.config/agentic-dev-stack/stack.env (created from config/stack.env.example on first run)
Docs:   https://github.com/Gildaciolopes/agentic-dev-stack`;

function parse(argv) {
  const a = { _: [], phases: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--all") a.phases = ["core", "workers", "free-models", "extras", "hermes"];
    else if (["--core", "--workers", "--free-models", "--extras", "--hermes"].includes(x)) a.phases.push(x.slice(2));
    else if (x === "--dry-run") a.dryRun = true;
    else if (x === "--force") a.force = true;
    else if (x === "--no-docs") a.noDocs = true;
    else if (x === "--refresh") a.refresh = true;
    else if (x === "--remove") a.remove = true;
    else if (x === "--local") a.local = true;
    else if (x === "--purge") a.purge = true;
    else if (x === "--fix") a.fix = true;
    else if (x === "--yes" || x === "-y") a.yes = true;
    else if (x === "--config") a.config = argv[++i];
    else if (x === "--lang") a.lang = argv[++i];
    else if (x === "-h" || x === "--help") a.help = true;
    else if (x === "-v" || x === "--version") a.version = true;
    else a._.push(x);
  }
  return a;
}

function preflight() {
  log.step(`Preflight (${process.platform}, node ${process.version})`);
  for (const [cmd, why] of [["git", "required"], ["claude", "Claude Code: https://docs.claude.com/en/docs/claude-code"], ["npm", "required for npm-based tools"]])
    has(cmd) ? log.ok(cmd) : log.warn(`${cmd} not found (${why})`);
  python() ? log.ok(`python: ${python()}`) : log.warn("Python >= 3.9 not found (needed by alethe, curator and digest collector)");
}

async function main() {
  const a = parse(process.argv.slice(2));
  const cmd = a._[0];
  if (a.version) return console.log(VERSION);
  if (a.yes) process.env.ADS_YES = "1";
  if (a.help) return console.log(HELP);
  if (!cmd && !interactive() && !a.yes && !process.env.ADS_ANSWERS) return console.log(HELP);
  // whoever is on an older Node can still diagnose and remove
  if (cmd !== "uninstall" && !(cmd === "add-project" && a.remove) && !(cmd === "doctor" && !a.fix)) requireNode();
  if (!cmd || cmd === "setup") {
    return wizard({ version: VERSION, doctor });
  }
  if (cmd === "new") return newProject({ name: a._[1], lang: a.lang });
  // only commands that install something save a stack.env: read-only ones must leave a fresh machine fresh
  const installs = !a.dryRun && ((cmd === "install" && a.phases.length > 0) || (cmd === "doctor" && a.fix));
  const cfg = loadConfig(a.config, { noCopy: !installs });

  if (cmd === "install") {
    if (!a.phases.length) return console.log(HELP);
    preflight();
    // first real run: give the user an editable copy of the defaults
    const userCfg = p(home(), ".config", "agentic-dev-stack", "stack.env");
    if (!a.config && !a.dryRun && !fs.existsSync(userCfg)) {
      fs.mkdirSync(p(home(), ".config", "agentic-dev-stack"), { recursive: true });
      fs.copyFileSync(p(REPO, "config", "stack.env.example"), userCfg);
      Object.assign(cfg, loadConfig());
      log.ok(`config created: ${userCfg} (edit it and re-run to change defaults)`);
    }
    // a hand-made setup already running here: keep it (no questions in `install`), never run a second copy
    const kept = keepAllFound(String(cfg.KEEP_EXISTING || "").split(",").map((x) => x.trim()).filter(Boolean));
    if (kept) {
      cfg.KEEP_EXISTING = kept.join(",");
      if (!a.dryRun && !a.config) writeConfig({ KEEP_EXISTING: cfg.KEEP_EXISTING });
    }
    for (const ph of a.phases) {
      if (ph === "core") phaseCore({ dryRun: a.dryRun, cfg });
      if (ph === "workers") phaseWorkers(cfg, { dryRun: a.dryRun });
      if (ph === "free-models") phaseFreeModels(cfg, { dryRun: a.dryRun });
      if (ph === "extras") phaseExtras(cfg, { dryRun: a.dryRun });
      if (ph === "hermes") await phaseHermes(cfg, { dryRun: a.dryRun });
    }
    log.step("Done");
    if (backupLocation()) log.ok(`backups of edited configs: ${backupLocation()}`);
    if (TODOS.length) {
      console.log("\nManual steps (logins/keys only you can do):");
      TODOS.forEach((t, i) => console.log(`  ${i + 1}. ${t}`));
    }
    console.log(`\nConfig: ${cfg.__file}\nDocs:   https://github.com/Gildaciolopes/agentic-dev-stack/tree/main/docs`);
  } else if (cmd === "add-project") {
    if (!a._[1]) throw new Error("usage: add-project <dir>");
    if (a.remove) {
      removeProject(a._[1], { dryRun: a.dryRun });
      if (!a.dryRun) forgetProjects([a._[1].replace(/^~(?=$|[\\/])/, home())]); // or Update / repair wires it again
    }
    else addProject(a._[1], { dryRun: a.dryRun, noDocs: a.noDocs, refresh: a.refresh, local: a.local, lang: a.lang || cfg.PROJECT_DOCS_LANG || "en" });
  } else if (cmd === "configure-alethe") {
    configureAlethe(cfg, { force: a.force });
  } else if (cmd === "doctor") {
    await doctor({ fix: a.fix, cfg });
  } else if (cmd === "adopt") {
    const before = String(cfg.KEEP_EXISTING || "").split(",").map((x) => x.trim()).filter(Boolean);
    const keep = await adoptExisting({ dryRun: a.dryRun, keep: before, all: true, cfg });
    if (!a.dryRun && keep.join(",") !== before.join(",")) log.ok(`saved KEEP_EXISTING="${keep.join(",")}" in ${writeConfig({ KEEP_EXISTING: keep.join(",") })}`);
    if (!a.dryRun) log.info("next: npx agentic-dev-stack  ->  Update / repair (installs the stack's versions of what you replaced)");
  } else if (cmd === "uninstall") {
    uninstall({ dryRun: a.dryRun, purge: a.purge });
  } else {
    console.log(HELP);
    process.exitCode = 1;
  }
}

const update = process.argv.includes("uninstall") ? Promise.resolve(null) : checkForUpdate(VERSION).catch(() => null);
main().then(async () => {
  const latest = await Promise.race([update, new Promise((r) => setTimeout(() => r(null), 1500).unref())]);
  if (latest) console.log(updateNotice(VERSION, latest));
}).catch((e) => { log.err(e.message); process.exit(1); });
