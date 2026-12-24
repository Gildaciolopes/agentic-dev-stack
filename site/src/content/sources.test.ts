import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import GithubSlugger from "github-slugger";
import { describe, expect, it } from "vitest";
import landingB from "@messages/en/landing-b.json";

const repo = path.join(process.cwd(), "..");
const messages = path.join(process.cwd(), "messages", "en");
const FILE = String.raw`(?:src/)?[\w./-]+\.(?:md|mjs|json|js|py|yml|html|tsx|ts|sh|ps1|template|example)\b`;

function anchors(file: string): Set<string> {
  const slugger = new GithubSlugger();
  const out = new Set<string>();
  let fence = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const heading = !fence && /^#{1,6} +(.*)/.exec(line);
    if (heading) out.add(slugger.slug(heading[1].replace(/`|\*\*/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")));
  }
  return out;
}

const sources = readdirSync(messages).flatMap((f) =>
  Object.entries((JSON.parse(readFileSync(path.join(messages, f), "utf8"))._sources ?? {}) as Record<string, string>).map(([key, value]) => ({ id: `${f} ${key}`, value })),
);

describe("_sources", () => {
  it("point to files and headings that exist, never to line numbers", () => {
    const broken: string[] = [];
    let checked = 0;
    for (const { id, value } of sources) {
      if (new RegExp(`${FILE}(?:#[\\w-]+)?:\\d|(^|[\\s(]):\\d|\\blines? \\d`).test(value)) broken.push(`${id}: line number`);
      for (const [, name, hash] of value.matchAll(new RegExp(`(${FILE})(?:#([\\w-]+))?`, "g"))) {
        checked++;
        const file = [repo, process.cwd()].map((d) => path.join(d, name)).find(existsSync);
        if (!file) broken.push(`${id}: no file ${name}`);
        else if (hash && !anchors(file).has(hash)) broken.push(`${id}: no heading #${hash} in ${name}`);
      }
    }
    expect(broken).toEqual([]);
    expect(checked).toBeGreaterThan(50);
  });

  it("FAQ keeps the questions and the wording of the README", () => {
    const readme = readFileSync(path.join(repo, "README.md"), "utf8");
    const faq = readme.slice(readme.indexOf("## FAQ"), readme.indexOf("## Principles"));
    const flat = (s: string) => s.replace(/\s+/g, " ").trim();
    expect(landingB.faq.items.map((i) => i.question)).toEqual([...faq.matchAll(/^\*\*(.+\?)\*\*$/gm)].map((m) => m[1]));
    for (const { answer } of landingB.faq.items) expect(flat(faq)).toContain(flat(answer));
  });
});
