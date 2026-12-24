import { readFile } from "node:fs/promises";
import path from "node:path";

/** scripts/model-curator/models.json as it is in the repo, without its $comment line. Read at build time. */
export async function modelRanking(): Promise<string> {
  const text = await readFile(path.join(process.cwd(), "..", "scripts", "model-curator", "models.json"), "utf8");
  return text.split(/\r?\n/).filter((l) => !l.includes('"$comment"')).join("\n").trim();
}
