// Pairs PDF pages with IDML pages. A PDF can hold single pages or two-page spreads, with or
// without bleed and printer's marks, and can include pages that are not in the IDML (covers,
// cut-out inserts). Each PDF page is split into page "slots", and slots are matched to IDML
// pages by their words, keeping the order of both.

import type { Box } from "../lib/types";

/** Page areas (PDF space) inside one PDF page: one for a single page, two for a spread. */
export function pageSlots(view: Box, size: { w: number; h: number }, trims: Box[] = []): Box[] {
  const [vx0, vy0, vx1, vy1] = view;
  const vw = vx1 - vx0, vh = vy1 - vy0;
  // Much smaller than the IDML page: a differently sized export; use it whole.
  if (vw < size.w * 0.9 || vh < size.h * 0.9) return [view];
  const k = Math.min(2, Math.max(1, Math.round(vw / size.w)));
  const mx = Math.max(0, (vw - k * size.w) / 2), my = Math.max(0, (vh - size.h) / 2);
  const out: Box[] = [];
  for (let i = 0; i < k; i++) {
    const x0 = vx0 + mx + i * size.w, y0 = vy0 + my;
    const guess: Box = [x0, y0, x0 + size.w, y0 + size.h];
    // A real TrimBox from the file wins when it is close (marks need not be symmetric).
    const t = trims.find((b) => b.every((v, j) => Math.abs(v - guess[j]) < 12));
    out.push(t ?? guess);
  }
  return out;
}

export const words = (text: string) => new Set((text.normalize("NFC").toLowerCase().match(/\p{L}{3,}/gu) || []));

function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / (a.size + b.size - common);
}

export interface Alignment {
  /** For each IDML page, the slot index it uses, or -1. */
  slotOf: number[];
  /** Average similarity of the matched pages (0–1); near 0 means the text did not help. */
  confidence: number;
}

/**
 * Order-keeping alignment (like a diff): slots may be skipped freely (covers, inserts),
 * IDML pages only at a cost. Pages without text fall into place by order.
 */
export function alignPages(idml: string[], slots: string[]): Alignment {
  const A = idml.map(words), B = slots.map(words);
  const n = A.length, m = B.length;
  const MISS = 0.3, EPS = 0.02;
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const how = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 1 skip slot, 2 skip page, 3 match
  for (let i = 1; i <= n; i++) { dp[i][0] = -i * MISS; how[i][0] = 2; }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const match = dp[i - 1][j - 1] + similarity(A[i - 1], B[j - 1]) + EPS;
    const skipSlot = dp[i][j - 1], skipPage = dp[i - 1][j] - MISS;
    if (match >= skipSlot && match >= skipPage) { dp[i][j] = match; how[i][j] = 3; }
    else if (skipSlot >= skipPage) { dp[i][j] = skipSlot; how[i][j] = 1; }
    else { dp[i][j] = skipPage; how[i][j] = 2; }
  }
  const slotOf = new Array<number>(n).fill(-1);
  let total = 0, matched = 0;
  for (let i = n, j = m; i > 0;) {
    const h = how[i][j];
    if (h === 3) { slotOf[i - 1] = j - 1; total += similarity(A[i - 1], B[j - 1]); matched++; i--; j--; }
    else if (h === 1) j--;
    else i--;
  }
  return { slotOf, confidence: matched ? total / matched : 0 };
}

/** Name of the solutions layer ("Řešení", "RESENI", …), in the IDML and in a layered PDF. */
export const SOLUTION_LAYER = /[rř]e[sš]en[ií]/iu;
