// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyFix, assign, importIdml, layoutBoxes, suggestFix } from "../src/import/idml";

const rect = (self: string, layer: string, [x0, y0, x1, y1]: number[], inner = "") =>
  `<Rectangle Self="${self}" ItemLayer="${layer}" ItemTransform="1 0 0 1 0 0"><Properties><PathGeometry><GeometryPathType><PathPointArray>
   <PathPointType Anchor="${x0} ${y0}"/><PathPointType Anchor="${x0} ${y1}"/><PathPointType Anchor="${x1} ${y1}"/><PathPointType Anchor="${x1} ${y0}"/>
   </PathPointArray></GeometryPathType></PathGeometry></Properties>${inner}</Rectangle>`;
const frame = (self: string, layer: string, story: string, box: number[]) =>
  rect(self, layer, box).replace("<Rectangle", "<TextFrame").replace("</Rectangle>", "</TextFrame>").replace(`ItemLayer="${layer}"`, `ItemLayer="${layer}" ParentStory="${story}"`);
const bubble = (self: string, box: number[]) => rect(self, "L1", box, `<Image Self="${self}i"><Link Self="${self}l" LinkResourceURI="file:/links/bublina_zluta.eps"/></Image>`);
const story = (id: string, text: string, style = "Text") =>
  `<idPkg:Story xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"><Story Self="${id}"><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/${style}"><CharacterStyleRange><Content>${text}</Content></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;

function fixture() {
  const designmap = `<?xml version="1.0"?><Document xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
    <Layer Self="L1" Name="sesit"/><Layer Self="L2" Name="RESENI"/>
    <idPkg:MasterSpread src="MasterSpreads/MasterSpread_m1.xml"/>
    <idPkg:Spread src="Spreads/Spread_s1.xml"/></Document>`;
  // Page at origin, 600 x 800. Exercise 1 at y=100, exercise 2 at y=400 (number not grouped).
  const spread = `<idPkg:Spread xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"><Spread Self="s1">
    <Page Self="p1" Name="18" AppliedMaster="m1" GeometricBounds="0 0 800 600" ItemTransform="1 0 0 1 0 0"/>
    <Group Self="g1" ItemLayer="L1" ItemTransform="1 0 0 1 0 0">${bubble("b1", [40, 100, 60, 120])}${frame("n1", "L1", "st1", [42, 102, 58, 118])}</Group>
    ${frame("t1", "L1", "st3", [70, 100, 500, 120])}
    ${frame("h1", "L1", "st5", [40, 30, 400, 50])}
    ${bubble("b2", [40, 400, 60, 420])}${frame("n2", "L1", "st2", [42, 402, 58, 418])}
    ${frame("r1", "L2", "st4", [100, 200, 200, 212])}
    ${rect("r2", "L2", [100, 450, 300, 451])}
    ${frame("r3", "L2", "st4", [100, 60, 200, 72])}
  </Spread></idPkg:Spread>`;
  const master = `<idPkg:MasterSpread xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"><MasterSpread Self="m1">${frame("mf", "L1", "st6", [400, 10, 590, 30])}</MasterSpread></idPkg:MasterSpread>`;
  return {
    "designmap.xml": designmap, "Spreads/Spread_s1.xml": spread, "MasterSpreads/MasterSpread_m1.xml": master,
    "Stories/Story_st1.xml": story("st1", "1."), "Stories/Story_st2.xml": story("st2", "2."),
    "Stories/Story_st3.xml": story("st3", "Doplň názvy vrstev."), "Stories/Story_st4.xml": story("st4", "zemská kůra"),
    "Stories/Story_st5.xml": story("st5", "STAVBA ZEMĚ", "NADPIS VLEVO SIPKA"), "Stories/Story_st6.xml": story("st6", "PŘÍRODNÍ SFÉRY", "NADPIS VPRAVO ROH"),
  };
}

