// Wire one project into the stack (idempotent, append-only), refresh its block, or unwire it.
// --local keeps every file it creates or changes out of version control (shared repositories).
import fs from "node:fs";
import path from "node:path";
import { aletheDir, installRecipe, recipeFile } from "./alethe.mjs";
import { IS_WIN, REPO, appendBlock, backup, backupLocation, home, log, p, python, readJSON, removeBlock, replaceBlock, run, writeJSON } from "./util.mjs";

const EXCLUDES = [".claude/skills/alethe", ".claude/settings.local.json", ".alethe/"];
const SKIP = new Set(["node_modules", ".git", ".venv", "dist", "build", ".next", ".turbo", ".alethe"]);
const BEGIN = "<!-- BEGIN ALETHE ORCHESTRATION -->";
const END = "<!-- END ALETHE ORCHESTRATION -->";
const AGENTS_HEADER = "# AGENTS.md\n\nFull project rules: `CLAUDE.md`.\n";
const LOCAL_MODE = "# agentic-dev-stack --local mode /"; // + repo prefix: how refresh/remove know the mode
const LOCAL_LINE = "# agentic-dev-stack --local"; // precedes each exclude line that --local added
// sections of the block the user writes in; --refresh keeps them (headings of every block version, EN and PT)
const USER_SECTIONS = { GATES: /^###\s+Gates\b/, UNITS: /^###\s+(Natural parallel units|Unidades naturais)/ };
// every heading of the block templates, EN and PT, current and older versions
const TEMPLATE_HEADINGS = /^(##\s+(Multi-agent orchestration|Orquestração multi-agente)|###\s+(Who does what|Depth of verification|How it plugs into|Gates \(checks|Natural parallel units|Commands \(|alethe recipe|Rules\s*$|Quem faz o quê|Profundidade da verificação|Integração com o fluxo|Unidades naturais de|Comandos \(|Receita alethe|Regras\s*$))/;
// auto-generated fallbacks are not user content: a later scan may replace them
const PLACEHOLDER = /^- (No check detected automatically\.|Single project: units = )[^\n]*$/;

const gitRoot = (d) => { const r = run("git", ["-C", d, "rev-parse", "--show-toplevel"], { noShell: true }); return r.code === 0 ? path.resolve(r.out) : null; };

function subRepos(root, depth = 2) {
  const found = [];
  const walk = (d, lvl) => {
    if (lvl && fs.existsSync(p(d, ".git"))) return found.push(d);
    if (lvl >= depth) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true }))
      if (e.isDirectory() && !e.isSymbolicLink() && !SKIP.has(e.name) && !e.name.startsWith(".")) walk(p(d, e.name), lvl + 1);
  };
  walk(root, 0);
  return found;
}

const makeTargets = (d) => fs.existsSync(p(d, "Makefile")) ? [...fs.readFileSync(p(d, "Makefile"), "utf8").matchAll(/^([a-zA-Z][\w-]*):/gm)].map((m) => m[1]) : [];
const pkgScripts = (d) => Object.keys(readJSON(p(d, "package.json")).scripts || {});
function pkgRunner(d) {
  for (const [lock, r] of [["pnpm-lock.yaml", "pnpm"], ["bun.lock", "bun run"], ["bun.lockb", "bun run"], ["yarn.lock", "yarn"]]) if (fs.existsSync(p(d, lock))) return r;
  return "npm run";
}

export function detectGates(root, dirs) {
  const wanted = new Set(["typecheck", "type-check", "lint", "test", "check", "verify", "test-e2e", "e2e"]);
  const gates = [];
  for (const d of dirs) {
    const label = d === root ? "" : `\`${path.relative(root, d).replace(/\\/g, "/")}/\`: `;
    const mk = makeTargets(d).filter((t) => wanted.has(t) || t.startsWith("test"));
    if (mk.length) { gates.push(label + mk.slice(0, 5).map((t) => `\`make ${t}\``).join(" · ")); continue; }
    const sc = pkgScripts(d).filter((s) => wanted.has(s) || /^(test|lint|typecheck)/.test(s));
    if (sc.length) { const r = pkgRunner(d); gates.push(label + sc.slice(0, 5).map((s) => `\`${r} ${s}\``).join(" · ")); continue; }
    if (fs.existsSync(p(d, "pyproject.toml")) || fs.existsSync(p(d, "requirements.txt"))) gates.push(label + "`pytest` · `ruff check .` (adjust if the project uses another runner)");
    else if (fs.existsSync(p(d, "Cargo.toml"))) gates.push(label + "`cargo test` · `cargo clippy`");
    else if (fs.existsSync(p(d, "go.mod"))) gates.push(label + "`go test ./...` · `go vet ./...`");
  }
  return gates.length ? gates : ["No check detected automatically. Write here the test/lint/typecheck commands that accept a worker's output."];
}

