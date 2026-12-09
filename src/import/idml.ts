// IDML (InDesign Markup Language) importer.
// Reads the unzipped XML files and finds pages, chapters, exercises and solutions.
//
// Conventions of Taktik workbooks this relies on (see README "Import"):
// - an exercise starts with a linked "bublina*" graphic and a number text frame ("3."),
//   grouped or just overlapping;
// - solutions live on a separate layer whose name contains "reseni"/"řešení";
// - chapter names use the paragraph style "NADPIS VPRAVO ROH", page topics "NADPIS VLEVO SIPKA".

import type { Box, Chapter, Exercise, Page, Solution } from "../lib/types";

export type IdmlFiles = Record<string, string>;

type Matrix = [number, number, number, number, number, number];
interface StoryInfo { text: string; styles: Set<string>; byStyle: Map<string, string> }
interface Item { el: Element; id: string; layer: string; type: string; b: Box; texts: string[]; links: string[]; storyIds: string[] }

const SHAPES = new Set(["Rectangle", "TextFrame", "Group", "Oval", "GraphicLine", "Polygon"]);
const NUMBER = /^\d{1,2}\.$/;
export const CHAPTER_STYLE = "NADPIS VPRAVO ROH";
export const TOPIC_STYLE = "NADPIS VLEVO SIPKA";
const PALETTE = ["#8f87af", "#109e6e", "#e0a800", "#e63312", "#2f9a9e", "#394e76", "#c43f86", "#6b8e23"];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const mat = (s: string | null): Matrix => {
  const v = (s || "").trim().split(/\s+/).map(Number);
  return v.length === 6 && v.every(Number.isFinite) ? (v as Matrix) : IDENTITY;
};
// IDML uses row vectors: p' = p * a * b
const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
const inv = (m: Matrix): Matrix => {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};
const r1 = (v: number) => Math.round(v * 10) / 10;
const overlaps = (a: Box, b: Box) => !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]);
const children = (el: Element) => Array.from(el.children);
const tag = (el: Element) => el.localName || el.tagName.replace(/^.*:/, "");

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Neplatné XML v balíčku IDML.");
  return doc;
}

