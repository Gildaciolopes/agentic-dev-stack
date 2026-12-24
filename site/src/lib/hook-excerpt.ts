import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The deny rules of the hook, read from the repo at build time so they never drift:
 * the one-line rules after "let reason", then the rule for a generic agent with no cheap model.
 * The result is always complete code.
 */
export function denyRules(source: string): string {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((l) => /^ {2}let reason = null;/.test(l));
  if (start < 0) return "";
  let end = start + 1;
  while (/^ {2}(else )?if \(.*[;}]\s*$/.test(lines[end] ?? "")) end++;
  const generic = lines.findIndex((l, i) => i >= end && /else if \(!PINNED\.has\(kind\) && !CHEAP\.has\(d\)\)$/.test(l));
  if (end - start < 2 || generic < 0) return "";
  return [
    ...lines.slice(start, end).map((l) => l.replace(/^ {2}/, "")),
    "// no model in the call: d is the one in the agent's own definition",
    lines[generic].replace(/^.*?else /, ""),
    `  ${lines[generic + 1].trim()}`,
  ].join("\n");
}

export async function hookExcerpt(): Promise<string> {
  try {
    return denyRules(await readFile(path.join(process.cwd(), "..", "hooks", "agent-model-guard.mjs"), "utf8"));
  } catch {
    return "";
  }
}
