// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyFix, assign, importIdml, suggestFix } from "../src/import/idml";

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