function bbox(el: Element, m: Matrix): Box | null {
  const m2 = mul(mat(el.getAttribute("ItemTransform")), m);
  if (tag(el) === "Group") {
    const boxes = children(el).filter((c) => SHAPES.has(tag(c))).map((c) => bbox(c, m2)).filter((b): b is Box => !!b);
    if (!boxes.length) return null;
    return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  }
  const arr = el.getElementsByTagName("PathPointArray")[0];
  if (!arr) return null;
  const xs: number[] = [], ys: number[] = [];
  for (const pp of children(arr)) {
    if (tag(pp) !== "PathPointType") continue;
    const [x, y] = (pp.getAttribute("Anchor") || "0 0").split(/\s+/).map(Number);
    xs.push(x * m2[0] + y * m2[2] + m2[4]);
    ys.push(x * m2[1] + y * m2[3] + m2[5]);
  }
  if (!xs.length) return null;
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function readStories(files: IdmlFiles): Map<string, StoryInfo> {
  const out = new Map<string, StoryInfo>();
  for (const [path, xml] of Object.entries(files)) {
    const m = /^Stories\/Story_(.+)\.xml$/.exec(path);
    if (!m) continue;
    const doc = parse(xml);
    const info: StoryInfo = { text: "", styles: new Set(), byStyle: new Map() };
    const ranges = Array.from(doc.getElementsByTagName("ParagraphStyleRange"));
    for (const r of ranges) {
      const style = (r.getAttribute("AppliedParagraphStyle") || "").replace(/^ParagraphStyle\//, "");
      const t = Array.from(r.getElementsByTagName("Content")).map((c) => c.textContent || "").join("");
      info.styles.add(style);
      info.byStyle.set(style, ((info.byStyle.get(style) || "") + " " + t).trim());
    }
    info.text = Array.from(doc.getElementsByTagName("Content")).map((c) => c.textContent || "").join("");
    out.set(m[1], info);
  }
  return out;
}

const clean = (s: string) => s.replace(/[\u2028\u2029\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
const titleCase = (s: string) => {
  const t = clean(s);
  return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t;
};

export interface ImportResult {
  chapters: Chapter[];
  pages: Page[];
  stats: { exercises: number; solutions: number; unassigned: number; loose: number; pagesWithIssues: number };
  warnings: string[];
}

export function importIdml(files: IdmlFiles): ImportResult {
  const designmap = files["designmap.xml"];
  if (!designmap) throw new Error("V balíčku chybí designmap.xml. Je to opravdu soubor .idml?");
  const dm = parse(designmap);
  const layers = new Map<string, string>();
  for (const l of Array.from(dm.getElementsByTagName("Layer"))) layers.set(l.getAttribute("Self") || "", l.getAttribute("Name") || "");
  const layerNames = [...layers.values()];
  const solutionLayer = layerNames.find((n) => /re[sš]en[ií]/i.test(n.normalize("NFC")));
  const warnings: string[] = [];
  if (!solutionLayer) warnings.push("Nenašla se vrstva s řešeními (název obsahuje „řešení“). Řešení nebudou k dispozici.");

  const spreadSrcs = children(dm.documentElement)
    .filter((c) => tag(c) === "Spread" && (c.getAttribute("src") || "").startsWith("Spreads/"))
    .map((c) => c.getAttribute("src") as string);
  const stories = readStories(files);
  const storyText = (id: string | null) => (id && stories.get(id)?.text) || "";

  // Running chapter names usually sit on master pages: master spread id -> chapter name.
  const masterChapter = new Map<string, string>();
  for (const [path, xml] of Object.entries(files)) {
    if (!path.startsWith("MasterSpreads/")) continue;
    const ms = parse(xml).getElementsByTagName("MasterSpread")[0];
    if (!ms) continue;
    for (const f of Array.from(ms.getElementsByTagName("TextFrame"))) {
      const st = stories.get(f.getAttribute("ParentStory") || "");
      if (st?.styles.has(CHAPTER_STYLE)) { masterChapter.set(ms.getAttribute("Self") || "", titleCase(st.byStyle.get(CHAPTER_STYLE) || "")); break; }
    }
  }

  const pages: Page[] = [];
  const chapterNames: (string | null)[] = [];

  spreadSrcs.forEach((src, spreadIndex) => {
    const xml = files[src];
    if (!xml) { warnings.push(`Chybí ${src}.`); return; }
    const sp = parse(xml).getElementsByTagName("Spread")[0];
    if (!sp) return;
    const spItems = children(sp).filter((c) => SHAPES.has(tag(c)));
    for (const pageEl of children(sp).filter((c) => tag(c) === "Page")) {
      const pm = inv(mat(pageEl.getAttribute("ItemTransform")));
      const gb = (pageEl.getAttribute("GeometricBounds") || "0 0 841.89 595.28").split(/\s+/).map(Number);
      const [gy0, gx0, gy1, gx1] = gb;
      const W = gx1 - gx0, H = gy1 - gy0;

      const items: Item[] = [];
      for (const el of spItems) {
        const raw = bbox(el, pm);
        if (!raw) continue;
        const b: Box = [raw[0] - gx0, raw[1] - gy0, raw[2] - gx0, raw[3] - gy0];
        const cx = (b[0] + b[2]) / 2;
        if (cx < 0 || cx > W) continue;
        const frames = tag(el) === "TextFrame" ? [el] : Array.from(el.getElementsByTagName("TextFrame"));
        const storyIds = frames.map((f) => f.getAttribute("ParentStory") || "").filter(Boolean);
        items.push({
          el, id: el.getAttribute("Self") || "", layer: layers.get(el.getAttribute("ItemLayer") || "") || "", type: tag(el), b,
          texts: storyIds.map(storyText),
          links: Array.from(el.getElementsByTagName("Link")).map((l) => (l.getAttribute("LinkResourceURI") || "").split("/").pop() || ""),
          storyIds,
        });
      }

      const content = items.filter((it) => it.layer !== solutionLayer);
      const nums = content.filter((it) => it.type === "TextFrame" && NUMBER.test(clean(it.texts.join(""))));
      const markers: { b: Box; n: string; loose: boolean }[] = [];
      for (const it of content) {
        if (!it.links.some((l) => /^bublina/i.test(decodeURIComponent(l)))) continue;
        const own = clean(it.texts.join(" "));
        if (NUMBER.test(own)) { markers.push({ b: it.b, n: own, loose: false }); continue; }
        const n = nums.find((x) => overlaps(x.b, it.b));
        if (n) markers.push({ b: it.b, n: clean(n.texts.join("")), loose: true });
      }
      markers.sort((a, b) => a.b[1] - b.b[1]);

      const pageIndex = pages.length;
      const exercises: Exercise[] = markers.map((m, i) => {
        const top = Math.max(0, m.b[1] - 6);
        const bottom = i + 1 < markers.length ? markers[i + 1].b[1] - 6 : H - 50;
        const x0 = Math.max(0, m.b[0] - 4);
        const box: Box = [r1(x0), r1(top), r1(Math.max(x0 + 60, W - 30)), r1(Math.max(top + 20, bottom))];
        return { id: `${pageIndex}-${i}`, n: m.n.replace(/\.$/, ""), box, text: "", ...(m.loose ? { loose: true } : {}) };
      });

      const textOf = (box: Box) => clean(content
        .filter((it) => it.texts.length && !NUMBER.test(clean(it.texts.join(""))))
        .filter((it) => it.b[1] >= box[1] - 2 && it.b[1] < box[3])
        .map((it) => it.texts.join(" ")).join(" ")).slice(0, 1500);
      for (const e of exercises) e.text = textOf(e.box);

      const solutions: Solution[] = solutionLayer ? items.filter((it) => it.layer === solutionLayer).map((it) => {
        const text = clean(it.texts.join(" "));
        return { id: it.id, kind: text ? "text" : "shape", b: it.b.map(r1) as Box, text };
      }) : [];

      let chapter: string | null = null, title = "";
      for (const it of items) for (const sid of it.storyIds) {
        const s = stories.get(sid);
        if (!s) continue;
        if (!chapter && s.styles.has(CHAPTER_STYLE)) chapter = titleCase(s.byStyle.get(CHAPTER_STYLE) || "");
        if (!title && s.styles.has(TOPIC_STYLE)) title = titleCase(s.byStyle.get(TOPIC_STYLE) || "");
      }
      chapterNames.push(chapter || masterChapter.get(pageEl.getAttribute("AppliedMaster") || "") || null);
      pages.push({
        index: pageIndex, name: pageEl.getAttribute("Name") || String(pageIndex + 1), spread: spreadIndex, title, chapter: 0,
        w: r1(W), h: r1(H), exercises, solutions,
        text: clean(content.map((it) => it.texts.join(" ")).join(" ")).slice(0, 4000),
      });
    }
  });

  // Chapters: a new chapter starts where the corner heading changes.
  const chapters: Chapter[] = [];
  let current: string | null | undefined;
  pages.forEach((p, i) => {
    const name = chapterNames[i];
    if (i === 0 || (name && name !== current)) {
      chapters.push({ name: name || `Kapitola ${chapters.length + 1}`, found: !!name, color: PALETTE[chapters.length % PALETTE.length] });
      current = name;
    }
    p.chapter = chapters.length - 1;
  });
  if (chapters.some((c) => !c.found)) warnings.push("U některých kapitol se nenašel název (styl „" + CHAPTER_STYLE + "“). Doplňte ho v přehledu knihy.");

  let solutionsTotal = 0, unassigned = 0, pagesWithIssues = 0;
  for (const p of pages) {
    const a = assign(p);
    solutionsTotal += p.solutions.length;
    unassigned += a.unassigned.length;
    if (a.unassigned.length) pagesWithIssues++;
  }
  return {
    chapters, pages, warnings,
    stats: {
      exercises: pages.reduce((s, p) => s + p.exercises.length, 0), solutions: solutionsTotal, unassigned, pagesWithIssues,
      loose: pages.reduce((s, p) => s + p.exercises.filter((e) => e.loose).length, 0),
    },
  };
}

/** Which solutions belong to which exercise: pinned first, otherwise by the centre of the solution. */
export function assign(page: Pick<Page, "exercises" | "solutions">) {
  const byEx = new Map<string, Solution[]>(page.exercises.map((e) => [e.id, []]));
  const unassigned: Solution[] = [];
  for (const s of page.solutions) {
    if (s.ignored) continue;
    if (s.ex && byEx.has(s.ex)) { byEx.get(s.ex)!.push(s); continue; }
    const cy = (s.b[1] + s.b[3]) / 2;
    const e = page.exercises.find((x) => cy >= x.box[1] && cy < x.box[3]);
    if (e) byEx.get(e.id)!.push(s); else unassigned.push(s);
  }
  return { byEx, unassigned };
}

/** Suggested fix for unassigned solutions: grow the nearest exercise so it contains them. */
export function suggestFix(page: Pick<Page, "exercises" | "solutions">): { exerciseId: string; box: Box; count: number } | null {
  const { unassigned } = assign(page);
  if (!unassigned.length || !page.exercises.length) return null;
  const u: Box = [Math.min(...unassigned.map((s) => s.b[0])), Math.min(...unassigned.map((s) => s.b[1])), Math.max(...unassigned.map((s) => s.b[2])), Math.max(...unassigned.map((s) => s.b[3]))];
  const cy = (u[1] + u[3]) / 2;
  const dist = (e: Exercise) => (cy < e.box[1] ? e.box[1] - cy : cy > e.box[3] ? cy - e.box[3] : 0);
  const e = [...page.exercises].sort((a, b) => dist(a) - dist(b))[0];
  const box: Box = [Math.min(e.box[0], u[0] - 4), Math.min(e.box[1], u[1] - 4), Math.max(e.box[2], u[2] + 4), Math.max(e.box[3], u[3] + 4)].map(r1) as Box;
  return { exerciseId: e.id, box, count: unassigned.length };
}

/** Applies suggestFix: grows the exercise (without covering its neighbours) and pins the solutions to it. */
export function applyFix<P extends Pick<Page, "exercises" | "solutions">>(page: P): P {
  const fix = suggestFix(page);
  if (!fix) return page;
  const { unassigned } = assign(page);
  const ids = new Set(unassigned.map((s) => s.id));
  const target = page.exercises.find((e) => e.id === fix.exerciseId)!;
  const others = page.exercises.filter((e) => e.id !== target.id);
  let [x0, y0, x1, y1] = fix.box;
  for (const o of others) {
    if (o.box[3] <= target.box[1]) y0 = Math.max(y0, o.box[3]);
    if (o.box[1] >= target.box[3]) y1 = Math.min(y1, o.box[1]);
  }
  return {
    ...page,
    exercises: page.exercises.map((e) => (e.id === target.id ? { ...e, box: [x0, y0, x1, y1] as Box } : e)),
    solutions: page.solutions.map((s) => (ids.has(s.id) ? { ...s, ex: target.id } : s)),
  };
}
