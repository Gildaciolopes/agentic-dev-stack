// Cross-platform tests (node --test). Run in CI on ubuntu, macos and windows.
// Everything happens inside a throwaway HOME (ADS_HOME); nothing third-party is downloaded.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ads-home-"));
process.env.ADS_HOME = HOME;
process.env.ADS_SKIP_INSTALLS = "1";
process.env.NO_COLOR = "1";

const { decide } = await import("../hooks/agent-model-guard.mjs");
const { appendBlock, loadConfig } = await import("../lib/util.mjs");
const { mergeClaudeSettings, phaseCore } = await import("../lib/core.mjs");
const { addProject, detectGates, detectUnits, removeProject } = await import("../lib/add-project.mjs");

const cli = (...args) => spawnSync(process.execPath, [path.join(REPO, "bin", "cli.mjs"), ...args],
  { encoding: "utf8", env: { ...process.env, ADS_HOME: HOME, ADS_SKIP_INSTALLS: "1", NO_COLOR: "1" } });
const git = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8" });
const hookEnv = { ...process.env, HOME, USERPROFILE: HOME, CLAUDE_PROJECT_DIR: "", ALLOW_OPUS_SUBAGENT: "" };

test("agent-model-guard denies Opus-bound subagents and allows cheap ones", () => {
  const deny = (ti) => decide({ tool_input: ti }, { HOME })?.hookSpecificOutput?.permissionDecision === "deny";
  assert.equal(deny({ subagent_type: "Explore" }), true);
  assert.equal(deny({}), true, "missing type defaults to general-purpose");
  assert.equal(deny({ subagent_type: "general-purpose", model: "opus" }), true);
  assert.equal(deny({ subagent_type: "fork" }), true);
  assert.equal(deny({ subagent_type: "general-purpose", model: "sonnet" }), false);
  assert.equal(deny({ subagent_type: "Explore", model: "haiku" }), false);
  assert.equal(deny({ subagent_type: "scout" }), false);
  assert.equal(decide({ tool_input: { subagent_type: "Explore" } }, { ALLOW_OPUS_SUBAGENT: "1" }), null);
});

test("agent-model-guard works as a real hook process (stdin -> stdout)", () => {
  const r = spawnSync(process.execPath, [path.join(REPO, "hooks", "agent-model-guard.mjs")], { input: JSON.stringify({ tool_input: { subagent_type: "Plan" } }), encoding: "utf8", env: hookEnv });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /"permissionDecision":"deny"/);
  const ok = spawnSync(process.execPath, [path.join(REPO, "hooks", "agent-model-guard.mjs")], { input: JSON.stringify({ tool_input: { subagent_type: "builder" } }), encoding: "utf8", env: hookEnv });
  assert.equal(ok.stdout, "");
});

test("settings merge preserves user keys, is idempotent and replaces old guard entries", () => {
  const f = path.join(HOME, "settings-test.json");
  fs.writeFileSync(f, JSON.stringify({ theme: "dark", hooks: { PreToolUse: [
    { matcher: "Bash", hooks: [{ type: "command", command: "rtk hook claude" }] },
    { matcher: "Agent|Task", hooks: [{ type: "command", command: "python3 -I /old/agent-model-guard.py" }] }] } }));
  mergeClaudeSettings(f);
  const c = mergeClaudeSettings(f);
  assert.equal(c.theme, "dark");
  assert.equal(c.env.CLAUDE_CODE_SUBAGENT_MODEL, "sonnet");
  const guards = JSON.stringify(c.hooks.PreToolUse).match(/agent-model-guard/g) || [];
  assert.equal(guards.length, 1, "exactly one guard entry");
  assert.match(JSON.stringify(c.hooks.PreToolUse), /agent-model-guard\.mjs/);
  assert.match(JSON.stringify(c.hooks.PreToolUse), /rtk hook claude/);
});

test("appendBlock never rewrites existing content and skips when present", () => {
  const f = path.join(HOME, "CLAUDE-test.md");
  fs.writeFileSync(f, "# mine\nkeep me\n");
  assert.equal(appendBlock(f, "<!-- BEGIN X -->\nblock\n<!-- END X -->", "BEGIN X"), "appended");
  assert.equal(appendBlock(f, "<!-- BEGIN X -->\nblock\n<!-- END X -->", "BEGIN X"), "skip");
  const s = fs.readFileSync(f, "utf8");
  assert.ok(s.startsWith("# mine\nkeep me\n"));
  assert.equal(s.match(/BEGIN X/g).length, 1);
});

test("config loads defaults and expands $HOME", () => {
  const cfg = loadConfig();
  assert.equal(cfg.ALETHE_COMMIT, "ab81104");
  assert.ok(cfg.PROJECTS_DIR.startsWith(HOME));
  assert.equal(cfg.WITH_CODEX, "0");
});

test("install --core (real run in fake HOME) is idempotent", () => {
  for (let i = 0; i < 2; i++) {
    const r = cli("install", "--core");
    assert.equal(r.status, 0, r.stderr + r.stdout);
  }
  for (const a of ["scout", "builder", "reviewer"]) assert.ok(fs.existsSync(path.join(HOME, ".claude", "agents", `${a}.md`)));
  assert.ok(fs.existsSync(path.join(HOME, ".claude", "hooks", "agent-model-guard.mjs")));
  assert.ok(fs.existsSync(path.join(HOME, ".config", "agentic-dev-stack", "stack.env")), "editable config created");
  const md = fs.readFileSync(path.join(HOME, ".claude", "CLAUDE.md"), "utf8");
  assert.equal(md.match(/BEGIN AGENTIC-DEV-STACK/g).length, 1);
  const s = JSON.parse(fs.readFileSync(path.join(HOME, ".claude", "settings.json"), "utf8"));
  assert.equal(JSON.stringify(s).match(/agent-model-guard/g).length, 1);
});

test("install --all --dry-run touches nothing and exits 0", () => {
  const r = cli("install", "--all", "--dry-run");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /dry-run/);
});

test("add-project detects gates/units and wires a git repo", () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-"));
  fs.mkdirSync(path.join(proj, "apps", "web"), { recursive: true });
  fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify({ scripts: { test: "x", lint: "y", typecheck: "z", build: "b" } }));
  fs.writeFileSync(path.join(proj, "pnpm-lock.yaml"), "");
  fs.writeFileSync(path.join(proj, "CLAUDE.md"), "# existing rules\n");
  git(proj, "init", "-q");
  const gates = detectGates(proj, [proj]).join("\n");
  assert.match(gates, /pnpm test/);
  assert.match(gates, /pnpm typecheck/);
  assert.doesNotMatch(gates, /build/);
  assert.match(detectUnits(proj, [proj]).join("\n"), /apps\/\*/);
  // fake alethe install so wiring can run without network
  fs.mkdirSync(path.join(HOME, ".agents", "skills", "alethe", "scripts"), { recursive: true });
  fs.writeFileSync(path.join(HOME, ".agents", "skills", "alethe", "scripts", "hook.py"), "");
  addProject(proj, {});
  addProject(proj, {});
  const md = fs.readFileSync(path.join(proj, "CLAUDE.md"), "utf8");
  assert.ok(md.startsWith("# existing rules\n"));
  assert.equal(md.match(/BEGIN ALETHE ORCHESTRATION/g).length, 1);
  assert.ok(fs.existsSync(path.join(proj, "AGENTS.md")));
  const local = JSON.parse(fs.readFileSync(path.join(proj, ".claude", "settings.local.json"), "utf8"));
  assert.equal(local.hooks.UserPromptSubmit.length, 1);
  const exclude = fs.readFileSync(path.join(proj, ".git", "info", "exclude"), "utf8");
  assert.match(exclude, /\.claude\/skills\/alethe/);
  assert.match(exclude, /\.alethe\//);
});

test("add-project --lang pt-BR uses Portuguese templates", () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-pt-"));
  git(proj, "init", "-q");
  addProject(proj, { lang: "pt-BR" });
  assert.match(fs.readFileSync(path.join(proj, "CLAUDE.md"), "utf8"), /Orquestração multi-agente/);
});

test("add-project --refresh regenerates only the block; --remove unwires the project", () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-rf-"));
  git(proj, "init", "-q");
  fs.writeFileSync(path.join(proj, "CLAUDE.md"), "# keep me\n");
  addProject(proj, {});
  const first = fs.readFileSync(path.join(proj, "CLAUDE.md"), "utf8");
  assert.doesNotMatch(first, /pnpm test/);
  // project gets scaffolded after wiring -> refresh picks up the new gates
  fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify({ scripts: { test: "x" } }));
  fs.writeFileSync(path.join(proj, "pnpm-lock.yaml"), "");
  fs.appendFileSync(path.join(proj, "CLAUDE.md"), "\n## my notes after the block\n");
  addProject(proj, { refresh: true });
  const md = fs.readFileSync(path.join(proj, "CLAUDE.md"), "utf8");
  assert.ok(md.startsWith("# keep me\n"));
  assert.match(md, /pnpm test/);
  assert.match(md, /## my notes after the block/);
  assert.equal(md.match(/BEGIN ALETHE ORCHESTRATION/g).length, 1);

  removeProject(proj, {});
  assert.equal(fs.readFileSync(path.join(proj, "CLAUDE.md"), "utf8"), "# keep me\n\n## my notes after the block\n");
  assert.equal(fs.existsSync(path.join(proj, "AGENTS.md")), false, "AGENTS.md we created is gone");
  assert.equal(fs.existsSync(path.join(proj, ".claude", "skills", "alethe")), false);
  assert.equal(fs.existsSync(path.join(proj, ".claude", "settings.local.json")), false);
  assert.doesNotMatch(fs.readFileSync(path.join(proj, ".git", "info", "exclude"), "utf8"), /alethe/);
});

