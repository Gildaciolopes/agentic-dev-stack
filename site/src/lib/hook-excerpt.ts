import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The deny rules of the hook, read from the repo at build time so they never drift:
 * from "let reason" to the last one-line rule, which is always complete code.
 */
export function denyRules(source: string): string {
  const lines = source.split("\n");
  const start = lines.findIndex((l) => /^ {2}let reason = null;/.test(l));
  if (start < 0) return "";
  let end = start + 1;
  while (/^ {2}(else )?if \(.*[;}]\s*$/.test(lines[end] ?? "")) end++;
  return end - start < 2 ? "" : lines.slice(start, end).map((l) => l.replace(/^ {2}/, "")).join("\n");
}

export async function hookExcerpt(): Promise<string> {
  try {
    return denyRules(await readFile(path.join(process.cwd(), "..", "hooks", "agent-model-guard.mjs"), "utf8"));
  } catch {
    return "";
  }
}