describe("importIdml", () => {
  const r = importIdml(fixture());
  const p = r.pages[0];
  it("finds grouped and loose exercise markers in reading order", () => {
    expect(p.exercises.map((e) => e.n)).toEqual(["1", "2"]);
    expect(p.exercises[1].loose).toBe(true);
    expect(p.exercises[0].box[1]).toBeCloseTo(94);
    expect(p.exercises[0].box[3]).toBeCloseTo(394);
  });
  it("reads chapter names from master pages and topics from styles", () => {
    expect(r.chapters.map((c) => c.name)).toEqual(["Přírodní sféry"]);
    expect(p.title).toBe("Stavba země");
    expect(p.exercises[0].text).toContain("Doplň");
  });
  it("assigns solutions by position and reports the rest", () => {
    const { byEx, unassigned } = assign(p);
    expect(byEx.get(p.exercises[0].id)!.map((s) => s.id)).toEqual(["r1"]);
    expect(byEx.get(p.exercises[1].id)!.map((s) => s.kind)).toEqual(["shape"]);
    expect(unassigned.map((s) => s.id)).toEqual(["r3"]);
    expect(r.stats).toMatchObject({ exercises: 2, solutions: 3, unassigned: 1, pagesWithIssues: 1, loose: 1 });
  });
  it("suggests growing the nearest exercise and applying it fixes the page", () => {
    const fix = suggestFix(p)!;
    expect(fix.exerciseId).toBe(p.exercises[0].id);
    const fixed = applyFix(p);
    expect(assign(fixed).unassigned).toHaveLength(0);
    expect(fixed.exercises[0].box[1]).toBeLessThanOrEqual(56);
    // the neighbour keeps its own solution
    expect(assign(fixed).byEx.get(p.exercises[1].id)!.length).toBe(1);
  });
  it("ignored solutions are neither assigned nor reported", () => {
    const page = { ...p, solutions: p.solutions.map((s) => (s.id === "r3" ? { ...s, ignored: true } : s)) };
    expect(assign(page).unassigned).toHaveLength(0);
  });
  it("rejects files that are not IDML", () => {
    expect(() => importIdml({})).toThrow(/designmap/);
  });
});