test("uninstall removes only what the installer added", () => {
  const md = path.join(HOME, ".claude", "CLAUDE.md");
  fs.writeFileSync(md, "# mine\nkeep\n\n" + fs.readFileSync(md, "utf8"));
  const sf = path.join(HOME, ".claude", "settings.json");
  fs.writeFileSync(sf, JSON.stringify({ ...JSON.parse(fs.readFileSync(sf, "utf8")), theme: "dark" }));
  fs.appendFileSync(path.join(HOME, ".claude", "agents", "builder.md"), "\nmy tweak\n");
  const dry = cli("uninstall", "--dry-run");
  assert.equal(dry.status, 0, dry.stderr + dry.stdout);
  assert.match(fs.readFileSync(md, "utf8"), /BEGIN AGENTIC-DEV-STACK/, "dry-run changes nothing");
  const r = cli("uninstall");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.readFileSync(md, "utf8"), "# mine\nkeep\n");
  const s = JSON.parse(fs.readFileSync(sf, "utf8"));
  assert.equal(s.theme, "dark");
  assert.doesNotMatch(JSON.stringify(s), /agent-model-guard|CLAUDE_CODE_SUBAGENT_MODEL/);
  assert.equal(fs.existsSync(path.join(HOME, ".claude", "agents", "scout.md")), false);
  assert.ok(fs.existsSync(path.join(HOME, ".claude", "agents", "builder.md")), "edited subagent is kept");
  assert.equal(fs.existsSync(path.join(HOME, ".claude", "hooks", "agent-model-guard.mjs")), false);
  assert.ok(fs.readdirSync(path.join(HOME, ".local", "share", "agentic-dev-stack", "backups")).length > 0);
});

// ---- setup wizard (non-interactive: answers file), each run in its own fresh HOME
function freshHome() {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ads-wiz-"));
  fs.mkdirSync(path.join(h, ".agents", "skills", "alethe", "scripts"), { recursive: true });
  fs.writeFileSync(path.join(h, ".agents", "skills", "alethe", "scripts", "hook.py"), "");
  return h;
}
const cliIn = (h, answers, ...args) => {
  const af = path.join(h, "answers.json");
  fs.writeFileSync(af, JSON.stringify(answers));
  return spawnSync(process.execPath, [path.join(REPO, "bin", "cli.mjs"), ...args],
    { encoding: "utf8", env: { ...process.env, ADS_HOME: h, ADS_SKIP_INSTALLS: "1", NO_COLOR: "1", ADS_ANSWERS: af } });
};

test("setup wizard saves every answer, installs and wires the picked projects", () => {
  const h = freshHome();
  const pd = path.join(h, "projects");
  for (const d of ["a", "b"]) { fs.mkdirSync(path.join(pd, d), { recursive: true }); git(path.join(pd, d), "init", "-q"); }
  const r = cliIn(h, { lang: "pt-BR", preset: "custom", components: ["caveman", "speckit", "hermes"], caveman_mode: "ultracave", platform: "none",
    digest_time: "07:30", digest_sections: ["models", "plan"], summary_language: "Português do Brasil", timezone: "UTC",
    projects_dir: pd, docs_lang: "pt-BR", projects: [path.join(pd, "a")], git_email: "dev@example.com", confirm: true }, "setup");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = fs.readFileSync(path.join(h, ".config", "agentic-dev-stack", "stack.env"), "utf8");
  for (const kv of ['WITH_CAVEMAN=1', 'WITH_GRAPHIFY=0', 'WITH_HERMES=1', 'WITH_FREE_MODELS=0', 'CAVEMAN_MODE="ultracave"', 'DIGEST_SEND_TIME="07:30"',
    'DIGEST_COLLECT_TIME="07:20"', 'DIGEST_SECTIONS="models,plan"', 'PROJECT_DOCS_LANG="pt-BR"', 'WIZARD_LANG="pt-BR"']) assert.ok(env.includes(kv), `missing ${kv}`);
  assert.match(env, /^# Where your projects live/m, "comments from the example are kept");
  assert.equal(JSON.parse(fs.readFileSync(path.join(h, ".config", "caveman", "config.json"), "utf8")).defaultMode, "ultracave");
  assert.match(fs.readFileSync(path.join(pd, "a", "CLAUDE.md"), "utf8"), /Orquestração multi-agente/);
  assert.equal(fs.existsSync(path.join(pd, "b", "CLAUDE.md")), false, "unpicked project untouched");
  assert.ok(fs.existsSync(path.join(h, ".claude", "agents", "scout.md")));

  // second run: "update" replays the saved answers without asking anything
  const u = cliIn(h, { lang: "en", action: "update" }, "setup");
  assert.equal(u.status, 0, u.stderr + u.stdout);
  assert.match(u.stdout, /CLAUDE\.md: unchanged/);
});

test("setup wizard: declining the summary leaves no trace", () => {
  const h = freshHome();
  const r = cliIn(h, { lang: "en", preset: "savers", projects_dir_text: h, docs_lang: "en", confirm: false }, "setup");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.existsSync(path.join(h, ".config", "agentic-dev-stack", "stack.env")), false);
  assert.equal(fs.existsSync(path.join(h, ".claude")), false);
});