export function detectUnits(root, dirs) {
  const units = [];
  const mono = ["apps", "packages", "services", "libs"].filter((g) => fs.existsSync(p(root, g)));
  if (mono.length) units.push(mono.map((g) => `\`${g}/*\``).join(", ") + ": one builder per package, disjoint paths.");
  const sides = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.has(e.name) && /(front|back|web|api|mobile|admin|server|client)/i.test(e.name)).map((e) => e.name).sort();
  if (sides.length && !mono.length) units.push(sides.map((s) => `\`${s}/\``).join(", ") + ": full-stack feature = one builder per side, with the contract (API/types) defined by the lead first.");
  const repos = dirs.filter((d) => d !== root);
  if (repos.length) units.push(`Separate repos (${repos.map((r) => `\`${path.relative(root, r).replace(/\\/g, "/")}\``).join(", ")}): one builder per repo, each in a worktree of its own repo.`);
  return units.length ? units : ["Single project: units = feature folders/modules with disjoint file ownership."];
}

const WORKFLOW_SDD = `### How it plugs into the existing flow (Spec Kit + graphify + RTK)
- Spec Kit stays the flow. alethe joins mid-way without restarting: \`tasks.md\` becomes the units and the project checks become the gates.
- \`specify\`, \`clarify\`, \`plan\` and \`analyze\` stay with the lead (Opus). They are decisions; do not delegate them.
- \`implement\`:
  - independent \`[P]\` tasks -> playbook \`parallel-worktrees\` (one builder per task, isolated worktree, disjoint paths);
  - sequential tasks -> \`plan-execute\`;
  - final diff -> \`review-gate\` before calling it done.
`;
const WORKFLOW_PLAIN = `### How it plugs into the existing flow (graphify + RTK)
- Big task -> the lead writes a short plan with units and gates; independent units -> \`parallel-worktrees\`; final diff -> \`review-gate\`.
`;

function gitInfo(dir) {
  const r = run("git", ["-C", dir, "rev-parse", "--git-path", "info/exclude"], { noShell: true });
  if (r.code !== 0) return null;
  const prefix = run("git", ["-C", dir, "rev-parse", "--show-prefix"], { noShell: true }).out;
  const file = path.isAbsolute(r.out) ? r.out : p(dir, r.out);
  return { file, prefix, lines: fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [] };
}

