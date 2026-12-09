import { assign } from "../import/idml";
import type { Book, Page } from "./types";

export const issuesOf = (p: Page) => assign(p).unassigned.length;

/** Reader spreads: IDML facing pages when the document has them, otherwise 1 | 2-3 | 4-5 ... */
export function spreadsOf(pages: Page[]): number[][] {
  const bySpread = new Map<number, number[]>();
  for (const p of pages) bySpread.set(p.spread, [...(bySpread.get(p.spread) || []), p.index]);
  if ([...bySpread.values()].some((v) => v.length > 1)) return [...bySpread.values()];
  const out: number[][] = pages.length ? [[0]] : [];
  for (let i = 1; i < pages.length; i += 2) out.push(i + 1 < pages.length ? [i, i + 1] : [i]);
  return out;
}

export function slugify(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "kniha";
}

export const pageLabel = (b: Book, i: number) => b.pages[i]?.name ?? String(i + 1);