test("new: creates a git repo already wired to the stack", () => {
  const h = freshHome();
  const r = cliIn(h, { new_parent: path.join(h, "code"), new_scaffold: "none", new_speckit: false }, "new", "shop");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const dir = path.join(h, "code", "shop");
  assert.ok(fs.existsSync(path.join(dir, ".git")));
  assert.match(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8"), /BEGIN ALETHE ORCHESTRATION/);
  assert.match(fs.readFileSync(path.join(h, ".config", "agentic-dev-stack", "projects.list"), "utf8"), /shop/);
});

test("9Router helpers: local CLI token and model ranking", async () => {
  const { cliToken, rankModels } = await import("../lib/ninerouter.mjs");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ads-9r-"));
  process.env.NINEROUTER_DATA_DIR = d;
  assert.equal(cliToken(), null, "no files -> no token");
  fs.mkdirSync(path.join(d, "auth"));
  fs.writeFileSync(path.join(d, "machine-id"), "m1\n");
  fs.writeFileSync(path.join(d, "auth", "cli-secret"), "s1\n");
  const { createHash } = await import("node:crypto");
  assert.equal(cliToken(), createHash("sha256").update("m1" + "9r-cli-auth" + "s1").digest("hex").slice(0, 16));
  delete process.env.NINEROUTER_DATA_DIR;
  assert.deepEqual(rankModels(["meta/llama-3.1-8b-instruct", "qwen/qwen3-32b", "moonshotai/kimi-k2.6", "nvidia/nemotron-3-ultra-550b", "x/embed-qa"], 2),
    ["nvidia/nvidia/nemotron-3-ultra-550b", "nvidia/moonshotai/kimi-k2.6"]);
});

test("wizard in a real terminal: arrows, space, typing (pty, macOS/Linux)", { skip: process.platform === "win32" }, () => {
  const py = ["python3", "python"].find((c) => spawnSync(c, ["--version"]).status === 0);
  if (!py) return;
  const r = spawnSync(py, ["-I", path.join(REPO, "test", "tty_wizard.py"), REPO, freshHome()], { encoding: "utf8", timeout: 180_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /tty wizard ok/);
});

test("adopt: finds a hand-made setup; replace backs it up and disables it, keep is saved", async () => {
  const { classifyCommand, findOrchestrationSection } = await import("../lib/adopt.mjs");
  assert.equal(classifyCommand("/usr/bin/python3 -I /Users/x/.local/share/model-curator/curate.py"), "curator");
  assert.equal(classifyCommand("python3 -I ~/.local/share/daily-digest/collect.py"), "collector");
  assert.equal(classifyCommand("/usr/local/bin/node /x/node_modules/9router/cli.js --tray"), "9router-autostart");
  assert.equal(classifyCommand("python3 ~/.local/share/agentic-dev-stack/model-curator/curate.py"), null, "ours never matches");
  assert.equal(classifyCommand("/usr/bin/hermes gateway run"), null);
  const md = "# Mine\nkeep\n\n# Orchestration — plan big, execute small\n- old rule\n\n# graphify\n- g\n";
  const at = findOrchestrationSection(md);
  assert.equal(md.slice(0, at[0]) + md.slice(at[1]), "# Mine\nkeep\n\n# graphify\n- g\n");
  assert.equal(findOrchestrationSection("<!-- BEGIN AGENTIC-DEV-STACK -->\n# Orchestration: plan big, execute small\n<!-- END AGENTIC-DEV-STACK -->\n"), null, "our block is not foreign");
  const { cutSection } = await import("../lib/adopt.mjs");
  const tpl = fs.readFileSync(path.join(REPO, "templates", "claude-global.md"), "utf8");
  const mixed = "# Mine\na\n\n\n\nb\n\n# Orchestration — plan big, execute small\n- old\n```sh\n# not a heading\n```\n- old2\n\n" + tpl;
  const cut = cutSection(mixed, findOrchestrationSection(mixed));
  assert.equal(cut, "# Mine\na\n\n\n\nb\n\n" + tpl, "section right before the stack block: block intact, fenced '#' skipped, other blank lines untouched");
  assert.equal(classifyCommand("python3 /x/accurate.py"), null);
  assert.equal(classifyCommand("curl http://x/9router-backup"), null);
  assert.equal(classifyCommand("9router --skip-update"), "9router-autostart");

  const h = freshHome();
  fs.mkdirSync(path.join(h, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(h, ".claude", "CLAUDE.md"), md);
  fs.mkdirSync(path.join(h, ".hermes", "cron"), { recursive: true });
  fs.writeFileSync(path.join(h, ".hermes", "cron", "jobs.json"), JSON.stringify({ jobs: [
    { id: "aaa111", name: "resumo", prompt: `Leia ${h}/.hermes/workspace/daily/ e resuma`, schedule: { display: "0 8 * * *" } },
    { id: "bbb222", name: "aviso", prompt: `Leia ${h}/.local/share/model-curator/status.json`, schedule: { display: "35 7 * * *" } },
    { id: "ccc333", name: "other", prompt: "unrelated" }] }));
  let plist;
  if (process.platform === "darwin") {
    plist = path.join(h, "Library", "LaunchAgents", "com.me.model-curator.plist");
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    fs.writeFileSync(plist, `<?xml version="1.0"?><plist><dict><key>Label</key><string>com.me.model-curator</string><key>ProgramArguments</key><array><string>/usr/bin/python3</string><string>${h}/.local/share/model-curator/curate.py</string></array></dict></plist>`);
  }
  const dry = cliIn(h, {}, "adopt", "--dry-run");
  assert.equal(dry.status, 0, dry.stderr + dry.stdout);
  // the stack has no Hermes on Windows, so it does not offer to replace Hermes jobs there
  const hermes = process.platform !== "win32";
  assert.equal(/resumo/.test(dry.stdout), hermes);
  assert.equal(/aviso/.test(dry.stdout), hermes);
  assert.doesNotMatch(dry.stdout, /other/);
  assert.equal(fs.readFileSync(path.join(h, ".claude", "CLAUDE.md"), "utf8"), md, "dry-run changes nothing");

  const r = cliIn(h, { adopt_digest: "replace", "adopt_combo-alert": "keep", "adopt_claude-md": "replace", adopt_curator: "replace" }, "adopt");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.readFileSync(path.join(h, ".claude", "CLAUDE.md"), "utf8"), "# Mine\nkeep\n\n# graphify\n- g\n", "only the duplicate section left");
  if (plist) assert.equal(fs.existsSync(plist), false, "replaced launchd job removed");
  if (hermes) assert.match(fs.readFileSync(path.join(h, ".config", "agentic-dev-stack", "stack.env"), "utf8"), /^KEEP_EXISTING="combo-alert"$/m);
  const backups = path.join(h, ".local", "share", "agentic-dev-stack", "backups");
  const all = fs.readdirSync(backups, { recursive: true }).map(String);
  assert.ok(all.some((f) => f.endsWith("CLAUDE.md")) && (!hermes || all.some((f) => f.endsWith("jobs.json"))), "originals backed up");

  // kept -> the stack skips its own copy; not asked again on the next wizard run
  const { keeps } = await import("../lib/util.mjs");
  assert.equal(keeps({ KEEP_EXISTING: "combo-alert,curator" }, "curator"), true);
  assert.equal(keeps({ KEEP_EXISTING: "combo-alert" }, "digest"), false);
});

test("doctor --fix re-runs only the broken phases and checks again", () => {
  const h = freshHome();
  fs.mkdirSync(path.join(h, ".config", "agentic-dev-stack"), { recursive: true });
  fs.writeFileSync(path.join(h, ".config", "agentic-dev-stack", "stack.env"),
    "WITH_AGY=0\nWITH_OPENCODE=0\nWITH_CODEX=0\nWITH_FREE_MODELS=0\nWITH_HERMES=0\nWITH_SPECKIT=0\nWITH_GRAPHIFY=0\nWITH_CAVEMAN=0\n");
  const before = cliIn(h, {}, "doctor");
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /✗ agent-model-guard hook/);
  assert.match(before.stdout, /doctor --fix/);
  assert.match(before.stdout, /· OpenCode {2}\(disabled\)/);
  const fix = cliIn(h, {}, "doctor", "--fix");
  assert.equal(fix.status, 0, fix.stderr + fix.stdout);
  assert.match(fix.stdout, /fix: re-running core/);
  assert.doesNotMatch(fix.stdout, /re-running (workers|free-models|hermes)/, "disabled components are not touched");
  const after = fix.stdout.split("doctor (after fix)")[1];
  assert.match(after, /✓ agent-model-guard hook/);
  assert.match(after, /✓ subagents scout\/builder\/reviewer/);
});

test("update notice: semver compare, daily cache, silent when offline", async () => {
  const { checkForUpdate, newer } = await import("../lib/update-check.mjs");
  assert.equal(newer("1.10.0", "1.9.9"), true);
  assert.equal(newer("1.2.0", "1.2.0"), false);
  assert.equal(newer("1.2.0", "1.3.0"), false);
  let calls = 0;
  const fake = async () => { calls++; return { ok: true, json: async () => ({ version: "9.0.0" }) }; };
  assert.equal(await checkForUpdate("1.2.0", { force: true, fetchImpl: fake }), "9.0.0");
  assert.equal(await checkForUpdate("9.0.0", { force: true, fetchImpl: fake }), null);
  assert.equal(await checkForUpdate("1.2.0", { force: true, fetchImpl: async () => { throw new Error("offline"); } }), "9.0.0", "offline -> cached answer");
  assert.equal(calls, 2);
  assert.equal(await checkForUpdate("1.2.0", { fetchImpl: fake }), null, "disabled in tests (ADS_HOME/CI/non-TTY)");
});

test("third-party tools are pinned; PIN_<NAME> overrides", async () => {
  const { speckitArgs, graphifyArgs, cavemanSource } = await import("../lib/core.mjs");
  const v = JSON.parse(fs.readFileSync(path.join(REPO, "config", "versions.json"), "utf8"));
  assert.match(speckitArgs({}).join(" "), new RegExp(`spec-kit\\.git@${v.speckit.version}$`));
  assert.deepEqual(graphifyArgs({}), [`graphifyy==${v.graphify.version}`]);
  assert.equal(cavemanSource({}), `JuliusBrussee/caveman#${v.caveman.version}`);
  assert.match(speckitArgs({ PIN_SPECKIT: "v9.9.9" }).join(" "), /@v9\.9\.9$/);
  for (const f of ["lib/core.mjs", "lib/phases.mjs"]) {
    const src = fs.readFileSync(path.join(REPO, f), "utf8");
    assert.doesNotMatch(src, /spec-kit\.git"|"graphifyy"|marketplace", "add", "JuliusBrussee\/caveman"/, `${f}: unpinned install`);
  }
});

test("curator and wizard rank models from the same models.json", () => {
  const py = ["python3", "python"].find((c) => spawnSync(c, ["--version"]).status === 0);
  if (!py) return;
  const ids = ["moonshotai/kimi-k2.6", "meta/llama-3.1-8b-instruct", "z-ai/glm-5", "qwen/qwen3-32b", "x/embed-qa", "nvidia/nemotron-3-ultra-550b"];
  const code = `import json,runpy,sys; m=runpy.run_path(sys.argv[1], run_name="x"); ids=json.loads(sys.argv[2]);
r=sorted([(m["rank"](i), i) for i in ids if not m["EXCLUDE"].search(i) and m["rank"](i) is not None]); print(json.dumps(["nvidia/"+i for _, i in r]))`;
  const r = spawnSync(py, ["-I", "-c", code, path.join(REPO, "scripts", "model-curator", "curate.py"), JSON.stringify(ids)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return import("../lib/ninerouter.mjs").then(({ rankModels }) => assert.deepEqual(rankModels(ids, 10), JSON.parse(r.stdout)));
});

test("digest diary drops pasted text and masks personal data", () => {
  const py = ["python3", "python"].find((c) => spawnSync(c, ["--version"]).status === 0);
  if (!py) return;
  const cases = ["fix this <pasted_content id=\"x\"> [{\"email\": \"ana@corp.com\"}] </pasted_content> please",
    "<pasted_content id=\"y\"> [{\"uid\": 1", "send to joao@empresa.com.br, call (11) 98765-4321, cpf 123.456.789-09",
    "{\"rows\": []}", "token=abc123 ok", "APP10-446 release 1.3.0 on 2026-11-12", "look ```SELECT * FROM users``` now"];
  const code = `import json,runpy,sys; m=runpy.run_path(sys.argv[1], run_name="x"); print(json.dumps([m["prompt_text"](c) for c in json.loads(sys.argv[2])]))`;
  const r = spawnSync(py, ["-I", "-c", code, path.join(REPO, "scripts", "daily-digest", "collect.py"), JSON.stringify(cases)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ["fix this [colado] please", "[colado]", "send to [personal], call [personal], cpf [personal]",
    "", "[REDACTED] ok", "APP10-446 release 1.3.0 on 2026-11-12", "look [código] now"]);
});

test("caveman counts as installed as a plugin or a skill copy, not a config file alone", async () => {
  const { cavemanInstalled } = await import("../lib/core.mjs");
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ads-cave-"));
  const prev = process.env.ADS_HOME;
  process.env.ADS_HOME = h;
  try {
    assert.equal(cavemanInstalled(), false);
    fs.mkdirSync(path.join(h, ".config", "caveman"), { recursive: true });
    fs.writeFileSync(path.join(h, ".config", "caveman", "config.json"), '{"defaultMode":"ultracave"}');
    assert.equal(cavemanInstalled(), false, "a config file alone is not an install");
    fs.mkdirSync(path.join(h, ".claude", "skills", "caveman"), { recursive: true });
    fs.writeFileSync(path.join(h, ".claude", "skills", "caveman", "SKILL.md"), "x");
    assert.equal(cavemanInstalled(), true, "skill copy");
    fs.rmSync(path.join(h, ".claude", "skills"), { recursive: true });
    fs.mkdirSync(path.join(h, ".claude", "plugins"), { recursive: true });
    fs.writeFileSync(path.join(h, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "caveman@caveman": [{}] } }));
    assert.equal(cavemanInstalled(), true, "plugin");
  } finally { process.env.ADS_HOME = prev; }
});

test("integration: real alethe clone + profile (set ALETHE_IT=1)", { skip: process.env.ALETHE_IT !== "1" }, async () => {
  fs.rmSync(path.join(HOME, ".agents", "skills", "alethe"), { recursive: true, force: true });
  const { installAlethe, configureAlethe, aletheCfgDir } = await import("../lib/alethe.mjs");
  const cfg = loadConfig();
  installAlethe(cfg, {});
  const valid = configureAlethe(cfg, { detect: { codex: true, opencode: false, agy: { ids: ["gemini-9-flash-high", "claude-opus-9"], gem: "gemini-9-flash", opus: "claude-opus-9", sonnet: null } } });
  assert.equal(valid, true);
  const pb = fs.readFileSync(path.join(aletheCfgDir(), "alethe-playbooks.yaml"), "utf8");
  assert.match(pb, /providers: \[claude, agy, codex\]/);
  assert.match(pb, /provider: agy/);
});

test("combo alert runs 15 min after the curator, carrying into the next hour", async () => {
  const { comboAlertCron } = await import("../lib/phases.mjs");
  assert.deepEqual(comboAlertCron(["07:30", "13:30", "19:30"]), { cron: "45 7,13,19 * * *", spread: 0 });
  assert.deepEqual(comboAlertCron(["07:50", "19:50"]), { cron: "5 8,20 * * *", spread: 0 });
  assert.deepEqual(comboAlertCron(["23:55"]), { cron: "10 0 * * *", spread: 0 });
  assert.deepEqual(comboAlertCron([]), { cron: "45 7 * * *", spread: 0 });
  // different minutes: the latest one sets the minute, so every alert is >= 15 min after its run
  assert.deepEqual(comboAlertCron(["07:30", "13:45"]), { cron: "0 8,14 * * *", spread: 15 });
  assert.deepEqual(comboAlertCron(["07:50", "13:30"]), { cron: "5 8,14 * * *", spread: 20 });
});

test("curator http calls stop at a hard deadline even when the server trickles bytes", () => {
  const py = ["python3", "python"].find((c) => spawnSync(c, ["--version"]).status === 0);
  if (!py || process.platform === "win32") return;
  // server sends one header byte per second forever: urllib's per-read timeout never fires
  const code = `import runpy,socket,sys,threading,time
m=runpy.run_path(sys.argv[1], run_name="x")
s=socket.socket(); s.bind(("127.0.0.1",0)); s.listen(1); port=s.getsockname()[1]
def serve():
    c,_=s.accept(); c.recv(65536); c.sendall(b"HTTP/1.1 200 OK\\r\\n")
    while True:
        try: c.sendall(b"X-Pad: 1\\r\\n"); time.sleep(1)
        except OSError: return
threading.Thread(target=serve, daemon=True).start()
t=time.time()
try:
    m["http_json"](f"http://127.0.0.1:{port}/", timeout=2); print("no-timeout")
except Exception as e:
    print(type(e).__name__, round(time.time()-t))`;
  const r = spawnSync(py, ["-I", "-c", code, path.join(REPO, "scripts", "model-curator", "curate.py")], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  const [kind, secs] = r.stdout.trim().split(" ");
  assert.equal(kind, "Deadline");
  assert.ok(+secs <= 9, `took ${secs}s`);
});

// ---- regressions
// runs ES module code in a child process (fresh module state, its own HOME)
const inChild = (code, env) => spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1", ...env } });
const lib = (name) => JSON.stringify(pathToFileURL(path.join(REPO, "lib", name)).href);
const python = ["python3", "python"].find((c) => spawnSync(c, ["--version"]).status === 0);
const pyRun = (code, ...args) => {
  const r = spawnSync(python, ["-I", "-c", code, ...args], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const envFile = (h) => path.join(h, ".config", "agentic-dev-stack", "stack.env");
const listFile = (h) => path.join(h, ".config", "agentic-dev-stack", "projects.list");
function repoIn(dir, name) {
  const d = path.join(dir, name);
  fs.mkdirSync(d, { recursive: true });
  git(d, "init", "-q");
  return d;
}

test("backup: the first copy of a run wins", () => {
  const h = freshHome();
  const r = inChild("import fs from 'node:fs'; const {backup,backupLocation} = await import(" + lib("util.mjs") + ");"
    + "const f = process.env.ADS_HOME + '/a.md'; fs.writeFileSync(f,'original'); backup(f); fs.writeFileSync(f,'changed'); backup(f);"
    + "console.log(fs.readFileSync(backupLocation() + '/home/a.md','utf8'))", { ADS_HOME: h });
  assert.equal(r.stdout.trim(), "original", r.stderr);
});

test("backup: a symlinked file is copied by content, also the second time", { skip: process.platform === "win32" }, () => {
  const h = freshHome();
  const r = inChild("import fs from 'node:fs'; const {backup,backupLocation} = await import(" + lib("util.mjs") + ");"
    + "const h = process.env.ADS_HOME; fs.writeFileSync(h+'/real.md','original'); fs.symlinkSync(h+'/real.md', h+'/link.md');"
    + "backup(h+'/link.md'); backup(h+'/link.md'); fs.writeFileSync(h+'/real.md','changed'); const c = backupLocation() + '/home/link.md';"
    + "console.log(fs.lstatSync(c).isSymbolicLink(), fs.readFileSync(c,'utf8'))", { ADS_HOME: h });
  assert.equal(r.stdout.trim(), "false original", r.stderr);
});

test("setup --yes works on a machine without a projects folder", () => {
  const h = freshHome();
  const r = cliIn(h, { lang: "en", preset: "savers" }, "setup", "--yes");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.existsSync(envFile(h)));
});

test("token-savers preset does not try to wire projects without alethe", () => {
  const h = freshHome();
  fs.rmSync(path.join(h, ".agents"), { recursive: true });
  const pd = path.join(h, "projects");
  const a = repoIn(pd, "a");
  const r = cliIn(h, { lang: "en", preset: "savers", projects_dir: pd, projects: [a] }, "setup");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout + r.stderr, /alethe not installed/);
  assert.match(r.stdout, /Project wiring skipped/);
  assert.equal(fs.existsSync(listFile(h)), false);
  const n = cliIn(h, { new_parent: path.join(h, "code"), new_scaffold: "none", new_speckit: false }, "new", "shop");
  assert.equal(n.status, 0, n.stderr + n.stdout);
});

test("removed or unchecked projects leave projects.list", () => {
  const h = freshHome();
  const pd = path.join(h, "projects");
  const a = repoIn(pd, "a"), b = repoIn(pd, "b");
  // no worker component (nothing is cloned or probed): wiring relies on the alethe already there
  const base = { lang: "en", preset: "custom", components: ["speckit"], projects_dir: pd };
  assert.equal(cliIn(h, { ...base, projects: [a, b] }, "setup").status, 0);
  const r = cliIn(h, {}, "add-project", a, "--remove");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(fs.readFileSync(listFile(h), "utf8"), b + "\n");
  assert.equal(cliIn(h, { ...base, action: "change", projects: [a] }, "setup").status, 0);
  assert.equal(fs.readFileSync(listFile(h), "utf8"), a + "\n");
  assert.equal(cliIn(h, { lang: "en", action: "projects", projects: [] }, "setup").status, 0);
  assert.equal(fs.readFileSync(listFile(h), "utf8").trim(), "");
});

test("read-only commands and new leave no stack.env behind", () => {
  const h = freshHome();
  for (const args of [["doctor"], ["adopt", "--dry-run"], ["install", "--core", "--dry-run"]]) {
    const r = cliIn(h, {}, ...args);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.equal(fs.existsSync(envFile(h)), false, args.join(" "));
  }
  assert.equal(cliIn(h, { new_parent: path.join(h, "code"), new_scaffold: "none", new_speckit: false }, "new", "x").status, 0);
  assert.equal(fs.existsSync(envFile(h)), false, "new");
});

test("COMBO_ALERT=0 removes the existing combo-alert job", async () => {
  const { syncComboAlert } = await import("../lib/phases.mjs");
  const calls = [];
  const h = (...a) => (calls.push(a.join(" ")), { code: 0 });
  const upsert = () => calls.push("upsert");
  syncComboAlert({ COMBO_ALERT: "0" }, "abc123", h, upsert);
  syncComboAlert({ COMBO_ALERT: "0" }, undefined, h, upsert);
  syncComboAlert({ COMBO_ALERT: "0", KEEP_EXISTING: "combo-alert" }, "abc123", h, upsert);
  syncComboAlert({ COMBO_ALERT: "1" }, "abc123", h, upsert);
  assert.deepEqual(calls, ["cron remove abc123", "upsert"]);
});

test("adopt never replaces a job whose component is disabled", async () => {
  const { adoptExisting } = await import("../lib/adopt.mjs");
  const { setAnswers } = await import("../lib/prompt.mjs");
  setAnswers({ adopt_curator: "replace" });
  const file = path.join(freshHome(), "com.me.curator.plist");
  fs.writeFileSync(file, "mine");
  const keep = await adoptExisting({ findings: [{ kind: "curator", where: "launchd", id: "com.me.curator", file }], cfg: { WITH_FREE_MODELS: "0" } });
  assert.ok(fs.existsSync(file));
  assert.deepEqual(keep, []);
});

test("adopt keeps a systemd unit that could not be disabled", { skip: process.platform === "win32" }, () => {
  const h = freshHome();
  const bin = path.join(h, "bin"), unit = path.join(h, "mine.service");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "systemctl"), "#!/bin/sh\necho 'no bus' >&2\nexit 1\n", { mode: 0o755 });
  fs.writeFileSync(unit, "[Service]\n");
  // answer "replace" through the answers file (non-interactive default is "keep")
  const answers = path.join(h, "answers.json");
  fs.writeFileSync(answers, JSON.stringify({ adopt_curator: "replace" }));
  // live path (no ADS_HOME / ADS_SKIP_INSTALLS): HOME is the temp dir and systemctl is the fake one first in PATH
  const r = inChild("const {adoptExisting} = await import(" + lib("adopt.mjs") + ");"
    + "await adoptExisting({ findings: [{ kind: 'curator', where: 'systemd', id: 'mine.service', file: " + JSON.stringify(unit) + " }] })",
  { HOME: h, ADS_HOME: "", ADS_SKIP_INSTALLS: "", ADS_ANSWERS: answers, ADS_YES: "", PATH: bin + path.delimiter + process.env.PATH });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(unit), "unit not removed");
  assert.match(r.stdout, /failed: no bus \(kept\)/);
});