function appendExclude(file, lines) {
  if (!lines.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const cur = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.appendFileSync(file, `${!cur || cur.endsWith("\n") ? "" : "\n"}${lines.join("\n")}\n`);
}

// exclude lines are gitignore patterns: a "[x]" or "*" in a folder name must be taken literally
const escapeGlob = (s) => s.replace(/[\\*?[\]]/g, "\\$&");
const excludeLine = (g, name) => `/${escapeGlob(g.prefix + name)}`;

function gitExclude(dir) {
  const g = gitInfo(dir);
  if (!g) return;
  const add = EXCLUDES.map((e) => excludeLine(g, e)).filter((e) => !g.lines.includes(e));
  appendExclude(g.file, add.length ? ["", "# agentic-dev-stack (local only)", ...add] : []);
}

// --local: remember the mode and exclude the docs we are about to create or change
function excludeLocal(dir, names = []) {
  const g = gitInfo(dir);
  if (!g) return;
  const mode = LOCAL_MODE + g.prefix;
  const add = g.lines.includes(mode) ? [] : [mode];
  for (const n of names) { const line = excludeLine(g, n); if (!g.lines.includes(line)) add.push(LOCAL_LINE, line); }
  appendExclude(g.file, add);
}

const isLocal = (dirs) => dirs.some((d) => { const g = gitInfo(d); return !!g && g.lines.includes(LOCAL_MODE + g.prefix); });

const sameFile = (a, b) => {
  if (path.resolve(a) === path.resolve(b)) return true;
  try { const x = fs.statSync(a), y = fs.statSync(b); return x.dev === y.dev && x.ino === y.ino; } catch { return false; }
};

// tracked by git, directly or (followLink) through a symlink. On a case-insensitive filesystem a tracked
// claude.md is the same file as CLAUDE.md.
// where a symlink leads, also when the target does not exist yet (fs.realpathSync throws then)
function linkEnd(file) {
  let f = file;
  for (let i = 0; i < 20; i++) {
    try { return fs.realpathSync(f); } catch { /* dangling, or not there */ }
    let to;
    try { to = fs.readlinkSync(f); } catch { break; }
    f = path.resolve(path.dirname(f), to);
  }
  let base = path.dirname(f), rest = path.basename(f);
  while (!fs.existsSync(base) && path.dirname(base) !== base) { rest = p(path.basename(base), rest); base = path.dirname(base); }
  return p(fs.realpathSync(base), rest);
}

function isTracked(file, followLink = false) {
  const check = (f) => {
    const dir = path.dirname(f), base = path.basename(f);
    if (!fs.existsSync(dir)) return false;
    const r = run("git", ["-C", dir, "ls-files", "-z", "--", `:(icase,literal)${base}`], { noShell: true });
    const names = r.code === 0 ? r.out.split("\0").filter(Boolean).map((n) => n.split("/")[0]) : [];
    if (!names.length) return false;
    return names.some((n) => n === base || sameFile(p(dir, n), f))
      || run("git", ["-C", dir, "config", "--bool", "core.ignorecase"], { noShell: true }).out === "true";
  };
  if (check(file)) return true;
  if (!followLink) return false;
  return check(linkEnd(file));
}

// Body of one "###" section of our block in `file`. It ends only at a heading the template itself has, so
// headings the user adds stay inside it; "#" lines inside code fences are not headings.
function sectionBody(file, heading) {
  if (!fs.existsSync(file)) return null;
  const cur = fs.readFileSync(file, "utf8");
  const i = cur.indexOf(BEGIN), j = i < 0 ? -1 : cur.indexOf(END, i);
  if (j < 0) return null;
  let fence = false, body = null;
  for (const l of cur.slice(i, j).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence && body && TEMPLATE_HEADINGS.test(l)) break;
    if (body) body.push(l);
    else if (!fence && heading.test(l)) body = [];
  }
  return body ? body.join("\n").trim() : null;
}

// --local: is git going to ignore `name`? A shared .gitignore negation (!*.md) beats info/exclude.
function ignored(dir, name) {
  if (!gitInfo(dir)) return true;
  if (run("git", ["-C", dir, "check-ignore", "-q", "--", name], { noShell: true }).code === 0) return true;
  const why = run("git", ["-C", dir, "check-ignore", "-v", "--no-index", "--", name], { noShell: true }).out.split("\t")[0];
  log.warn(`${p(dir, name)}: not created or changed (--local): git would not ignore it (${why ? `re-included by ${why}` : "no exclude rule matches it"})`);
  return false;
}

// a symlinked doc is written through: the file it points to (inside the same folder tree) must be ignored too
function linkTarget(dir, name) {
  try {
    const rel = path.relative(fs.realpathSync(dir), linkEnd(p(dir, name))).replace(/\\/g, "/");
    return rel !== name && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : null;
  } catch { return null; }
}

// --local never edits a tracked doc; say so when one still holds a block from a non-local wiring
function warnTrackedBlock(dir, name) {
  const file = p(dir, name);
  if (!fs.existsSync(file) || !fs.readFileSync(file, "utf8").includes(BEGIN) || !isTracked(file, true)) return;
  log.warn(`${file}: tracked by git and still holds an orchestration block; --local does not edit it, remove the block by hand`);
}

const entryExists = (f) => { try { fs.lstatSync(f); return true; } catch { return false; } };

// info/exclude is shared by every worktree of a repo: the top folders of the other ones
function otherWorktrees(dir) {
  const top = gitRoot(dir);
  const r = run("git", ["-C", dir, "worktree", "list", "--porcelain"], { noShell: true });
  return { top, others: r.code !== 0 || !top ? [] : r.out.split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9)).filter((w) => fs.existsSync(w) && !sameFile(w, top)) };
}

const isWired = (d) => entryExists(p(d, ".claude", "skills", "alethe"))
  || ["CLAUDE.md", "AGENTS.md", "CLAUDE.local.md"].some((f) => { const x = p(d, f); return fs.existsSync(x) && fs.readFileSync(x, "utf8").includes(BEGIN) && !isTracked(x, true); });