// Second layout: the number badge is a frame anchored at the start of the instruction text,
// chapter names are plain text on master pages (no styles), digits in tiles are not exercises.
function fixture2() {
  const ns = `xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"`;
  const designmap = `<?xml version="1.0"?><Document ${ns}>
    <Layer Self="L1" Name="Ucebnice"/><Layer Self="L2" Name="Reseni"/>
    ${["m1", "m2", "m3"].map((m) => `<idPkg:MasterSpread src="MasterSpreads/MasterSpread_${m}.xml"/>`).join("")}
    <idPkg:Spread src="Spreads/Spread_s1.xml"/></Document>`;
  const spread = `<idPkg:Spread ${ns}><Spread Self="s1">
    <Page Self="p1" Name="12" AppliedMaster="m2" GeometricBounds="0 0 800 600" ItemTransform="1 0 0 1 0 0"/>
    ${frame("i1", "L1", "h1", [30, 40, 560, 60])}
    ${frame("i2", "L1", "h2", [30, 300, 280, 320])}
    ${frame("i3", "L1", "h3", [320, 330, 900, 350])}
    ${frame("d1", "L1", "dg", [100, 100, 120, 120])}${frame("d2", "L1", "tx", [130, 100, 300, 120])}
    ${frame("r1", "L2", "sol", [400, 500, 420, 512])}
    ${rect("pic", "L1", [0, 400, 600, 800], `<Image Self="pici"><Link Self="picl" LinkResourceURI="file:/links/ilustrace.psd"/></Image>`)}
    ${frame("i4", "L1", "h4", [30, 600, 300, 620])}
  </Spread></idPkg:Spread>`;
  const anchored = (id: string, text: string) =>
    `<idPkg:Story ${ns}><Story Self="${id}"><ParagraphStyleRange><CharacterStyleRange><Group Self="${id}g"><TextFrame Self="${id}f" ParentStory="${id}n"/></Group><Content> </Content></CharacterStyleRange><CharacterStyleRange><Content>${text}</Content></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
  const master = (id: string, texts: string[]) =>
    `<idPkg:MasterSpread ${ns}><MasterSpread Self="${id}">${texts.map((_, i) => frame(`${id}f${i}`, "L1", `${id}s${i}`, [10, 10 + i * 20, 200, 25 + i * 20])).join("")}</MasterSpread></idPkg:MasterSpread>`;
  const files: Record<string, string> = {
    "designmap.xml": designmap, "Spreads/Spread_s1.xml": spread,
    "Stories/Story_h1.xml": anchored("h1", "ZAPIŠ POČET A POROVNEJ."), "Stories/Story_h1n.xml": story("h1n", "1"),
    "Stories/Story_h2.xml": anchored("h2", "NAPIŠ."), "Stories/Story_h2n.xml": story("h2n", "2"),
    "Stories/Story_h3.xml": anchored("h3", "SPOJ."), "Stories/Story_h3n.xml": story("h3n", "3"),
    "Stories/Story_h4.xml": anchored("h4", "WATCH THE VIDEO."), "Stories/Story_h4n.xml": story("h4n", "4"),
    "Stories/Story_dg.xml": story("dg", "5"), "Stories/Story_tx.xml": story("tx", "jablek a hrušek"),
    "Stories/Story_sol.xml": story("sol", "3"),
  };
  const masters: Record<string, string[]> = { m1: ["MATIKA A JÁ", "Jak pracovat"], m2: ["MATIKA A JÁ", "ČÍSLICE 6", "Ve škole se učíme spolupracovat."], m3: ["MATIKA A JÁ", "ČÍSLICE 7"] };
  for (const [id, texts] of Object.entries(masters)) {
    files[`MasterSpreads/MasterSpread_${id}.xml`] = master(id, texts);
    texts.forEach((t, i) => { files[`Stories/Story_${id}s${i}.xml`] = story(`${id}s${i}`, t); });
  }
  return files;
}

describe("importIdml, anchored-number layout", () => {
  const r = importIdml(fixture2());
  const p = r.pages[0];
  it("finds anchored numbers (also in frames running past the page edge) and ignores digits in content", () => {
    expect(p.exercises.map((e) => e.n)).toEqual(["1", "2", "3"]);
    expect(r.stats.byKind).toEqual({ ukotvene: 3 });
  });
  it("gives no zoom-in to a label on a big illustration", () => {
    expect(p.exercises.map((e) => e.n)).not.toContain("4");
    expect(r.warnings.join(" ")).toMatch(/1 úloh na celostránkové ilustraci/);
  });
  it("reads the chapter from master text that only some masters carry", () => {
    expect(r.chapters.map((c) => c.name)).toEqual(["Číslice 6"]);
    expect(r.stats.chapterSource).toBe("vzor");
  });
  it("splits columns and assigns the solution to the right column", () => {
    const [, e2, e3] = p.exercises;
    expect(e2.box[2]).toBeLessThan(e3.box[0]);
    expect(assign(p).byEx.get(e3.id)!.map((s) => s.id)).toEqual(["r1"]);
  });
});

describe("layoutBoxes", () => {
  it("keeps a single column full width", () => {
    const b = layoutBoxes([[30, 40, 50, 60], [30, 300, 50, 320]], 600, 800);
    expect(b[0]).toEqual([26, 34, 570, 294]);
    expect(b[1][3]).toBe(750);
  });
  it("narrows an exercise when the next one starts in a column to its right", () => {
    const b = layoutBoxes([[30, 40, 50, 60], [360, 110, 380, 130], [30, 360, 50, 380]], 600, 800);
    expect(b[0][2]).toBe(354); // beside exercise 2
    expect(b[0][3]).toBe(354); // until exercise 3 below it
    expect(b[1][3]).toBe(354); // exercise 3 spans the full width
  });
});