test("9Router: OpenCode gets the API key and it is never reported", async () => {
  const { configure9Router } = await import("../lib/ninerouter.mjs");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ads-9r-key-"));
  fs.mkdirSync(path.join(d, "auth"));
  fs.writeFileSync(path.join(d, "machine-id"), "m1");
  fs.writeFileSync(path.join(d, "auth", "cli-secret"), "s1");
  const realFetch = globalThis.fetch;
  process.env.NINEROUTER_DATA_DIR = d;
  let sent;
  globalThis.fetch = async (url, opts = {}) => {
    if (url.includes("opencode-settings")) sent = JSON.parse(opts.body);
    const body = url.endsWith("/api/keys") ? { keys: [{ key: "sk-test-fake", isActive: true }] }
      : url.endsWith("/api/combos") ? { combos: [{ name: "free" }] } : { data: [] };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  try {
    const done = await configure9Router({});
    assert.equal(sent.apiKey, "sk-test-fake");
    assert.doesNotMatch(done.join("\n"), /sk-test-fake/);
  } finally { globalThis.fetch = realFetch; delete process.env.NINEROUTER_DATA_DIR; }
});

test("Windows unsandboxed free worker and Telegram sender both default to no", async () => {
  const { allowTelegramSender, unsandboxedChoice } = await import("../lib/wizard.mjs");
  const { setAnswers } = await import("../lib/prompt.mjs");
  const from = { id: 4242, first_name: "Ana", username: "ana" };
  assert.equal(await unsandboxedChoice(["opencode"], true), 0);
  assert.equal(await unsandboxedChoice(["agy"], true), undefined);
  assert.equal(await unsandboxedChoice(["opencode"], false), undefined);
  assert.equal(await allowTelegramSender(from), "");
  setAnswers({ allow_unsandboxed: true, telegram_allow: true });
  assert.equal(await unsandboxedChoice(["opencode"], true), 1);
  assert.equal(await allowTelegramSender(from), "4242");
});

test("a saved English summary language stays preselected under a pt-BR UI", () => {
  const h = freshHome();
  fs.mkdirSync(path.dirname(envFile(h)), { recursive: true });
  fs.writeFileSync(envFile(h), 'WIZARD_LANG="pt-BR"\nSUMMARY_LANGUAGE="English"\n');
  const r = cliIn(h, { lang: "pt-BR", action: "change", preset: "custom", components: ["hermes"], platform: "none" }, "setup");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(fs.readFileSync(envFile(h), "utf8"), /SUMMARY_LANGUAGE="English"/);
});

test("prompts do not pile up exit listeners", () => {
  const r = inChild("process.stdin.isTTY = process.stdout.isTTY = true; process.stdin.setRawMode = () => {};"
    + "const {confirm} = await import(" + lib("prompt.mjs") + "); const before = process.listenerCount('exit');"
    + "for (let i = 0; i < 12; i++) { const q = confirm({ id: 'q' + i, message: 'm' }); process.stdin.emit('keypress', '\\r', { name: 'return' }); await q; }"
    + "process.stderr.write('left=' + (process.listenerCount('exit') - before))", { ADS_ANSWERS: "", ADS_YES: "" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr.trim(), "left=0");
});

test("digest keeps prompts that start with a code block and does not mask package versions", () => {
  if (!python) return;
  const cases = ["```js\nx()\n``` why does this fail?", "bump react@18.2.0 and @types/node@22.1.0-rc.next",
    "pnpm@9.0.0-beta.x", "mail ana.b+x@sub.empresa.com.br and joe@163.com."];
  const out = pyRun("import json,runpy,sys; m=runpy.run_path(sys.argv[1], run_name='x'); print(json.dumps([m['prompt_text'](c) for c in json.loads(sys.argv[2])]))",
    path.join(REPO, "scripts", "daily-digest", "collect.py"), JSON.stringify(cases));
  assert.deepEqual(JSON.parse(out), ["[código] why does this fail?", cases[1], cases[2], "mail [personal] and [personal]."]);
});

test("curator: no datetime.UTC, and the time budget does not drop unprobed combo models", () => {
  assert.doesNotMatch(fs.readFileSync(path.join(REPO, "scripts", "model-curator", "curate.py"), "utf8"), /\bdt\.UTC\b/);
  if (!python) return;
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "ads-cur-"));
  const code = `import importlib.util,json,sqlite3,sys
spec=importlib.util.spec_from_file_location("curate", sys.argv[1]); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.STATE_DIR=sys.argv[2]; m.DB=sys.argv[2]+"/db.sqlite"; m.time.sleep=lambda s: None
c=sqlite3.connect(m.DB); c.execute("CREATE TABLE combos (name, models, updatedAt)")
c.execute("INSERT INTO combos VALUES (?,?,?)", ("free", json.dumps(["nvidia/dead","nvidia/kept-a","nvidia/kept-b"]), "")); c.commit(); c.close()
m.router_key=lambda: "k"; m.candidates=lambda cur: (["dead","new-1","kept-a","kept-b"], set())
left=[2]
def probe(mid, key):
    left[0]-=1
    if not left[0]: m.BUDGET=-1
    ok=mid!="dead"
    return {"model":"nvidia/"+mid,"ok":ok,"tools":ok,"latency":1.0,"error":None}
m.probe=probe; m.main()`;
  pyRun(code, path.join(REPO, "scripts", "model-curator", "curate.py"), state);
  const s = JSON.parse(fs.readFileSync(path.join(state, "status.json"), "utf8"));
  assert.deepEqual([...s.after].sort(), ["nvidia/kept-a", "nvidia/kept-b", "nvidia/new-1"]);
});

