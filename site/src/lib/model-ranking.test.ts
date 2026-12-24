import { describe, expect, it } from "vitest";
import { curatorRows } from "@/content/architecture";
import { modelRanking } from "./model-ranking";

describe("model ranking", () => {
  it("is the file of the repo, still valid JSON without the comment", async () => {
    const { $comment, families, exclude } = JSON.parse(await modelRanking());
    expect($comment).toBeUndefined();
    expect(families.length).toBeGreaterThan(10);
    expect(() => new RegExp(exclude, "i")).not.toThrow();
  });

  it("gives the demo rows the rank they show", async () => {
    const { families } = JSON.parse(await modelRanking()) as { families: [string, number][] };
    for (const row of curatorRows) expect(families.find(([re]) => new RegExp(re, "i").test(row.model))?.[1], row.model).toBe(row.rank);
  });
});
