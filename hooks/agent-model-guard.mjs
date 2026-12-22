#!/usr/bin/env node
// PreToolUse guard for Claude Code's Agent tool: no subagent may silently run on Opus/Fable.
// Generic subagents (general-purpose, Explore, Plan) inherit the main session model, so on an
// Opus session they run on Opus unless a cheap model is passed. A rule in CLAUDE.md is not
// enforcement; this hook is.
//
// Allowed: scout / builder / reviewer (model pinned in frontmatter), helper agents with their own
//          definitions, an agent whose definition (.claude/agents/<name>.md, project then home) sets
//          haiku or sonnet, and any agent type WITH model "haiku" | "sonnet".
// Denied:  generic types without a cheap model, explicit opus/fable, fork (inherits the lead) and
//          agent names with path separators.
// Project policy: .claude/model-policy.json with {"allow_opus_subagents": true} also allows opus
//          and agents without a model whose definition says haiku/sonnet/opus. A generic agent without a model
//          and without a definition needs CLAUDE_CODE_SUBAGENT_MODEL=haiku|sonnet|opus (Explore/Plan ignore
//          it: explicit model). Never fable or fork.
// scout/builder/reviewer are denied when a definition of theirs says opus, fable or inherit.
// Escape hatch for a deliberate exception: start claude with ALLOW_OPUS_SUBAGENT=1.
// Extra pinned agents: AGENT_GUARD_ALLOW="my-agent,other-agent".
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PINNED = new Set(["scout", "builder", "reviewer", "claude-code-guide", "web-fetch", "statusline-setup",
  ...(process.env.AGENT_GUARD_ALLOW || "").split(",").map((s) => s.trim()).filter(Boolean)]);
const CHEAP = new Set(["haiku", "sonnet"]);
const STACK = new Set(["scout", "builder", "reviewer"]);
const ALLOWED_WITH_POLICY = /haiku|sonnet|opus/;

// Unreadable or malformed files count as absent: the hook must never crash.
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
function allowsOpus(root) {
  if (!root) return false;
  // trim() also drops a BOM
  try { return JSON.parse(read(path.join(root, ".claude", "model-policy.json")).trim()).allow_opus_subagents === true; } catch { return false; }
}
// null when there is no definition, "" when it sets no model
function definitionModel(kind, dirs) {
  for (const d of dirs) {
    const text = read(path.join(d, ".claude", "agents", `${kind}.md`));
    if (text === null) continue;
    const front = text.trimStart().match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    return (front.match(/^model:[ \t]*["']?([^"'#\r\n]*)/m)?.[1] || "").trim().toLowerCase();
  }
  return null;
}

export function decide(input, env = process.env) {
  if (env.ALLOW_OPUS_SUBAGENT === "1") return null;
  const ti = (input && input.tool_input) || {};
  const kind = String(ti.subagent_type || "general-purpose").trim();
  const model = String(ti.model || "").trim().toLowerCase();
  const cwd = input && typeof input.cwd === "string" ? input.cwd : "";
  const root = env.CLAUDE_PROJECT_DIR || cwd;
  const opusOk = allowsOpus(root);
  const defined = () => definitionModel(kind, [root, env.HOME || env.USERPROFILE || os.homedir()].filter(Boolean));
  let reason = null;
  if (/[\\/]/.test(kind)) reason = `subagent_type '${kind}' contains a path separator.`;
  else if (kind === "fork") reason = "fork inherits the main session model (Opus).";
  else if (model.includes("fable")) reason = "explicit model 'fable' is never allowed for a subagent.";
  else if (model.includes("opus")) { if (!opusOk) reason = `explicit model '${model}' would run the subagent on Opus.`; }
  else if (!CHEAP.has(model)) {
    if (model) { if (!PINNED.has(kind)) reason = `subagent_type '${kind}' with unknown model '${model}'.`; }
    else {
      const d = defined() || "";
      if (opusOk) {
        if (d && !ALLOWED_WITH_POLICY.test(d)) reason = `subagent_type '${kind}' is defined with model '${d}'.`;
        else if (!d && !PINNED.has(kind) && (kind === "Explore" || kind === "Plan" || !ALLOWED_WITH_POLICY.test(String(env.CLAUDE_CODE_SUBAGENT_MODEL || "").toLowerCase())))
          reason = `subagent_type '${kind}' without a model could inherit the session model (Fable): pass one.`;
      } else if (STACK.has(kind)) {
        if (/opus|fable|inherit/.test(d)) reason = `subagent_type '${kind}' is defined with model '${d}'.`;
        else if (defined() === "" && !CHEAP.has(String(env.CLAUDE_CODE_SUBAGENT_MODEL || "").trim().toLowerCase())) reason = `subagent_type '${kind}' is defined without a model and would inherit the session model.`;
      } else if (!PINNED.has(kind) && !CHEAP.has(d))
        reason = `subagent_type '${kind}' without a cheap model (got 'none') would run on Opus.`;
    }
  }
  if (!reason) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `Blocked by agent-model-guard: ${reason} Use subagent \`scout\` (read-only, haiku), \`builder\` (implementation, sonnet), ` +
        "`reviewer` (review, sonnet), or pass model: \"haiku\"/\"sonnet\". For several units or other providers (agy/codex/opencode) " +
        "use alethe: python3 .claude/skills/alethe/scripts/orchestrate.py (see the 'alethe' section of CLAUDE.md). Opus stays with the lead.",
    },
  };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop());
if (isMain) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => (raw += c));
  process.stdin.on("end", () => {
    let input = {};
    try { input = JSON.parse(raw || "{}"); } catch { process.exit(0); }
    const out = decide(input);
    if (out) process.stdout.write(JSON.stringify(out));
    process.exit(0);
  });
}
