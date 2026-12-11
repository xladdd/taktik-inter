import { describe, expect, it } from "vitest";
import { detectTrim } from "../src/import/trim";
import { alignPages, pageSlots, SOLUTION_LAYER } from "../src/import/match";
import { bonusPrompt, bonusSlots, bonusTitleFromHtml, suggestIdeas } from "../src/lib/bonus";
import { slugify, spreadsOf } from "../src/lib/book";
import { withTimeout } from "../src/lib/timeout";
import type { Book, Page } from "../src/lib/types";

const page = (index: number, extra: Partial<Page> = {}): Page => ({
  index, name: String(index + 1), spread: index, title: "", chapter: 0, w: 595.3, h: 841.9, exercises: [], solutions: [], text: "", ...extra,
});
const book = (pages: Page[]): Book => ({ id: "kniha-1234", title: "Kniha", createdAt: "", updatedAt: "", idml: { name: "a.idml", size: 1 }, chapters: [{ name: "Kapitola", found: true, color: "#000" }], pages, bonuses: [], log: [] });

describe("detectTrim", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  it("finds the trim box that matches the page size", () => {
    expect(detectTrim(enc("<< /MediaBox[0 0 653.6 900.2]/TrimBox[29.1732 29.1732 624.449 871.063]/Type/Page >>"), { w: 595.3, h: 841.9 }))
      .toEqual([29.1732, 29.1732, 624.449, 871.063]);
  });
  it("ignores boxes of another size and files without one", () => {
    expect(detectTrim(enc("/TrimBox [0 0 100 100]"), { w: 595.3, h: 841.9 })).toBeNull();
    expect(detectTrim(enc("%PDF-1.4 nothing"), { w: 595.3, h: 841.9 })).toBeNull();
  });
});

describe("spreads", () => {
  it("pairs single-page spreads as 1 | 2-3 | 4-5", () => {
    expect(spreadsOf([0, 1, 2, 3, 4].map((i) => page(i)))).toEqual([[0], [1, 2], [3, 4]]);
  });
  it("keeps InDesign facing pages", () => {
    const ps = [page(0, { spread: 0 }), page(1, { spread: 1 }), page(2, { spread: 1 })];
    expect(spreadsOf(ps)).toEqual([[0], [1, 2]]);
  });
});

describe("bonuses", () => {
  const ex = { id: "e", n: "1", box: [0, 0, 1, 1] as [number, number, number, number], text: "" };
  it("plans a slot every third page from the first exercise", () => {
    const ps = Array.from({ length: 10 }, (_, i) => page(i, i >= 2 ? { exercises: [ex] } : {}));
    expect(bonusSlots(book(ps))).toEqual([2, 5, 8]);
  });
  it("suggests types from the page text and always offers a quiz", () => {
    const ideas = suggestIdeas(page(0, { text: "Přiřaď k vrstvám jejich tloušťku. Doplň text." }));
    expect(ideas.map((i) => i.type)).toEqual(["Přiřazování dvojic", "Doplňovačka", "Kvíz s výběrem odpovědi"]);
  });
  it("builds a self-contained prompt with page content and answers", () => {
    const p = page(17, { title: "Stavba zemského tělesa", text: "Jak se nazývají vrstvy?", solutions: [{ id: "s", kind: "text", b: [0, 0, 1, 1], text: "zemská kůra" }] });
    const text = bonusPrompt(book([p]), p, "Kvíz", "jen 5 otázek");
    expect(text).toContain("Strana: 18 – Stavba zemského tělesa");
    expect(text).toContain("- zemská kůra");
    expect(text).toContain("jen 5 otázek");
    expect(text).toMatch(/Žádné externí knihovny/);
  });
  it("reads the bonus title from the HTML", () => {
    expect(bonusTitleFromHtml("<!-- bonus: Vrstvy Země -->\n<html>")).toBe("Vrstvy Země");
    expect(bonusTitleFromHtml("<title>Kvíz</title>")).toBe("Kvíz");
    expect(bonusTitleFromHtml("<html>")).toBeNull();
  });
});

describe("slugify", () => {
  it("makes URL-safe ids from Czech titles", () => {
    expect(slugify("Hravý zeměpis 6 – pracovní sešit")).toBe("hravy-zemepis-6-pracovni-sesit");
  });
});

describe("slot coverage", () => {
  it("counts a bonus on the slot or a neighbouring page", async () => {
    const { slotDone } = await import("../src/lib/bonus");
    const b = book([page(0), page(1), page(2)]);
    b.bonuses = [{ id: "x", page: 3, title: "", url: "", uploadedAt: "" }];
    expect(slotDone(b, 2)).toBe(true);
    expect(slotDone(b, 5)).toBe(false);
  });
});

describe("pageSlots", () => {
  const A4 = { w: 595.3, h: 841.9 };
  it("handles exports, marks and spreads", () => {
    expect(pageSlots([0, 0, 595.3, 841.9], A4)).toEqual([[0, 0, 595.3, 841.9]]);
    const [m] = pageSlots([0, 0, 653.6, 900.2], A4);
    expect(m[0]).toBeCloseTo(29.15); expect(m[3]).toBeCloseTo(871.05);
    const s = pageSlots([0, 0, 1190.6, 841.9], A4);
    expect(s).toHaveLength(2); expect(s[1][0]).toBeCloseTo(595.3);
    const sm = pageSlots([0, 0, 1248.9, 900.2], A4);
    expect(sm[0][0]).toBeCloseTo(29.15); expect(sm[1][2]).toBeCloseTo(1219.75);
  });
  it("prefers a real trim box nearby", () => {
    expect(pageSlots([0, 0, 653.6, 900.2], A4, [[20, 29, 615.3, 870.9]])).toEqual([[20, 29, 615.3, 870.9]]);
  });
});

describe("alignPages", () => {
  it("skips covers and inserts and keeps order", () => {
    const idml = ["sčítání jablek hrušek", "odčítání kaštanů", "barvy duhy červená", "zebry ohrada"];
    const slots = ["obálka matika", "obsah jméno škola", "sčítání jablek hrušek matika", "odčítání kaštanů",
      "tangram mince žetony", "tangram mince žetony", "barvy duhy červená", "zebry ohrada", "obálka zadní"];
    expect(alignPages(idml, slots).slotOf).toEqual([2, 3, 6, 7]);
  });
  it("places pages without text by order", () => {
    expect(alignPages(["alfa beta", "", "gama delta"], ["alfa beta", "obrázek", "gama delta"]).slotOf).toEqual([0, 1, 2]);
  });
});

describe("SOLUTION_LAYER", () => {
  it("matches the solutions layer however it is spelled", () => {
    for (const n of ["Řešení", "řešení", "Reseni", "RESENI", "reseni 2", "ŘEŠENÍ"]) expect(SOLUTION_LAYER.test(n.normalize("NFC"))).toBe(true);
    for (const n of ["Ucebnice", "layout", "Text", "sesit"]) expect(SOLUTION_LAYER.test(n)).toBe(false);
  });
});

describe("withTimeout", () => {
  it("passes the result through when the task is quick", async () => {
    await expect(withTimeout(async () => 7, 1000, "pomalé")).resolves.toBe(7);
  });
  it("rejects with the message and aborts the task when it stalls", async () => {
    let aborted = false;
    const stalled = (signal: AbortSignal) => new Promise<never>(() => { signal.addEventListener("abort", () => { aborted = true; }); });
    await expect(withTimeout(stalled, 20, "pomalé")).rejects.toThrow("pomalé");
    expect(aborted).toBe(true);
  });
});