// ---- model policy, agent definitions, malformed input
test("agent-model-guard: explicit opus is denied for pinned agents; definitions and project policy", () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ads-guard-home-"));
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-guard-proj-"));
  const def = (root, name, model) => {
    fs.mkdirSync(path.join(root, ".claude", "agents"), { recursive: true });
    fs.writeFileSync(path.join(root, ".claude", "agents", `${name}.md`), `---\nname: ${name}\n${model ? `model: ${model}\n` : ""}---\nbody\nmodel: haiku\n`);
  };
  const deny = (ti, env = {}) => decide({ tool_input: ti, cwd: proj }, { HOME: h, ...env })?.hookSpecificOutput?.permissionDecision === "deny";
  for (const subagent_type of ["scout", "builder", "reviewer"]) {
    assert.equal(deny({ subagent_type, model: "opus" }), true, `${subagent_type} + opus`);
    assert.equal(deny({ subagent_type, model: "fable" }), true);
  }
  def(h, "cheap-home", "haiku");
  def(proj, "cheap-proj", "sonnet");
  def(proj, "big", "opus");
  def(proj, "none", "");
  def(proj, "shadow", "opus");
  def(h, "shadow", "haiku");
  def(h, "fab", "claude-fable-5");
  assert.equal(deny({ subagent_type: "cheap-home" }), false);
  assert.equal(deny({ subagent_type: "cheap-proj" }), false);
  assert.equal(deny({ subagent_type: "big" }), true);
  assert.equal(deny({ subagent_type: "none" }), true, "a model line in the body is not frontmatter");
  assert.equal(deny({ subagent_type: "shadow" }), true, "the project definition wins over home");
  assert.equal(deny({ subagent_type: "../agents/cheap-proj" }), true);
  assert.equal(deny({ subagent_type: "a\\b", model: "sonnet" }), true);

  const policy = path.join(proj, ".claude", "model-policy.json");
  for (const bad of ["{oops", "null", "[]", '{"allow_opus_subagents":"true"}']) {
    fs.writeFileSync(policy, bad);
    assert.equal(deny({ subagent_type: "builder", model: "opus" }), true, bad);
  }
  fs.writeFileSync(policy, '{"allow_opus_subagents": true}');
  assert.equal(deny({ subagent_type: "builder", model: "opus" }), false);
  assert.equal(deny({ subagent_type: "big" }), false);
  assert.equal(deny({ subagent_type: "none" }), true, "a definition without a model inherits the session model");
  assert.equal(deny({ subagent_type: "none" }, { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }), false);
  assert.equal(deny({ subagent_type: "general-purpose" }, { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }), false);
  assert.equal(deny({ subagent_type: "fab" }), true);
  assert.equal(deny({ subagent_type: "general-purpose", model: "fable" }), true);
  assert.equal(deny({ subagent_type: "fork" }), true);
  assert.equal(deny({ subagent_type: "builder", model: "opus" }, { CLAUDE_PROJECT_DIR: h }), true, "CLAUDE_PROJECT_DIR wins over cwd");
  // unreadable definition (a directory) and odd input never throw
  fs.mkdirSync(path.join(proj, ".claude", "agents", "weird.md"));
  assert.doesNotThrow(() => decide({ tool_input: { subagent_type: "weird" }, cwd: 42 }, { HOME: h }));
  assert.doesNotThrow(() => decide(null, { HOME: h }));
});

test("add-project --refresh keeps the Gates and units the user wrote (EN, PT, older blocks)", () => {
  for (const [lang, title, gates, units, rules] of [["en", "Multi-agent orchestration (alethe): how we work", "Gates (checks that accept a worker's output)", "Natural parallel units", "Rules"],
    ["pt-BR", "Orquestração multi-agente (alethe): padrão de trabalho", "Gates (checks que aceitam o trabalho de um worker)", "Unidades naturais de paralelização", "Regras"]]) {
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-keep-"));
    git(proj, "init", "-q");
    fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify({ scripts: { test: "x" } }));
    // an older block: command list right after the units
    fs.writeFileSync(path.join(proj, "CLAUDE.md"), [
      "# mine", "<!-- BEGIN ALETHE ORCHESTRATION -->", `## ${title}`, "old intro", `### ${gates}`, "- `make mine` costs $& $1", "```bash", "# not a heading", "make mine", "```",
      "#### detail", "kept too", "", `### ${units}`, "- billing is one unit", "", "### Commands (the user does not need to remember them; you run them)", "old commands", "", `### ${rules}`, "- old commands", "<!-- END ALETHE ORCHESTRATION -->", "after", ""].join("\n"));
    addProject(proj, { refresh: true, lang });
    addProject(proj, { refresh: true, lang });
    const md = fs.readFileSync(path.join(proj, "CLAUDE.md"), "utf8");
    assert.ok(md.includes("- `make mine` costs $& $1\n```bash\n# not a heading\nmake mine\n```\n#### detail\nkept too"), md);
    assert.match(md, /- billing is one unit/);
    assert.doesNotMatch(md, /old commands|old intro|npm run test/);
    assert.match(md, /RECIPE\.md/);
    assert.equal(md.match(/BEGIN ALETHE/g).length, 1);
    assert.ok(md.startsWith("# mine\n") && md.endsWith("after\n"));
  }
});

const commitAll = (d) => { git(d, "add", "-A"); git(d, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "init"); };
const status = (d) => git(d, "status", "--porcelain", "--untracked-files=all").stdout;

