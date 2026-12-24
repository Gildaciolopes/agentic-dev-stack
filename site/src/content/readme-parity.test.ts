import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import landing from "@messages/en/landing-a.json";
import three from "@messages/en/three.json";
import { CAVEMAN_MEASURED, RTK_MEASURED } from "./measured";

const read = (file: string) => readFileSync(path.join(process.cwd(), "..", file), "utf8");
const strip = (cell: string) => cell.replace(/\*\*/g, "").trim();
const num = (s: string) => Number(s.replace(/[^\d]/g, ""));

/** Rows of the RTK table: month, commands, tokens, saved. */
const table = (md: string) =>
  md.split("\n").filter((l) => /^\| (2026-\d\d|\*\*Total)/.test(l)).map((l) => l.split("|").slice(1, 5).map(strip));

const en = table(read("README.md"));
const rows = landing.tokens.rows;
const total = rows[rows.length - 1];

describe("measured numbers", () => {
  it("shows the RTK table of the README", () => {
    expect(rows.map((r) => [r.month, r.commands, r.tokens, r.saved])).toEqual(en);
    for (const r of rows) expect(r.pct).toBe(parseFloat(r.saved));
  });

  it("matches the Portuguese README", () => {
    const pt = table(read("README.pt-BR.md"));
    expect(pt.map((r) => r.slice(1).map((c) => c.replace(/[.,]/g, "")))).toEqual(en.map((r) => r.slice(1).map((c) => c.replace(/[.,]/g, ""))));
  });

  it("has a total that adds up and is the one quoted elsewhere", () => {
    expect(rows.slice(0, -1).reduce((n, r) => n + num(r.commands), 0)).toBe(num(total.commands));
    for (const text of [landing.tokens.intro, three.funnel.sourceMeasured, read("README.md").split("| Month")[0]]) expect(text).toContain(total.commands);
    expect(read("README.pt-BR.md").split("| Mês")[0]).toContain(total.commands.replace(",", "."));
    for (const text of [three.funnel.sourceMeasured, three.funnel.rtkMeasured]) expect(text).toContain(total.saved);
    expect(three.funnel.sourceMeasured).toContain(total.tokens);
    expect(RTK_MEASURED).toBeCloseTo(total.pct / 100, 5);
  });

  it("quotes the caveman test the way the README does", () => {
    const quote = `${Math.round(CAVEMAN_MEASURED * 100)}%`;
    for (const text of [read("README.md"), landing.tokens.cards[1].body]) expect(text).toContain(`${quote} fewer visible tokens`);
    expect(read("README.pt-BR.md")).toContain(`${quote} menos tokens visíveis`);
    const [, now, before] = /\((\d+) against (\d+) on average\)/.exec(read("README.md"))!;
    expect(read("README.pt-BR.md")).toContain(`(${now} contra ${before}, em média)`);
    expect(1 - Number(now) / Number(before)).toBeCloseTo(CAVEMAN_MEASURED, 2);
    expect(three.funnel.cavemanMeasured).toContain(quote);
  });
});