// The template puts its "##" heading right after BEGIN; anything in between was written by the user
// (or by an agent that appended notes in the wrong place), so --refresh must not drop it.
// Headings every version of our blocks has, EN and PT. A refresh finds the user's text by them.
const CLAUDE_HEADINGS = [
  ["## Multi-agent orchestration / Orquestração multi-agente", /^##\s+(Multi-agent orchestration|Orquestração multi-agente)/],
  ["### Gates", USER_SECTIONS.GATES],
  ["### Natural parallel units / Unidades naturais", USER_SECTIONS.UNITS],
  ["### Rules / Regras", /^###\s+(Rules|Regras)\s*$/],
];
const AGENTS_HEADINGS = [["## Agents and orchestration / Agentes e orquestração", /^##\s+(Agents and orchestration|Agentes e orquestração)/]];

// null when the block in `file` can be refreshed; else what the user changed in its headings.
// Headings of the user are fine inside Gates and units, and above the first heading of the template.
function changedHeading(file) {
  if (!fs.existsSync(file)) return null;
  const cur = fs.readFileSync(file, "utf8");
  const i = cur.indexOf(BEGIN), j = i < 0 ? -1 : cur.indexOf(END, i);
  if (j < 0) return null;
  const all = cur.slice(i, j).split(/\r?\n/);
  let fence = false;
  const heads = all.filter((l) => { if (/^\s*(```|~~~)/.test(l)) fence = !fence; return !fence && /^#{2,3}\s/.test(l); });
  const expected = heads.some((l) => CLAUDE_HEADINGS.some(([, re]) => re.test(l))) ? CLAUDE_HEADINGS : AGENTS_HEADINGS;
  for (const [name, re] of expected) {
    if (!heads.some((l) => re.test(l))) return `heading "${name}" not found`;
    // a copy inside a code fence would also mislead the search for the user's text
    if (all.filter((l) => re.test(l)).length > 1) return `heading "${name}" appears more than once`;
  }
  const seen = new Set();
  let started = false, inUserSection = false;
  for (const l of heads) {
    const known = l.match(TEMPLATE_HEADINGS)?.[0] || (AGENTS_HEADINGS[0][1].test(l) ? l : null);
    if (known) {
      if (seen.has(known)) return `heading "${l.trim()}" appears more than once`;
      seen.add(known);
      started = true;
      inUserSection = Object.values(USER_SECTIONS).some((re) => re.test(l));
    } else if (started && !inUserSection) return `heading "${l.trim()}" is not from the template`;
  }
  return null;
}

function textBeforeHeading(file) {
  if (!fs.existsSync(file)) return "";
  const cur = fs.readFileSync(file, "utf8");
  const i = cur.indexOf(BEGIN), j = i < 0 ? -1 : cur.indexOf(END, i);
  if (j < 0) return "";
  const body = cur.slice(i + BEGIN.length, j), h = body.search(/^## (Multi-agent orchestration|Orquestração multi-agente|Agents and orchestration|Agentes e orquestração)/m);
  return h < 0 ? "" : body.slice(0, h).trim();
}

function wireDir(d, dryRun, local) {
  const link = p(d, ".claude", "skills", "alethe");
  const py = python() || (IS_WIN ? "python" : "python3");
  const hook = `${py} -S "${p(aletheDir(), "scripts", "hook.py")}"`;
  if (dryRun) return true;
  const sp = p(d, ".claude", "settings.local.json");
  if (local) {
    excludeLocal(d); // first: later runs must know the mode even when nothing is installed here
    // git does not look behind a symlinked folder, so it cannot say whether files written there stay private
    const linked = [".claude", ".claude/skills"].find((f) => { try { return fs.lstatSync(p(d, f)).isSymbolicLink(); } catch { return false; } });
    if (linked && gitInfo(d)) { log.warn(`${d}: ${linked} is a symlink; skill and hooks not installed (--local). Make it a real folder and run this again`); return false; }
    gitExclude(d);
    if (isTracked(link) || isTracked(sp, true)) { log.warn(`${d}: .claude/skills/alethe or settings.local.json is tracked by git; left untouched (--local)`); return false; }
    // all or nothing: hooks without the skill (or the other way round) are of no use
    if (![".claude/skills/alethe", ".claude/settings.local.json"].map((f) => ignored(d, f)).every(Boolean)) return false;
    ignored(d, ".alethe/run"); // alethe creates it later: warn now
  }
  fs.mkdirSync(path.dirname(link), { recursive: true });
  try { if (fs.lstatSync(link).isSymbolicLink()) fs.rmSync(link); } catch { /* absent */ }
  if (!fs.existsSync(link)) {
    try { fs.symlinkSync(aletheDir(), link, IS_WIN ? "junction" : "dir"); }
    catch { fs.cpSync(aletheDir(), link, { recursive: true }); log.warn(`symlink not allowed here; copied alethe into ${link}`); }
  }
  const cfg = readJSON(sp);
  cfg.hooks = cfg.hooks || {};
  for (const [ev, to] of [["UserPromptSubmit", 10], ["PostToolUse", 5]]) {
    const lst = (cfg.hooks[ev] = cfg.hooks[ev] || []);
    if (!lst.some((e) => (e.hooks || []).some((h) => String(h.command || "").includes("alethe") && String(h.command).includes("hook.py"))))
      lst.push({ hooks: [{ type: "command", command: hook, timeout: to }] });
  }
  writeJSON(sp, cfg);
  if (!local) gitExclude(d);
  return true;
}

// a git clone on Windows may check the templates out with CRLF: never write mixed line endings
const template = (dir, name) => fs.readFileSync(p(dir, name), "utf8").replace(/\r\n/g, "\n");
const resolveDir = (project) => path.resolve(project.replace(/^~(?=$|[\\/])/, home()));

export function addProject(project, { dryRun = false, noDocs = false, refresh = false, local = false, lang = "en" } = {}) {
  const root = resolveDir(project);
  if (!fs.existsSync(root)) throw new Error(`not found: ${root}`);
  if (!fs.existsSync(aletheDir()) && !dryRun) throw new Error("alethe not installed; run: npx agentic-dev-stack install --workers");
  const repos = gitRoot(root) ? [] : subRepos(root);
  const useLocal = local || isLocal([root, ...repos]);
  const wired = [root, ...repos].filter((d) => wireDir(d, dryRun, useLocal));
  if (!dryRun && !fs.existsSync(recipeFile())) installRecipe(lang);
  if (wired.length) log.ok(`alethe wired in: ${wired.map((d) => path.relative(root, d) || ".").join(", ")}`);
  if (noDocs) return;

  const dirs = [root, ...repos];
  const tdir = p(REPO, "templates", lang === "pt-BR" ? "pt-BR" : "");
  const sdd = fs.existsSync(p(root, ".specify")) || fs.existsSync(p(root, "specs"));
  // --local never writes into a tracked doc: its block goes to CLAUDE.local.md
  const target = (d, name) => (useLocal && isTracked(p(d, name), true) ? "CLAUDE.local.md" : name);
  const claudeName = target(root, "CLAUDE.md");
  const detected = { GATES: detectGates(root, dirs), UNITS: detectUnits(root, dirs) };
  const section = (key) => {
    const old = refresh ? [claudeName, "CLAUDE.md"].map((f) => sectionBody(p(root, f), USER_SECTIONS[key])).find(Boolean) : null;
    return old && !PLACEHOLDER.test(old) ? old : detected[key].map((x) => `- ${x}`).join("\n");
  };
  // replacer functions: user text may contain "$"
  const block = template(tdir, "project-claude-block.md")
    .replace("{{WORKFLOW_SECTION}}", lang === "pt-BR" ? (sdd ? WORKFLOW_SDD_PT : WORKFLOW_PLAIN_PT) : (sdd ? WORKFLOW_SDD : WORKFLOW_PLAIN))
    .replace("{{GATES}}", () => section("GATES"))
    .replace("{{UNITS}}", () => section("UNITS"));
  const agents = template(tdir, "project-agents-block.md");
  if (useLocal) for (const d of dirs) for (const f of ["CLAUDE.md", "AGENTS.md"]) warnTrackedBlock(d, f);
  if (dryRun && refresh) for (const f of [claudeName, target(root, "AGENTS.md")]) { const c = changedHeading(p(root, f)); if (c) log.warn(`${f}: the real run would leave the block as it is, ${c}`); }
  if (dryRun) { console.log(`\n--- block that would be ${refresh ? "written" : "appended"} to ${claudeName} ---\n` + block); return; }
  // --refresh rewrites only our block (between BEGIN/END); everything else in the file is untouched
  const put = (file, text, header) => {
    if (refresh) {
      const changed = changedHeading(file);
      if (changed) {
        log.warn(`${file}: block left as it is, ${changed}. Undo that change, or move your text out and delete the block, then run --refresh again`);
        return "not refreshed";
      }
      const own = textBeforeHeading(file);
      if (own) log.info(`${path.basename(file)}: text of yours right after the BEGIN marker was moved above the block`);
      const r = replaceBlock(file, own ? `${own}\n\n${text}` : text, BEGIN, END);
      if (r !== "missing") return r;
    }
    return appendBlock(file, text, BEGIN, header);
  };
  const write = (d, name, text, header) => {
    const file = target(d, name);
    if (file === "CLAUDE.local.md" && isTracked(p(d, file), true)) return `${file}: tracked by git, not touched`;
    const end = linkEnd(p(d, file));
    if (useLocal) {
      const inside = !path.relative(fs.realpathSync(d), end).startsWith("..");
      let near = path.dirname(end);
      while (!fs.existsSync(near)) near = path.dirname(near);
      if (!inside && gitRoot(near)) { log.warn(`${p(d, file)}: links to ${end}, in a git repository but outside this folder; not written (--local)`); return `${file}: not written`; }
      const names = [file, linkTarget(d, file)].filter(Boolean);
      excludeLocal(d, names);
      if (!names.every((n) => ignored(d, n))) return `${file}: not written`;
    }
    fs.mkdirSync(path.dirname(end), { recursive: true }); // a link may point into a folder that does not exist yet
    return `${file}: ${put(p(d, file), text, file === name ? header : `# ${path.basename(d)}\n`)}`;
  };
  const r1 = write(root, "CLAUDE.md", block, `# ${path.basename(root)}\n`);
  // one block per file: when both docs are one file (symlink, or both tracked -> CLAUDE.local.md), it keeps the
  // full block, which includes the worker rules
  const r2 = sameFile(p(root, claudeName), p(root, target(root, "AGENTS.md")))
    ? "AGENTS.md: same file or tracked, covered by the block above" : write(root, "AGENTS.md", agents, AGENTS_HEADER);
  log.ok(`${r1} | ${r2}`);
  if (r1.endsWith(": skip")) log.info("Block already present. Use --refresh to regenerate it (gates, units, Spec Kit) without touching the rest of the file.");
  for (const sub of repos) if (fs.existsSync(p(sub, "AGENTS.md"))) log.ok(`${path.relative(root, sub)}/${write(sub, "AGENTS.md", agents)}`);
  if (refresh && backupLocation()) log.info(`backup of the edited files: ${backupLocation()}`);
  log.info(`Review the block at the end of ${claudeName}: gates and units were auto-detected.`);
}

const WORKFLOW_SDD_PT = `### Integração com o fluxo que já existe (Spec Kit + graphify + RTK)
- O Spec Kit continua sendo o fluxo. O alethe entra no meio sem recomeçar: \`tasks.md\` vira as unidades e os checks do projeto viram os gates.
- \`specify\`, \`clarify\`, \`plan\` e \`analyze\` ficam com o lead (Opus). São decisões e não se delegam.
- \`implement\`:
  - tasks \`[P]\` independentes -> playbook \`parallel-worktrees\` (1 builder por task, worktree isolada, paths disjuntos);
  - tasks sequenciais -> \`plan-execute\`;
  - diff final -> \`review-gate\` antes de declarar pronto.
`;
const WORKFLOW_PLAIN_PT = `### Integração com o fluxo que já existe (graphify + RTK)
- Tarefa grande -> o lead escreve um plano curto com unidades e gates; unidades independentes -> \`parallel-worktrees\`; diff final -> \`review-gate\`.
`;

// Undo add-project: remove our blocks, the alethe link, our hook entries and our git-exclude lines.
export function removeProject(project, { dryRun = false } = {}) {
  const root = resolveDir(project);
  if (!fs.existsSync(root)) throw new Error(`not found: ${root}`);
  const dirs = [root, ...(gitRoot(root) ? [] : subRepos(root))];
  const tag = dryRun ? "(dry-run) " : "";
  const local = isLocal(dirs);
  for (const d of dirs) {
    const rel = path.relative(root, d) || ".";
    for (const f of ["CLAUDE.md", "AGENTS.md", "CLAUDE.local.md"]) {
      if (local && isTracked(p(d, f), true)) { warnTrackedBlock(d, f); continue; }
      const header = f === "AGENTS.md" ? AGENTS_HEADER : `# ${path.basename(d)}\n`;
      const own = textBeforeHeading(p(d, f));
      if (own) {
        log.info(`${tag}${rel}/${f}: text of yours right after the BEGIN marker is kept`);
        if (!dryRun) { backup(p(d, f)); const cur = fs.readFileSync(p(d, f), "utf8"), i = cur.indexOf(BEGIN), k = cur.indexOf(own, i); fs.writeFileSync(p(d, f), `${cur.slice(0, i)}${own}\n\n${BEGIN}\n${cur.slice(k + own.length)}`); }
      }
      const changed = changedHeading(p(d, f));
      const r = removeBlock(p(d, f), BEGIN, END, { dryRun, createdHeader: header });
      if (r !== "missing") log.ok(`${tag}${rel}/${f}: ${r}`);
      if (changed && !dryRun) log.warn(`${rel}/${f}: the block had been edited by hand (${changed}); see the backup below`);
    }
    const link = p(d, ".claude", "skills", "alethe");
    try {
      const st = fs.lstatSync(link);
      if (st.isSymbolicLink()) { if (!dryRun) { try { fs.unlinkSync(link); } catch { fs.rmdirSync(link); } } log.ok(`${tag}${rel}/.claude/skills/alethe link removed`); }
      else if (fs.existsSync(p(link, "scripts", "hook.py"))) { if (!dryRun) fs.rmSync(link, { recursive: true, force: true }); log.ok(`${tag}${rel}/.claude/skills/alethe copy removed`); }
    } catch { /* absent */ }
    const sp = p(d, ".claude", "settings.local.json");
    if (fs.existsSync(sp)) {
      const cfg = readJSON(sp);
      let changed = false;
      for (const ev of Object.keys(cfg.hooks || {})) {
        const before = JSON.stringify(cfg.hooks[ev]);
        cfg.hooks[ev] = cfg.hooks[ev].map((e) => ({ ...e, hooks: (e.hooks || []).filter((h) => !(String(h.command || "").includes("alethe") && String(h.command).includes("hook.py"))) })).filter((e) => e.hooks.length);
        if (!cfg.hooks[ev].length) delete cfg.hooks[ev];
        if (JSON.stringify(cfg.hooks[ev]) !== before) changed = true;
      }
      if (cfg.hooks && !Object.keys(cfg.hooks).length) delete cfg.hooks;
      if (changed && !dryRun) { backup(sp); Object.keys(cfg).length ? writeJSON(sp, cfg) : fs.rmSync(sp); }
      if (changed) log.ok(`${tag}${rel}/.claude/settings.local.json: alethe hooks removed`);
    }
    const g = gitInfo(d);
    if (g && fs.existsSync(g.file)) {
      const cur = fs.readFileSync(g.file, "utf8");
      const { top, others } = otherWorktrees(d);
      const rel2 = (l) => l.slice(1).replace(/\\(.)/g, "$1");
      // another worktree still needs the line
      const needed = (l) => others.some((w) => entryExists(p(w, rel2(l))));
      const wiredElsewhere = others.some((w) => isWired(p(w, g.prefix)));
      // --local: a file that survives the removal stays excluded, so it never shows up in a shared repo
      const gone = (l) => l.startsWith(excludeLine(g, "")) && !entryExists(p(top || d, rel2(l))) && !needed(l);
      const lines = cur.split("\n");
      const drop = new Set();
      lines.forEach((l, i) => {
        if (l === "# agentic-dev-stack (local only)" || l === LOCAL_MODE + g.prefix) { if (!wiredElsewhere) drop.add(i); }
        else if (l === LOCAL_LINE && gone(lines[i + 1] || "")) drop.add(i).add(i + 1);
        else if (EXCLUDES.some((e) => l.startsWith("/") && l.endsWith(e)) && (local ? gone(l) : !needed(l))) drop.add(i);
      });
      const next = lines.filter((_, i) => !drop.has(i)).join("\n").replace(/\n{3,}/g, "\n\n");
      if (next !== cur) { if (!dryRun) fs.writeFileSync(g.file, next); log.ok(`${tag}${rel}: git exclude lines removed`); }
    }
  }
  if (!dryRun && backupLocation()) log.info(`backup of the edited files: ${backupLocation()}`);
}