test("add-project --local leaves a shared repo clean; refresh and remove detect the mode", () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-local-"));
  git(proj, "init", "-q");
  fs.writeFileSync(path.join(proj, "CLAUDE.md"), "# team rules\n");
  fs.writeFileSync(path.join(proj, ".gitignore"), "node_modules\n");
  commitAll(proj);
  const read = (f) => fs.readFileSync(path.join(proj, f), "utf8");
  const exclude = () => read(".git/info/exclude");
  const before = exclude();
  addProject(proj, { local: true });
  assert.equal(status(proj), "");
  assert.equal(read("CLAUDE.md"), "# team rules\n");
  assert.equal(read(".gitignore"), "node_modules\n");
  assert.match(read("CLAUDE.local.md"), /BEGIN ALETHE ORCHESTRATION/);
  assert.ok(fs.existsSync(path.join(proj, "AGENTS.md")));

  fs.writeFileSync(path.join(proj, "CLAUDE.local.md"), read("CLAUDE.local.md").replace(/### Natural parallel units\n[^\n]*/, "### Natural parallel units\n- mine only"));
  addProject(proj, { refresh: true }); // no --local: detected
  assert.match(read("CLAUDE.local.md"), /- mine only/);
  assert.equal(read("CLAUDE.md"), "# team rules\n");
  assert.equal(status(proj), "");

  removeProject(proj, {});
  assert.equal(fs.existsSync(path.join(proj, "CLAUDE.local.md")), false);
  assert.equal(fs.existsSync(path.join(proj, "AGENTS.md")), false);
  assert.equal(read("CLAUDE.md"), "# team rules\n");
  assert.equal(status(proj), "");
  assert.equal(exclude().trim(), before.trim());
});

test("add-project --local: tracked AGENTS.md, untracked CLAUDE.md, a worktree and a kept file", () => {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-wt-"));
  git(main, "init", "-q");
  git(main, "config", "core.autocrlf", "false");
  fs.writeFileSync(path.join(main, "AGENTS.md"), "# team agents\n");
  commitAll(main);
  const wt = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ads-wt-")), "wt");
  git(main, "worktree", "add", "-q", wt);
  addProject(wt, { local: true });
  assert.equal(status(wt), "");
  assert.equal(fs.readFileSync(path.join(wt, "AGENTS.md"), "utf8"), "# team agents\n");
  assert.match(fs.readFileSync(path.join(wt, "CLAUDE.local.md"), "utf8"), /Agents and orchestration/);
  assert.match(fs.readFileSync(path.join(wt, "CLAUDE.md"), "utf8"), /Who does what/);
  // notes the user added keep the file alive after --remove, so it stays excluded
  fs.appendFileSync(path.join(wt, "CLAUDE.md"), "\nprivate notes\n");
  removeProject(wt, {});
  assert.match(fs.readFileSync(path.join(wt, "CLAUDE.md"), "utf8"), /private notes/);
  assert.equal(status(wt), "");
});

test("add-project --local through the CLI, both docs tracked", () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proj-cli-"));
  git(proj, "init", "-q");
  for (const f of ["CLAUDE.md", "AGENTS.md"]) fs.writeFileSync(path.join(proj, f), "# team\n");
  commitAll(proj);
  const h = freshHome();
  const r = cliIn(h, {}, "add-project", proj, "--local");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(status(proj), "");
  assert.equal(fs.readFileSync(path.join(proj, "CLAUDE.local.md"), "utf8").match(/BEGIN ALETHE/g).length, 1);
  assert.ok(fs.existsSync(path.join(h, ".config", "alethe", "RECIPE.md")) || process.platform === "win32");
});

test("rtk exclude_commands: added without losing values, idempotent, backed up", async () => {
  const { addRtkExcludes, excludeRtkDiffs, RTK_EXCLUDES } = await import("../lib/core.mjs");
  const [a, b] = RTK_EXCLUDES.map((x) => JSON.stringify(x));
  assert.equal(a, '"^git( -C \\\\S+)? (diff|show)"');
  assert.equal(addRtkExcludes(""), `[hooks]\nexclude_commands = [${a}, ${b}]\n`);
  assert.equal(addRtkExcludes("[tee]\nx = 1"), `[tee]\nx = 1\n\n[hooks]\nexclude_commands = [${a}, ${b}]\n`);
  assert.equal(addRtkExcludes("[hooks]\nother = 1\n"), `[hooks]\nexclude_commands = [${a}, ${b}]\nother = 1\n`);
  assert.equal(addRtkExcludes('[hooks]\nexclude_commands = []\n'), `[hooks]\nexclude_commands = [${a}, ${b}]\n`);
  const multi = '# mine\n[hooks] # h\nexclude_commands = [\n  "curl", # ] not the end\n  \'gh pr diff\',\n]\n\n[filters]\nignore_dirs = [\n  ["x"],\n]\n';
  const out = addRtkExcludes(multi);
  assert.equal(out, multi.replace("exclude_commands = [", `exclude_commands = [${a}, `));
  assert.equal(addRtkExcludes(out), out);
  for (const odd of ["hooks.exclude_commands = []\n", "hooks = { }\n", "[hooks]\nexclude_commands = 1\n", '[hooks]\nexclude_commands = ["a\n']) assert.equal(addRtkExcludes(odd), null, odd);

  const f = path.join(HOME, "rtk-test", "config.toml");
  excludeRtkDiffs(f);
  fs.writeFileSync(f, '[hooks]\nexclude_commands = ["curl"]\n');
  excludeRtkDiffs(f);
  const once = fs.readFileSync(f, "utf8");
  excludeRtkDiffs(f);
  assert.equal(fs.readFileSync(f, "utf8"), once);
  assert.match(once, /"curl"\]/);
  const backups = fs.readdirSync(path.join(HOME, ".local", "share", "agentic-dev-stack", "backups"), { recursive: true }).map(String);
  assert.ok(backups.some((x) => x.endsWith(path.join("rtk-test", "config.toml"))));
});

test("install --core keeps the user's caveman defaultMode unless CAVEMAN_MODE is set", () => {
  const h = freshHome();
  const cfgFile = path.join(h, ".config", "agentic-dev-stack", "stack.env");
  const mode = path.join(h, ".config", "caveman", "config.json");
  fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
  fs.mkdirSync(path.dirname(mode), { recursive: true });
  const run = (env) => {
    fs.writeFileSync(cfgFile, "WITH_SPECKIT=0\nWITH_GRAPHIFY=0\n" + env);
    const r = cliIn(h, {}, "install", "--core");
    assert.equal(r.status, 0, r.stderr + r.stdout);
    return JSON.parse(fs.readFileSync(mode, "utf8")).defaultMode;
  };
  assert.equal(run(""), "caveman", "no config yet");
  fs.writeFileSync(mode, '{"defaultMode":"off"}');
  assert.equal(run(""), "off");
  assert.equal(run('CAVEMAN_MODE="ultracave"\n'), "ultracave");
});

test("alethe recipe: installed with a backup when it differs; uninstall removes only an unedited one", async () => {
  const { installRecipe, recipeFile, recipeSource } = await import("../lib/alethe.mjs");
  const h = freshHome();
  const prev = process.env.ADS_HOME;
  process.env.ADS_HOME = h;
  try {
    installRecipe("en");
    const f = recipeFile();
    assert.equal(fs.readFileSync(f, "utf8"), fs.readFileSync(recipeSource("en"), "utf8"));
    installRecipe("pt-BR");
    assert.match(fs.readFileSync(f, "utf8"), /Receita alethe/);
    fs.writeFileSync(f, "mine");
    const kept = cliIn(h, {}, "uninstall");
    assert.equal(kept.status, 0, kept.stderr + kept.stdout);
    assert.equal(fs.readFileSync(f, "utf8"), "mine");
    installRecipe("en");
    cliIn(h, {}, "uninstall");
    assert.equal(fs.existsSync(f), false);
  } finally { process.env.ADS_HOME = prev; }
});

// ---- review findings
const newRepo = (prefix) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); git(d, "init", "-q"); return d; };
const addWorktree = (main) => { const wt = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ads-wt-")), "wt"); git(main, "worktree", "add", "-q", wt); return wt; };
const text = (d, f) => fs.readFileSync(path.join(d, f), "utf8");
const logged = (fn) => {
  const out = [], orig = console.log;
  console.log = (s) => out.push(String(s));
  try { fn(); } finally { console.log = orig; }
  return out.join("\n");
};

test("add-project --remove in one worktree keeps the shared exclude lines the main checkout needs", () => {
  const main = newRepo("ads-shared-");
  fs.writeFileSync(path.join(main, "CLAUDE.md"), "# team\n");
  commitAll(main);
  addProject(main, { local: true });
  const wt = addWorktree(main);
  removeProject(wt, {}); // never wired
  assert.equal(status(main), "");
  addProject(wt, { local: true });
  removeProject(wt, {});
  assert.equal(status(main), "");
  assert.equal(status(wt), "");
  addProject(main, { refresh: true });
  assert.equal(text(main, "CLAUDE.md"), "# team\n", "still in --local mode");
  removeProject(main, {});
  assert.doesNotMatch(text(main, ".git/info/exclude"), /agentic-dev-stack|alethe|CLAUDE|AGENTS/);
});

test("add-project --local treats a tracked claude.md/agents.md as tracked on a case-insensitive filesystem", (t) => {
  const proj = newRepo("ads-case-");
  for (const f of ["claude.md", "agents.md"]) fs.writeFileSync(path.join(proj, f), "# team\n");
  if (!fs.existsSync(path.join(proj, "CLAUDE.md"))) return t.skip("case-sensitive filesystem");
  commitAll(proj);
  addProject(proj, { local: true });
  assert.equal(text(proj, "claude.md"), "# team\n");
  assert.equal(text(proj, "agents.md"), "# team\n");
  assert.equal(status(proj), "");
});

test("add-project writes only the full block when CLAUDE.md and AGENTS.md are one file", { skip: process.platform === "win32" }, () => {
  for (const [link, to] of [["CLAUDE.md", "AGENTS.md"], ["AGENTS.md", "CLAUDE.md"]]) {
    const proj = newRepo("ads-link-");
    fs.writeFileSync(path.join(proj, to), "# mine\n");
    fs.symlinkSync(to, path.join(proj, link));
    for (const refresh of [false, true, true]) addProject(proj, { refresh });
    assert.match(text(proj, to), /### Gates/, link);
    assert.equal(text(proj, to).match(/BEGIN ALETHE/g).length, 1);
  }
});

test("agent-model-guard with the policy: a generic agent without a model needs a safe default", () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ads-g4-")), proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-g4p-"));
  fs.mkdirSync(path.join(proj, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(proj, ".claude", "model-policy.json"), '{"allow_opus_subagents": true}');
  fs.writeFileSync(path.join(proj, ".claude", "agents", "big.md"), "---\nmodel: opus\n---\n");
  const deny = (subagent_type, sub) => decide({ tool_input: { subagent_type }, cwd: proj }, { HOME: h, CLAUDE_CODE_SUBAGENT_MODEL: sub }) !== null;
  for (const sub of [undefined, "", "inherit", "fable", "claude-fable-5"]) assert.equal(deny("general-purpose", sub), true, String(sub));
  for (const sub of ["haiku", "sonnet", "opus", "claude-opus-5-6"]) assert.equal(deny("general-purpose", sub), false, sub);
  assert.equal(deny("Explore", "sonnet"), true);
  assert.equal(deny("Plan", "sonnet"), true);
  assert.equal(deny("big"), false);
  assert.equal(deny("builder"), false);
});

