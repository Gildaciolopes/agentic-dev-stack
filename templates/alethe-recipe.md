# alethe recipe (exact commands, no guessing)

Read before the first alethe command in a project wired by agentic-dev-stack. Run these from the project root; the user does not need to remember them.

## Commands
- Before big work and after compaction: `python3 .claude/skills/alethe/scripts/orchestrate.py status` and `... usage`.
- More than 2 parallel workers, or an expensive unit: show the `dry-run` (playbook, workers, models, estimate, quota) and wait for an ok.
- When an orchestration ends: run `report` and show its output.
- Shortcuts the user may type: `/alethe <task>` · `/alethe status` · `/alethe report html` · `/alethe usage` · `/alethe editor` · `/alethe off`.

## Recipe
```bash
A=.claude/skills/alethe/scripts/orchestrate.py
python3 $A usage --refresh-claude --refresh-agy   # real quota before the first wave (otherwise "unknown")
python3 $A playbook --pick                         # pick the playbook
python3 $A new "<title>" --playbook <id> --why "<one line>" --lead claude:opus
python3 $A scaffold <strategy> --workers N         # prints the plan JSON; save it outside the repo
python3 $A validate <plan.json> && python3 $A dry-run <plan.json>
python3 $A run <plan.json> --in current --detach && python3 $A wait --timeout 540
python3 $A report
```
- `scaffold` takes a **strategy** (`economy|balanced|quality|research|parallel|rescue`), not a playbook name. Mapping: `plan-execute`->`economy` · `parallel-worktrees`->`parallel` · `review-gate`->`research` (reviewers) and `economy` (fix) · `cascade`->`economy`.
- A worker's `mode` only accepts `"read-only"` or `"write"`.
- `status` before the first wave answers `no runs found`. That is normal: no orchestration yet.
- Reviews: write the full diff with `git diff <base>...HEAD > .alethe/review.diff` (git-excluded) and have the reviewer read that file. Never hand-filter a diff: it causes false "missing file" findings.
- Every agy brief ends with: "Use only file-read tools, never shell. Do NOT create a plan nor ask for approval; execute directly and end with STATUS/SUMMARY."
- Native subagents (Agent tool): only `scout`, `builder` or `reviewer`, or a generic type with `model: "haiku"`/`"sonnet"`. The `agent-model-guard` hook blocks the rest (Explore/general-purpose without a model, fork, opus unless the project's `.claude/model-policy.json` allows it).
- Worktrees in the session temp folder are allowed (`trust.cwdRoots`).
