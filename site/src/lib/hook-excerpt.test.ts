import { describe, expect, it } from "vitest";
import { denyRules, hookExcerpt } from "./hook-excerpt";

describe("hook excerpt", () => {
  it("shows the rules that deny a subagent, as complete code", async () => {
    const code = await hookExcerpt();
    expect(code).toMatch(/^let reason = null;\nif /);
    for (const rule of ['contains a path separator', "!PINNED.has(kind) && !CHEAP.has(d)", "would run on Opus", 'kind === "fork"', 'model.includes("fable")', 'model.includes("opus")']) expect(code).toContain(rule);
    expect(code.split("\n").length).toBeLessThanOrEqual(10);
    // parses on its own: no block left open
    expect(() => new Function("kind", "model", "opusOk", "d", "PINNED", "CHEAP", code)).not.toThrow();
  });

  it("is empty when the hook no longer has that shape", () => {
    expect(denyRules("export const x = 1;\n")).toBe("");
  });
});