test("agent-model-guard without the policy checks the definition of scout/builder/reviewer", () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ads-g5-")), proj = fs.mkdtempSync(path.join(os.tmpdir(), "ads-g5p-"));
  const def = (root, name, model) => {
    fs.mkdirSync(path.join(root, ".claude", "agents"), { recursive: true });
    fs.writeFileSync(path.join(root, ".claude", "agents", `${name}.md`), `---\nmodel: ${model}\n---\n`);
  };
  const deny = (subagent_type) => decide({ tool_input: { subagent_type }, cwd: proj }, { HOME: h }) !== null;
  assert.equal(deny("builder"), false, "no definition");
  def(h, "builder", "sonnet");
  def(h, "scout", "inherit");
  def(h, "reviewer", "claude-fable-5");
  assert.equal(deny("builder"), false);
  assert.equal(deny("scout"), true);
  assert.equal(deny("reviewer"), true);
  def(proj, "builder", "opus");
  assert.equal(deny("builder"), true, "project definition wins");
});

test("add-project --local escapes glob characters and writes nothing git would not ignore", () => {
  const repo = newRepo("ads-glob-");
  const sub = path.join(repo, "app[x]");
  fs.mkdirSync(sub);
  fs.writeFileSync(path.join(repo, "keep"), "x");
  commitAll(repo);
  addProject(sub, { local: true });
  assert.equal(status(repo), "");
  assert.ok(fs.existsSync(path.join(sub, "CLAUDE.md")));
  removeProject(sub, {});
  assert.doesNotMatch(text(repo, ".git/info/exclude"), /app/);

  const neg = newRepo("ads-neg-");
  fs.writeFileSync(path.join(neg, ".gitignore"), "!*.md\n");
  commitAll(neg);
  const out = logged(() => addProject(neg, { local: true }));
  for (const f of ["CLAUDE.md", "AGENTS.md", "CLAUDE.local.md"]) assert.equal(fs.existsSync(path.join(neg, f)), false, f);
  assert.match(out, /CLAUDE\.md: not created or changed.*!\*\.md/);
  assert.equal(status(neg), "");
});

test("add-project --local warns about a block left in a tracked doc, on wiring and on --remove", () => {
  const proj = newRepo("ads-old-");
  fs.writeFileSync(path.join(proj, "CLAUDE.md"), "# team\n");
  commitAll(proj);
  addProject(proj, {});
  const before = text(proj, "CLAUDE.md");
  const warn = /CLAUDE\.md: tracked by git and still holds an orchestration block/;
  assert.match(logged(() => addProject(proj, { local: true })), warn);
  assert.match(logged(() => removeProject(proj, {})), warn);
  assert.equal(text(proj, "CLAUDE.md"), before);
});

