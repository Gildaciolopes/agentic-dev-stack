<!-- BEGIN AGENTIC-DEV-STACK -->
# Orchestration: delegate when it pays
- Heavy reading whose raw output you do not need → `scout` (haiku).
- A planned, self-contained unit with its own check → `builder` (sonnet). Independent units run in parallel with `isolation: "worktree"`; in a big build, delegate this way from the first phase.
- A diff that is large or touches data, auth, money, migrations or public contracts → `reviewer` (sonnet). Give it the task and the diff, not your conclusion; its findings are claims to check.
- Small, coupled or ambiguous work → do it yourself.

## Limits
- Hook `~/.claude/hooks/agent-model-guard.mjs` denies Agent calls that would run on Opus or Fable (generic types without `model: haiku|sonnet`, explicit opus, fork). Allowed without a model: the stack's subagents and agents whose own definition sets haiku or sonnet. Default subagent model = sonnet (`CLAUDE_CODE_SUBAGENT_MODEL`).
- Exceptions: a project's `.claude/model-policy.json` with `{"allow_opus_subagents": true}` allows Opus subagents there (Fable and fork stay denied; a generic agent still needs a model, unless `CLAUDE_CODE_SUBAGENT_MODEL` covers it); `ALLOW_OPUS_SUBAGENT=1` at start turns the guard off.
- Secrets (`.env*`, keys, credentials JSON) never go into briefs, plans or `seedPaths`.
- Projects with `.claude/skills/alethe` → follow that project's "Multi-agent orchestration (alethe)" section. Config: `~/.config/alethe/` (Windows: `%APPDATA%\Alethe\`); canonical skill: `~/.agents/skills/alethe` (audited commit in `.audited-commit`).
<!-- END AGENTIC-DEV-STACK -->
