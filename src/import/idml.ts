// IDML (InDesign Markup Language) importer.
// Reads the unzipped XML files and finds pages, chapters, exercises and solutions.
//
// Layouts differ between books, so every element is found by several strategies (see README "Import"):
// - exercise markers: a "bublina*" graphic with a number; a number frame anchored in the
//   instruction text; a stand-alone number frame just before the instruction; as a last
//   resort an instruction that starts with "3." (only on pages where nothing else matched);
// - solutions live on a separate layer whose name contains "reseni"/"řešení";
// - chapter names: the paragraph style "NADPIS VPRAVO ROH" (or any style named "kapitola"),
//   otherwise the short text that only some master pages carry (the running chapter head);
// - page topics use "NADPIS VLEVO SIPKA".

import type { Box, Chapter, Exercise, Page, Solution } from "../lib/types";
import { SOLUTION_LAYER } from "./match";

export type IdmlFiles = Record<string, string>;

type Matrix = [number, number, number, number, number, number];
interface StoryInfo { text: string; styles: Set<string>; byStyle: Map<string, string>; lead: string | null }
interface Item { el: Element; id: string; layer: string; type: string; b: Box; texts: string[]; links: string[]; storyIds: string[] }
/** A single page item (groups opened), in page coordinates. */
interface Leaf { root: string; layer: string; type: string; b: Box; story: string; text: string; links: string[] }
export type MarkerKind = "bublina" | "ukotvene" | "cislo" | "text";
export const MARKER_LABEL: Record<MarkerKind, string> = {
  bublina: "grafika „bublina“ s číslem",
  ukotvene: "číslo ukotvené v textu zadání",
  cislo: "samostatné číslo před zadáním",
  text: "zadání začínající číslem",
};

const SHAPES = new Set(["Rectangle", "TextFrame", "Group", "Oval", "GraphicLine", "Polygon"]);
const NUMBER = /^\d{1,2}\.?$/;
// An anchored badge may also carry a letter ("A", "B" on extra pages).
const ANCHOR_LABEL = /^(\d{1,2}|[A-Ha-h])\.?$/;
const INLINE_NUMBER = /^(\d{1,2})[.)]\s*\p{L}/u;
const hasWord = (t: string) => /\p{L}{3,}/u.test(t);
export const CHAPTER_STYLE = "NADPIS VPRAVO ROH";
const isChapterStyle = (st: string) => st === CHAPTER_STYLE || /kapitol|chapter/i.test(st);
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
const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const intersect = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const clip = (b: Box, W: number, H: number) => intersect(b, [0, 0, W, H]);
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

function walk(el: Element, m: Matrix, out: { el: Element; b: Box }[]) {
  if (tag(el) === "Group") {
    const m2 = mul(mat(el.getAttribute("ItemTransform")), m);
    for (const c of children(el)) if (SHAPES.has(tag(c))) walk(c, m2, out);
    return;
  }
  const b = bbox(el, m);
  if (b) out.push({ el, b });
}

