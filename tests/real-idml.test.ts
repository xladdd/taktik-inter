// @vitest-environment jsdom
// Optional check against a real unzipped IDML: IDML_DIR=/path/to/unzipped npm test
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { importIdml } from "../src/import/idml";

const dir = process.env.IDML_DIR;
describe.skipIf(!dir)("real IDML", () => {
  it("imports", { timeout: 60000 }, () => {
    const files: Record<string, string> = { "designmap.xml": readFileSync(join(dir!, "designmap.xml"), "utf8") };
    for (const sub of ["Spreads", "Stories", "MasterSpreads"]) for (const f of readdirSync(join(dir!, sub))) files[`${sub}/${f}`] = readFileSync(join(dir!, sub, f), "utf8");
    const r = importIdml(files);
    console.log(JSON.stringify(r.stats), r.chapters.map((c) => c.name), r.warnings);
    console.log(r.pages.slice(17, 20).map((p) => [p.name, p.title, p.exercises.map((e) => e.n + ":" + e.text.slice(0, 40))]));
    expect(r.pages.length).toBeGreaterThan(0);
  });
});