test("add-project --refresh keeps headings the user adds inside Gates and units", () => {
  const proj = newRepo("ads-head-");
  addProject(proj, {});
  const f = path.join(proj, "CLAUDE.md");
  fs.writeFileSync(f, text(proj, "CLAUDE.md")
    .replace(/(### Gates[^\n]*\n)[^\n]*/, "$1- a\n## Backend\n- b\n### Frontend\n- c")
    .replace(/(### Natural parallel units\n)[^\n]*/, "$1- d\n### Infra\n- e"));
  for (const lang of ["en", "pt-BR", "en"]) addProject(proj, { refresh: true, lang });
  const md = text(proj, "CLAUDE.md");
  assert.match(md, /- a\n## Backend\n- b\n### Frontend\n- c\n\n### Natural parallel units\n- d\n### Infra\n- e\n\n### Rules/);
  assert.equal(md.match(/### Rules/g).length, 1);
});

test("add-project --refresh moves user text found right after BEGIN above the block", () => {
  const proj = newRepo("ads-prelude-");
  addProject(proj, {});
  const f = path.join(proj, "CLAUDE.md"), begin = "<!-- BEGIN ALETHE ORCHESTRATION -->";
  fs.writeFileSync(f, text(proj, "CLAUDE.md").replace(begin, () => `${begin}\n- decision 1\n## Mine\n- decision 2`));
  for (let i = 0; i < 2; i++) addProject(proj, { refresh: true });
  const md = text(proj, "CLAUDE.md");
  assert.ok(md.includes(`- decision 1\n## Mine\n- decision 2\n\n${begin}\n## Multi-agent`), md);
  assert.equal(md.split("decision 1").length, 2);
});

test("add-project --remove keeps user text found right after BEGIN", () => {
  const proj = newRepo("ads-prelude-rm-");
  addProject(proj, {});
  const f = path.join(proj, "CLAUDE.md"), begin = "<!-- BEGIN ALETHE ORCHESTRATION -->";
  fs.writeFileSync(f, text(proj, "CLAUDE.md").replace(begin, () => `${begin}\n- decision 1\n## Mine\n- costs $& 5`));
  removeProject(proj, { dryRun: true });
  assert.ok(text(proj, "CLAUDE.md").includes(begin));
  removeProject(proj, {});
  const md = text(proj, "CLAUDE.md");
  assert.ok(md.includes("- decision 1\n## Mine\n- costs $& 5"), md);
  assert.doesNotMatch(md, /ALETHE ORCHESTRATION|Multi-agent orchestration/);
});

test("guard: a stack agent defined without a model needs a cheap default subagent model", () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ads-nomodel-"));
  fs.mkdirSync(path.join(h, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(h, ".claude", "agents", "builder.md"), "---\nname: builder\n---\nx\n");
  const ask = (env = {}) => decide({ tool_input: { subagent_type: "builder" }, cwd: h }, { HOME: h, ...env });
  assert.notEqual(ask(), null);
  assert.equal(ask({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }), null);
});

test("rtk config: quoted table headers bound [hooks]; [\"hooks\"] is not duplicated", async () => {
  const { addRtkExcludes, RTK_EXCLUDES } = await import("../lib/core.mjs");
  const ours = RTK_EXCLUDES.map((x) => JSON.stringify(x)).join(", ");
  const other = '[hooks]\nx = 1\n\n[tools."a b"]\nexclude_commands = ["keep"]\n';
  assert.equal(addRtkExcludes(other), other.replace("[hooks]\n", `[hooks]\nexclude_commands = [${ours}]\n`));
  for (const h of ['["hooks"]', "['hooks']"]) {
    assert.equal(addRtkExcludes(`${h}\nexclude_commands = []\n`), `${h}\nexclude_commands = [${ours}]\n`);
  }
  for (const odd of ["[[hooks]]\n", '"hooks".exclude_commands = []\n', '[a]\nb = """\n[hooks]\n"""\n']) assert.equal(addRtkExcludes(odd), null, odd);
});

test("minimum Node: old versions are refused, and code, installers and docs state the same number", async () => {
  const { MIN_NODE, requireNode } = await import("../lib/util.mjs");
  assert.throws(() => requireNode(`${MIN_NODE - 1}.9.0`), new RegExp(`Node ${MIN_NODE} or newer`));
  assert.doesNotThrow(() => requireNode(`${MIN_NODE}.0.0`));
  assert.doesNotThrow(() => requireNode());
  const files = ["README.md", "README.pt-BR.md", "CONTRIBUTING.md", "install.sh", "install.ps1"];
  for (const dir of ["docs", "templates", path.join("site", "messages")])
    for (const f of fs.readdirSync(path.join(REPO, dir), { recursive: true })) if (/\.(md|json)$/.test(f)) files.push(path.join(dir, f));
  let mentions = 0;
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(REPO, f), "utf8").matchAll(/(?:Node(?:\.js)? ?(?:≥|>=) ?|node-%E2%89%A5)(\d+)|Node(?:\.js)? (\d+)(?=\+| or newer| ou mais)/g)) {
      mentions++;
      assert.equal(Number(m[1] || m[2]), MIN_NODE, `${f}: ${m[0]}`);
    }
  }
  assert.ok(mentions >= 10, `only ${mentions} mentions found`);
  const matrix = fs.readFileSync(path.join(REPO, ".github", "workflows", "ci.yml"), "utf8").match(/node: \[([\d, ]+)\]/)[1].split(",").map(Number);
  assert.equal(Math.min(...matrix), MIN_NODE, "CI tests the minimum");
});

test("an older Node cannot install or wire anything, but can diagnose and remove", () => {
  const fake = "data:text/javascript," + encodeURIComponent('Object.defineProperty(process, "versions", { value: { ...process.versions, node: "20.9.0" } })');
  const old = (h, ...args) => spawnSync(process.execPath, ["--import", fake, path.join(REPO, "bin", "cli.mjs"), ...args],
    { encoding: "utf8", env: { ...process.env, ADS_HOME: h, ADS_SKIP_INSTALLS: "1", ADS_ANSWERS: "" } });
  const h = freshHome(), proj = repoIn(path.join(h, "projects"), "a");
  const before = fs.readdirSync(h, { recursive: true }).length;
  for (const args of [["setup", "--yes"], ["new", "x"], ["install", "--core"], ["add-project", proj], ["doctor", "--fix"]]) {
    const r = old(h, ...args);
    assert.equal(r.status, 1, args.join(" ") + r.stdout);
    assert.match(r.stderr, /or newer is required \(this is 20\.9\.0\)/, args.join(" "));
  }
  assert.equal(fs.readdirSync(h, { recursive: true }).length, before, "nothing written");
  for (const args of [["--version"], ["--help"], ["uninstall", "--dry-run"], ["add-project", proj, "--remove"], ["doctor"]]) {
    const r = old(h, ...args);
    assert.equal(r.status, 0, args.join(" ") + r.stderr);
  }
  assert.match(old(h, "doctor").stdout, /✗ Node \d+ or newer \(this is 20\.9\.0\)/);
});

test("add-project --local: a doc linked to a file that does not exist yet stays out of git", { skip: process.platform === "win32" }, () => {
  for (const [link, target] of [["CLAUDE.md", "AGENTS.md"], ["AGENTS.md", "CLAUDE.md"], ["CLAUDE.md", "docs/ai.md"], ["CLAUDE.md", "not/there/yet/ai.md"]]) {
    const proj = newRepo("ads-dangling-");
    fs.mkdirSync(path.join(proj, "docs"));
    fs.symlinkSync(target, path.join(proj, link));
    const before = status(proj).split("\n"); // the user's own link, not ignored yet
    addProject(proj, { local: true });
    assert.deepEqual(status(proj).split("\n").filter((l) => !before.includes(l)), [], `${link} -> ${target}`);
    assert.match(text(proj, target), /BEGIN ALETHE/);
    addProject(proj, { refresh: true });
    assert.deepEqual(status(proj).split("\n").filter((l) => !before.includes(l)), []);
  }
});

test("add-project --local: a symlinked .claude gets nothing, with the real reason", { skip: process.platform === "win32" }, () => {
  for (const name of [".claude", ".claude/skills"]) {
    const proj = newRepo("ads-linked-"), shared = fs.mkdtempSync(path.join(os.tmpdir(), "ads-shared-"));
    fs.mkdirSync(path.dirname(path.join(proj, name)), { recursive: true });
    fs.symlinkSync(shared, path.join(proj, name));
    const before = status(proj);
    const out = logged(() => addProject(proj, { local: true, noDocs: true })); // no docs: only the wiring can record the mode
    assert.match(out, new RegExp(`${name.replace(".", "\\.")} is a symlink`));
    assert.doesNotMatch(out, /alethe wired in|no exclude rule matches/);
    assert.deepEqual(fs.readdirSync(shared), []);
    assert.equal(fs.existsSync(path.join(proj, ".claude", "settings.local.json")), false, "no hooks without the skill");
    assert.equal(status(proj), before);
    // the mode is remembered: a plain run stays local too
    fs.writeFileSync(path.join(proj, "CLAUDE.md"), "# team\n");
    git(proj, "add", "-f", "CLAUDE.md");
    git(proj, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "docs");
    addProject(proj, { refresh: true });
    assert.equal(text(proj, "CLAUDE.md"), "# team\n");
    assert.deepEqual(fs.readdirSync(shared), []);
  }
});

test("add-project --local: a link to another place in the same repository is not written", { skip: process.platform === "win32" }, () => {
  const repo = newRepo("ads-mono-"), pkg = path.join(repo, "pkg");
  fs.mkdirSync(pkg);
  fs.symlinkSync("../shared-ai.md", path.join(pkg, "CLAUDE.md"));
  const out = logged(() => addProject(pkg, { local: true }));
  assert.match(out, /outside this folder; not written/);
  assert.equal(fs.existsSync(path.join(repo, "shared-ai.md")), false);
});

test("add-project --local: hooks and skill are all or nothing", () => {
  const proj = newRepo("ads-allornone-");
  fs.writeFileSync(path.join(proj, ".gitignore"), "!settings.local.json\n");
  commitAll(proj);
  assert.doesNotMatch(logged(() => addProject(proj, { local: true })), /alethe wired in/);
  assert.equal(fs.existsSync(path.join(proj, ".claude", "skills", "alethe")), false);
  assert.equal(status(proj), "");
});

test("add-project --refresh leaves a block with changed headings alone and says which one", () => {
  const cases = [
    ["### Rules\n", "### Rules of the project\n", /"### Rules \/ Regras" not found/],
    ["## Multi-agent orchestration", "my note\n## How we orchestrate", /Multi-agent orchestration.*not found/],
    ["<!-- BEGIN ALETHE ORCHESTRATION -->\n", "<!-- BEGIN ALETHE ORCHESTRATION -->\n```md\n## Multi-agent orchestration (old)\n```\nmy note\n", /more than once/],
    [/### Who does what[^\n]*/, "### Team\nmy text", /"### Team" is not from the template/],
    [/### How it plugs[^\n]*/, "### Our flow\nmy text", /"### Our flow" is not from the template/],
    ["### Rules\n", "### Rules\n- x\n### Depth of verification (mine)\n", /Depth of verification \(mine\)" appears more than once/],
  ];
  for (const [from, to, why] of cases) {
    const proj = newRepo("ads-renamed-");
    addProject(proj, {});
    const f = path.join(proj, "CLAUDE.md"), edited = text(proj, "CLAUDE.md").replace(from, () => to);
    assert.notEqual(edited, text(proj, "CLAUDE.md"));
    fs.writeFileSync(f, edited);
    const out = logged(() => addProject(proj, { refresh: true }));
    assert.match(out, why);
    assert.match(out, /CLAUDE\.md: not refreshed/);
    assert.equal(text(proj, "CLAUDE.md"), edited);
    assert.match(logged(() => removeProject(proj, {})), /edited by hand[^]*backup of the edited files: /);
  }
  const proj = newRepo("ads-renamed-agents-");
  addProject(proj, {});
  fs.writeFileSync(path.join(proj, "AGENTS.md"), text(proj, "AGENTS.md").replace("## Agents and orchestration", "my note\n## Workers"));
  const out = logged(() => addProject(proj, { refresh: true }));
  assert.match(out, /AGENTS\.md: block left as it is, heading "## Agents and orchestration/);
  assert.match(text(proj, "AGENTS.md"), /my note/);
});


test("model filter: drops small and special models, keeps MoE names and the general super-vl", async () => {
  const { rankModels } = await import("../lib/ninerouter.mjs");
  const good = ["moonshotai/kimi-k3.1-pro", "qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "poolside/laguna-xs-2.1"];
  const bad = ["qwen/qwen3-8b", "qwen/qwen3-1b", "nvidia/nemotron-3.5-embed-8b", "nvidia/nemotron-3-nano-30b", "qwen/qwen3-vl-30b", "nvidia/llama-4-nemotron-safety-guard"];
  assert.deepEqual(rankModels([...bad, ...good], 20).sort(), good.map((m) => `nvidia/${m}`).sort());
});

test("curator: when no known family passes it probes the rest of the catalogue; doctor reports a dead combo", async () => {
  const { comboCheck } = await import("../lib/doctor.mjs");
  const up = { up: true, nvidia: true, free: { name: "free" } };
  assert.equal(comboCheck(up, { alert: null }).ok, true);
  assert.deepEqual([comboCheck(up, { alert: "no healthy model passed; combo left unchanged" })].map((c) => [c.ok, c.fix, /no free model/.test(c.hint)]), [[false, undefined, true]]);
  assert.deepEqual([comboCheck({ up: true, nvidia: true }).ok, comboCheck({ up: true, nvidia: true }).fix], [false, "combo"]);
  assert.equal(comboCheck(null).ok, null);
  const probed = (ok) => ({ alert: "time budget (11 min) spent; 1 models not probed", after: ["a", "b"], probes: [{ model: "a", ok: false }, { model: "b", ok, tools: ok, latency: 2 }] });
  assert.deepEqual([comboCheck(up, probed(false)).ok, comboCheck(up, probed(true)).ok], [false, true], "all models of the combo failed, even if the run ended early");
  if (!python) return;
  const run = (healthy, { combo = ["nvidia/z/kimi-k2"], extra = "" } = {}) => {
    const state = fs.mkdtempSync(path.join(os.tmpdir(), "ads-cur2-"));
    pyRun(`import importlib.util,json,sqlite3,sys
spec=importlib.util.spec_from_file_location("curate", sys.argv[1]); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.STATE_DIR=sys.argv[2]; m.DB=sys.argv[2]+"/db.sqlite"; m.time.sleep=lambda s: None
c=sqlite3.connect(m.DB); c.execute("CREATE TABLE combos (name, models, updatedAt)")
c.execute("INSERT INTO combos VALUES (?,?,?)", ("free", sys.argv[4], "")); c.commit(); c.close()
m.router_key=lambda: "k"; m.http_json=lambda *a, **k: {"data":[{"id":i} for i in ["z/kimi-k2","z/brand-new","z/other-new-30b-a3b","z/embed-1","z/tiny-3b","z/gemma-12b"]]}
${extra}
good=json.loads(sys.argv[3]); seen=[]
def probe(mid, key):
    seen.append(mid); ok=mid in good
    return {"model":"nvidia/"+mid,"ok":ok,"tools":ok,"latency":1.0 if ok else None,"error":None}
m.probe=probe; m.main(); json.dump(seen, open(sys.argv[2]+"/seen.json","w"))`, path.join(REPO, "scripts", "model-curator", "curate.py"), state, JSON.stringify(healthy), JSON.stringify(combo));
    const read = (f) => JSON.parse(fs.readFileSync(path.join(state, f), "utf8"));
    return { ...read("status.json"), seen: read("seen.json") };
  };
  const other = run(["z/brand-new"]);
  assert.deepEqual([other.seen, other.after], [["z/kimi-k2", "z/brand-new", "z/other-new-30b-a3b"], ["nvidia/z/brand-new"]]);
  assert.match(other.alert, /outside the list/);
  const known = run(["z/kimi-k2", "z/brand-new"]);
  assert.deepEqual([known.seen, known.alert], [["z/kimi-k2"], null], "no second round when a known family works");
  const refill = run(["z/brand-new", "z/other-new-30b-a3b"], { combo: ["nvidia/z/brand-new"] });
  assert.deepEqual(refill.after, ["nvidia/z/brand-new", "nvidia/z/other-new-30b-a3b"], "a combo of outside models is refilled");
  const same = run(["z/brand-new"], { combo: ["nvidia/z/brand-new"] });
  assert.deepEqual([same.changed, same.alert], [false, null], "no alert on every run");
  const noList = run(["z/brand-new", "z/embed-1"], { extra: 'm.FAMILIES=[]; m.EXCLUDE=m.re.compile("$^")' });
  assert.deepEqual([noList.seen, noList.after], [["z/kimi-k2"], ["nvidia/z/kimi-k2"]], "no ranking file: nothing new is tried");
  const late = run(["z/brand-new"], { extra: "m.BUDGET=-1" });
  assert.deepEqual([late.seen, /time budget/.test(late.alert)], [[], true]);
  const none = run([]);
  assert.deepEqual([none.after, /^no healthy model/.test(none.alert)], [["nvidia/z/kimi-k2"], true]);
});