function readStories(files: IdmlFiles): Map<string, StoryInfo> {
  const out = new Map<string, StoryInfo>();
  for (const [path, xml] of Object.entries(files)) {
    const m = /^Stories\/Story_(.+)\.xml$/.exec(path);
    if (!m) continue;
    const doc = parse(xml);
    const info: StoryInfo = { text: "", styles: new Set(), byStyle: new Map(), lead: null };
    // A text frame anchored before any text (e.g. the exercise number badge) — its story id.
    for (const el of Array.from(doc.getElementsByTagName("*"))) {
      const t = tag(el);
      if (t === "Content" && (el.textContent || "").trim()) break;
      if (t === "TextFrame") { info.lead = el.getAttribute("ParentStory"); break; }
    }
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
  if (t !== t.toUpperCase()) return t.charAt(0).toUpperCase() + t.slice(1);
  // "CHECKPOINT II" -> "Checkpoint II": a trailing roman numeral stays upper case.
  return (t.charAt(0) + t.slice(1).toLowerCase()).replace(/\s([ivx]{1,4})$/, (m) => m.toUpperCase());
};

export interface ImportResult {
  chapters: Chapter[];
  pages: Page[];
  stats: { exercises: number; solutions: number; unassigned: number; loose: number; pagesWithIssues: number; byKind: Partial<Record<MarkerKind, number>>; chapterSource: "styl" | "vzor" | "záhlaví" | "žádný" };
  warnings: string[];
}

export function importIdml(files: IdmlFiles): ImportResult {
  const designmap = files["designmap.xml"];
  if (!designmap) throw new Error("V balíčku chybí designmap.xml. Je to opravdu soubor .idml?");
  const dm = parse(designmap);
  const layers = new Map<string, string>();
  for (const l of Array.from(dm.getElementsByTagName("Layer"))) layers.set(l.getAttribute("Self") || "", l.getAttribute("Name") || "");
  const layerNames = [...layers.values()];
  const solutionLayer = layerNames.find((n) => SOLUTION_LAYER.test(n.normalize("NFC")));
  const warnings: string[] = [];
  if (!solutionLayer) warnings.push("Nenašla se vrstva s řešeními (název obsahuje „řešení“). Řešení nebudou k dispozici.");

  const spreadSrcs = children(dm.documentElement)
    .filter((c) => tag(c) === "Spread" && (c.getAttribute("src") || "").startsWith("Spreads/"))
    .map((c) => c.getAttribute("src") as string);
  const stories = readStories(files);
  const storyText = (id: string | null) => (id && stories.get(id)?.text) || "";

  // Running chapter names usually sit on master pages: master spread id -> chapter name.
  // First by paragraph style; otherwise the short text that only some masters carry
  // (the book title or the page number appears on most of them and is skipped).
  const masterChapter = new Map<string, string>();
  const masterTexts = new Map<string, string[]>();
  const masterBase = new Map<string, string>();
  let styledMasters = 0;
  for (const [path, xml] of Object.entries(files)) {
    if (!path.startsWith("MasterSpreads/")) continue;
    const ms = parse(xml).getElementsByTagName("MasterSpread")[0];
    if (!ms) continue;
    const id = ms.getAttribute("Self") || "";
    const based = ms.getElementsByTagName("Page")[0]?.getAttribute("AppliedMaster") || ms.getAttribute("BasedOn") || "";
    if (based && based !== "n") masterBase.set(id, based.replace(/^MasterSpread\//, ""));
    const texts: string[] = [];
    for (const f of Array.from(ms.getElementsByTagName("TextFrame"))) {
      const st = stories.get(f.getAttribute("ParentStory") || "");
      if (!st) continue;
      const styled = [...st.styles].find(isChapterStyle);
      if (styled && !masterChapter.has(id)) { masterChapter.set(id, titleCase(st.byStyle.get(styled) || "")); styledMasters++; }
      const t = clean(st.text);
      if (t) texts.push(t);
    }
    masterTexts.set(id, [...new Set(texts)]);
  }
  let chapterSource: ImportResult["stats"]["chapterSource"] = styledMasters ? "styl" : "žádný";
  if (!styledMasters && masterTexts.size) {
    const count = new Map<string, number>(); // in how many masters each text appears
    for (const ts of masterTexts.values()) for (const t of ts) count.set(t, (count.get(t) || 0) + 1);
    const common = Math.max(3, masterTexts.size * 0.4); // book title, page labels
    for (const [id, ts] of masterTexts) {
      const cands = ts.filter((t) => t.length >= 3 && t.length <= 40 && hasWord(t) && (count.get(t) || 0) < common);
      if (!cands.length) continue;
      const caps = cands.filter((t) => t === t.toUpperCase());
      const best = (caps.length ? caps : cands).sort((a, b) => a.length - b.length)[0];
      masterChapter.set(id, titleCase(best));
      chapterSource = "vzor";
    }
  }
  const chapterOfMaster = (id: string, depth = 0): string | undefined =>
    masterChapter.get(id) ?? (depth < 5 && masterBase.has(id) ? chapterOfMaster(masterBase.get(id)!, depth + 1) : undefined);

  const pages: Page[] = [];
  const byKind: Partial<Record<MarkerKind, number>> = {};
  const pending: { markers: Marker[]; W: number; H: number; content: Box[]; pictures: Box[]; textOf: (b: Box) => string }[] = [];
  const heads: { key: string; text: string }[][] = [];
  const chapterNames: (string | null)[] = [];

  spreadSrcs.forEach((src, spreadIndex) => {
    const xml = files[src];
    if (!xml) { warnings.push(`Chybí ${src}.`); return; }
    const sp = parse(xml).getElementsByTagName("Spread")[0];
    if (!sp) return;
    const spItems = children(sp).filter((c) => SHAPES.has(tag(c)));
    const pageEls = children(sp).filter((c) => tag(c) === "Page");
    const frames = pageEls.map((pageEl) => {
      const [gy0, gx0, gy1, gx1] = (pageEl.getAttribute("GeometricBounds") || "0 0 841.89 595.28").split(/\s+/).map(Number);
      return { pm: inv(mat(pageEl.getAttribute("ItemTransform"))), gx0, gy0, W: gx1 - gx0, H: gy1 - gy0 };
    });
    // Each item belongs to the page it overlaps most (text frames often run past the page edge).
    const owner = new Map<Element, number>();
    for (const el of spItems) {
      let best = -1, most = -0.5; // zero-width items (vertical lines) count when they touch the page
      frames.forEach((f, k) => {
        const r = bbox(el, f.pm);
        const ov = r ? Math.min(r[2] - f.gx0, f.W) - Math.max(r[0] - f.gx0, 0) : -Infinity;
        if (ov > most) { most = ov; best = k; }
      });
      owner.set(el, best);
    }
    pageEls.forEach((pageEl, pageNo) => {
      const { pm, gx0, gy0, W, H } = frames[pageNo];

      const items: Item[] = [];
      for (const el of spItems) {
        if (owner.get(el) !== pageNo) continue;
        const raw = bbox(el, pm);
        if (!raw) continue;
        const b: Box = [raw[0] - gx0, raw[1] - gy0, raw[2] - gx0, raw[3] - gy0];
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
      const leaves: Leaf[] = [];
      for (const it of content) {
        const out: { el: Element; b: Box }[] = [];
        walk(it.el, pm, out);
        for (const o of out) {
          const story = o.el.getAttribute("ParentStory") || "";
          leaves.push({
            root: it.id, layer: it.layer, type: tag(o.el), b: [o.b[0] - gx0, o.b[1] - gy0, o.b[2] - gx0, o.b[3] - gy0], story,
            text: clean(storyText(story)),
            links: Array.from(o.el.getElementsByTagName("Link")).map((l) => decodeURIComponent((l.getAttribute("LinkResourceURI") || "").split("/").pop() || "")),
          });
        }
      }
      const pageIndex = pages.length;
      const textOf = (box: Box) => clean(content
        .filter((it) => it.texts.length && !NUMBER.test(clean(it.texts.join(""))))
        .filter((it) => it.b[1] >= box[1] - 2 && it.b[1] < box[3])
        .map((it) => it.texts.join(" ")).join(" ")).slice(0, 1500);
      // Exercises are laid out after all pages are read, once the book's convention is known.
      pending.push({
        markers: findMarkers(leaves, stories), W, H, content: leaves.map((l) => l.b), textOf,
        // Big pictures on this page, including ones that span the spread from the other page.
        pictures: spItems.filter((el) => el.getElementsByTagName("Link").length && layers.get(el.getAttribute("ItemLayer") || "") !== solutionLayer)
          .map((el) => bbox(el, pm)).filter((r): r is Box => !!r)
          .map((r) => clip([r[0] - gx0, r[1] - gy0, r[2] - gx0, r[3] - gy0], W, H)).filter((b) => area(b) >= W * H * 0.4),
      });
      // Running-head candidates: short text near the top or bottom edge of the page.
      heads.push(leaves.filter((l) => l.type === "TextFrame" && hasWord(l.text) && l.text.length <= 40 && (l.b[3] < H * 0.1 || l.b[1] > H * 0.92))
        .map((l) => ({ key: `${l.b[1] < H / 2 ? "t" : "b"}${Math.round(l.b[1] / 8)}`, text: l.text })));
      const exercises: Exercise[] = [];

      const solutions: Solution[] = solutionLayer ? items.filter((it) => it.layer === solutionLayer).map((it) => {
        const text = clean(it.texts.join(" "));
        return { id: it.id, kind: text ? "text" : "shape", b: it.b.map(r1) as Box, text };
      }) : [];

      let chapter: string | null = null, title = "";
      for (const it of items) for (const sid of it.storyIds) {
        const s = stories.get(sid);
        if (!s) continue;
        const cs = [...s.styles].find(isChapterStyle);
        if (!chapter && cs) chapter = titleCase(s.byStyle.get(cs) || "");
        if (!title && s.styles.has(TOPIC_STYLE)) title = titleCase(s.byStyle.get(TOPIC_STYLE) || "");
      }
      if (chapter) chapterSource = "styl";
      chapterNames.push(chapter || chapterOfMaster(pageEl.getAttribute("AppliedMaster") || "") || null);
      pages.push({
        index: pageIndex, name: pageEl.getAttribute("Name") || String(pageIndex + 1), spread: spreadIndex, title, chapter: 0,
        w: r1(W), h: r1(H), exercises, solutions,
        text: clean(content.map((it) => it.texts.join(" ")).join(" ")).slice(0, 4000),
      });
    });
  });

  // Exercises: the book's own convention is the strongest marker kind that is common in it;
  // weaker kinds then only add noise (unit numbers, lesson tabs, table cells).
  const counts = new Map<MarkerKind, number>();
  for (const pp of pending) for (const m of pp.markers) counts.set(m.kind, (counts.get(m.kind) || 0) + 1);
  const common = (k: MarkerKind) => (counts.get(k) || 0) >= Math.max(3, pages.length * 0.15);
  const bookKind = KIND_ORDER.find(common) ?? KIND_ORDER.find((k) => counts.get(k));
  const chosen = pending.map((pp) => {
    const ms = pp.markers.filter((m) => m.kind === bookKind).sort(byY);
    return bookKind === "cislo" || bookKind === "text" ? longestRun(ms) : ms;
  });
  // An exercise whose box is almost all one big illustration (a label like "Watch the video"
  // on a full-page picture) has no clear area to zoom into: it gets no zoom-in. If that hit
  // many exercises, the picture is a page background instead, and nothing is dropped.
  const unclear = chosen.map((ms, i) => {
    const pp = pending[i];
    const boxes = layoutBoxes(ms.map((m) => m.b), pp.W, pp.H, pp.content);
    return new Set(ms.filter((_, j) => pp.pictures.some((pic) => area(intersect(pic, boxes[j])) >= area(boxes[j]) * 0.8)));
  });
  const unclearCount = unclear.reduce((n, u) => n + u.size, 0);
  const total = chosen.reduce((n, ms) => n + ms.length, 0);
  const dropUnclear = unclearCount > 0 && unclearCount <= total * 0.4;
  if (dropUnclear) warnings.push(`${unclearCount} úloh na celostránkové ilustraci (např. „Watch the video“) nemá výřez – není jasné, co zvětšit.`);
  pending.forEach((pp, i) => {
    const ms = dropUnclear ? chosen[i].filter((m) => !unclear[i].has(m)) : chosen[i];
    for (const m of ms) byKind[m.kind] = (byKind[m.kind] || 0) + 1;
    pages[i].exercises = layoutBoxes(ms.map((m) => m.b), pp.W, pp.H, pp.content).map((box, j) => ({
      id: `${i}-${j}`, n: ms[j].n.replace(/\.$/, "").toUpperCase(), box, text: pp.textOf(box), ...(ms[j].loose ? { loose: true } : {}),
    }));
  });

  // No chapter style and no master text: use the running head printed on the pages, the
  // short text at one spot near the page edge that changes from section to section.
  if (chapterSource === "žádný") {
    const seen = new Map<string, number>();
    heads.forEach((hs) => new Set(hs.map((h) => h.text)).forEach((t) => seen.set(t, (seen.get(t) || 0) + 1)));
    const ok = (t: string) => (seen.get(t) || 0) >= 2 && (seen.get(t) || 0) <= pages.length * 0.5;
    const cover = new Map<string, number>();
    heads.forEach((hs) => new Set(hs.filter((h) => ok(h.text)).map((h) => h.key)).forEach((k) => cover.set(k, (cover.get(k) || 0) + 1)));
    const best = [...cover].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= pages.length * 0.3) {
      heads.forEach((hs, i) => {
        const h = hs.find((x) => x.key === best[0] && ok(x.text));
        if (h) chapterNames[i] = titleCase(h.text);
      });
      chapterSource = "záhlaví";
    }
  }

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
  if (chapters.some((c) => !c.found)) warnings.push("U některých kapitol se nenašel název (styl „" + CHAPTER_STYLE + "“ ani text na vzorových stranách či v záhlaví). Doplňte ho v přehledu knihy.");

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
      byKind, chapterSource,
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
    const cx = (s.b[0] + s.b[2]) / 2, cy = (s.b[1] + s.b[3]) / 2;
    const rows = page.exercises.filter((x) => cy >= x.box[1] && cy < x.box[3]);
    // Inside a box; otherwise the nearest box on the same height (answers often stick out sideways).
    const xd = (x: Exercise) => (cx < x.box[0] ? x.box[0] - cx : cx > x.box[2] ? cx - x.box[2] : 0);
    const e = rows.sort((a, b) => xd(a) - xd(b))[0];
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

interface Marker { b: Box; n: string; kind: MarkerKind; loose?: boolean }

/** Finds exercise numbers on one page with every known layout; stronger evidence wins. */
export function findMarkers(leaves: Leaf[], stories: Map<string, StoryInfo>): Marker[] {
  const nums = leaves.filter((l) => l.type === "TextFrame" && NUMBER.test(l.text));
  const instr = leaves.filter((l) => l.type === "TextFrame" && hasWord(l.text));
  const found: Marker[] = [];
  const used = new Set<Leaf>();
  // 1. A "bublina" graphic with a number on it (grouped, or just overlapping = loose).
  for (const g of leaves) {
    if (!g.links.some((l) => /^bublina/i.test(l))) continue;
    const n = nums.find((x) => !used.has(x) && overlaps(x.b, g.b));
    if (!n) continue;
    used.add(n);
    found.push({ b: g.b, n: n.text, kind: "bublina", ...(n.root !== g.root ? { loose: true } : {}) });
  }
  // 2. A number frame anchored at the start of the instruction text.
  for (const l of instr) {
    const st = stories.get(l.story);
    const n = st?.lead ? clean(stories.get(st.lead)?.text || "") : "";
    if (ANCHOR_LABEL.test(n)) found.push({ b: [l.b[0], l.b[1], l.b[0] + 20, l.b[1] + 20], n, kind: "ukotvene" });
  }
  // 3. A stand-alone number with the instruction starting right after it on the same line.
  for (const n of nums) {
    if (used.has(n)) continue;
    const h = Math.max(8, n.b[3] - n.b[1]);
    const next = instr.find((t) => t.b[0] >= n.b[0] + 2 && t.b[0] - n.b[2] < 60 && Math.abs(t.b[1] - n.b[1]) < Math.max(15, h));
    if (next) found.push({ b: n.b, n: n.text, kind: "cislo" });
  }
  // 4. Last resort: an instruction typed as "3. Doplň…".
  if (!found.length) for (const l of instr) {
    const m = INLINE_NUMBER.exec(l.text);
    if (m) found.push({ b: [l.b[0], l.b[1], l.b[0] + 20, l.b[1] + 20], n: m[1], kind: "text" });
  }
  // Same marker found twice: keep the first (strongest) one.
  const uniq: Marker[] = [];
  for (const m of found) if (!uniq.some((o) => Math.abs(o.b[0] - m.b[0]) < 25 && Math.abs(o.b[1] - m.b[1]) < 25)) uniq.push(m);
  return uniq;
}

const KIND_ORDER: MarkerKind[] = ["bublina", "ukotvene", "cislo", "text"];
const num = (m: Marker) => parseInt(m.n, 10);
const byY = (a: Marker, b: Marker) => a.b[1] - b.b[1] || a.b[0] - b.b[0];

function longestRun(ms: Marker[]): Marker[] {
  const len = ms.map(() => 1), prev = ms.map(() => -1);
  for (let i = 0; i < ms.length; i++) for (let j = 0; j < i; j++)
    if (num(ms[j]) < num(ms[i]) && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
  let i = len.indexOf(Math.max(0, ...len));
  const out: Marker[] = [];
  for (; i >= 0; i = prev[i]) out.unshift(ms[i]);
  return out;
}

/**
 * Exercise boxes from marker positions. An exercise runs down to the next marker below it
 * in the same column; markers side by side on one line split the width into columns.
 */
export function layoutBoxes(marks: Box[], W: number, H: number, content: Box[] = []): Box[] {
  // An exercise that starts in a column further right, while this one is still running
  // (before the next exercise in this column), limits this one's width.
  let right = marks.map((m) => {
    const nextHere = Math.min(H, ...marks.filter((j) => j !== m && j[1] > m[1] + 10 && j[0] <= m[0] + 40).map((j) => j[1]));
    const beside = marks.filter((r) => r !== m && r[0] > m[0] + 40 && r[1] > m[1] - 40 && r[1] < nextHere - 20).map((r) => r[0] - 6);
    return Math.min(Math.max(m[0] + 60, W - 30), ...beside);
  });
  const boxes = () => marks.map((m, i) => {
    const x0 = Math.max(0, m[0] - 4), x1 = right[i];
    const top = Math.max(0, m[1] - 6);
    const below = marks.map((k, j) => ({ k, j }))
      .filter(({ k, j }) => k[1] > m[1] + 10 && k[0] < x1 - 20 && right[j] > x0 + 20)
      .map(({ k }) => k[1] - 6);
    const bottom = Math.min(H - 50, ...below);
    return [r1(x0), r1(top), r1(x1), r1(Math.max(top + 20, bottom))] as Box;
  });
  // Columns that do not start on the same line: when content of an exercise further right
  // still runs where this one starts, this one only gets the width up to that column.
  const items = content.filter((c) => c[3] - c[1] < H * 0.6 && c[2] - c[0] < W * 0.8);
  right = right.map((x1, i) => {
    const m = marks[i];
    const cols = marks.filter((o) => o[0] > m[0] + 40 && o[0] < x1 && o[1] < m[1]
      && items.some((c) => c[0] >= o[0] - 5 && c[1] < m[1] && c[3] > m[1] + 20));
    return Math.min(x1, ...cols.map((o) => o[0] - 6));
  });
  return boxes();
}
