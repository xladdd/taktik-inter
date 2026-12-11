// PDF page rendering in the browser (pdf.js). Pages are cropped to the trim box, so
// printer's marks and bleed never reach the published images. Spreads are split into pages.

import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Box, PdfInfo } from "../lib/types";
import { allTrims } from "./trim";
import { alignPages, pageSlots, SOLUTION_LAYER } from "./match";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const RENDER_WIDTH = 1600;
export const THUMB_WIDTH = 240;

export interface OpenPdf {
  doc: pdfjs.PDFDocumentProxy;
  close: () => Promise<void>;
  info: PdfInfo;
  /** For each IDML page: PDF page number (1-based) and the page area in PDF space, or null. */
  plan: ({ page: number; box: Box } | null)[];
  notes: string[];
  /** Optional-content (Acrobat layer) ids of the solutions layer, when the PDF keeps InDesign layers. */
  solLayers: string[];
  /** Layer visibility configs: solutions hidden / shown (only when solLayers is non-empty). */
  layerCfg?: { hide: ReturnType<pdfjs.PDFDocumentProxy["getOptionalContentConfig"]>; show: ReturnType<pdfjs.PDFDocumentProxy["getOptionalContentConfig"]> };
}


/**
 * Opens the PDF and works out where each IDML page is in it: single pages or spreads,
 * with or without marks, extra pages (covers, inserts) skipped by matching the text.
 */
export async function openPdf(file: File, pageSize: { w: number; h: number }, idmlTexts: string[]): Promise<OpenPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const trims = allTrims(bytes, pageSize);
  // pdf.js takes ownership of (detaches) the buffer, so scan for trim boxes first.
  const task = pdfjs.getDocument({ data: bytes });
  const doc = await task.promise;
  const slots: { page: number; box: Box; text: string }[] = [];
  let spreads = 0, marked = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const view = page.view as Box;
    const boxes = pageSlots(view, pageSize, trims);
    if (boxes.length > 1) spreads++;
    if (boxes[0][0] - view[0] > 3 || boxes[0][1] - view[1] > 3) marked++;
    const tc = await page.getTextContent();
    const texts = boxes.map(() => [] as string[]);
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      const i = boxes.findIndex((b) => x >= b[0] - 2 && x < b[2] && y >= b[1] - 2 && y <= b[3] + 2);
      if (i >= 0) texts[i].push(it.str);
    }
    boxes.forEach((box, i) => slots.push({ page: n, box, text: texts[i].join(" ") }));
    page.cleanup();
  }
  const notes: string[] = [];
  const { slotOf, confidence } = alignPages(idmlTexts, slots.map((s) => s.text));
  const plan = slotOf.map((j) => (j >= 0 ? { page: slots[j].page, box: slots[j].box } : null));
  const used = new Set(plan.filter(Boolean).map((p) => p!.page));
  const unused = Array.from({ length: doc.numPages }, (_, i) => i + 1).filter((n) => !used.has(n));
  notes.push(`PDF: ${doc.numPages} stran${spreads ? ` (z toho ${spreads} dvoustran)` : ""}${marked ? `, ${marked} se spadávkou/značkami` : ""}.`);
  notes.push(`Spárováno ${plan.filter(Boolean).length} z ${idmlTexts.length} stran IDML podle textu (shoda ${Math.round(confidence * 100)} %).`);
  if (unused.length) notes.push(`Nepoužité strany PDF (obálka, přílohy apod.): ${ranges(unused)}.`);
  const missing = plan.map((p, i) => (p ? 0 : i + 1)).filter(Boolean);
  if (missing.length) notes.push(`Pozor: pro ${missing.length} stran IDML se v PDF nenašla odpovídající strana: ${ranges(missing)}.`);
  if (confidence < 0.1) notes.push("Pozor: text PDF se s IDML téměř neshoduje (převedené písmo do křivek?). Strany se párovaly podle pořadí; zkontrolujte je.");
  // "Create Acrobat Layers" in InDesign's PDF export keeps the layers as optional content.
  const solLayers: string[] = [];
  const oc = await doc.getOptionalContentConfig();
  for (const [id, g] of oc) if (SOLUTION_LAYER.test(String(g?.name ?? "").normalize("NFC"))) solLayers.push(id);
  let layerCfg: OpenPdf["layerCfg"];
  if (solLayers.length) {
    const cfg = async (show: boolean) => {
      const c = await doc.getOptionalContentConfig();
      for (const id of solLayers) c.setVisibility(id, show, false);
      return c;
    };
    layerCfg = { hide: cfg(false), show: cfg(true) };
    notes.push("PDF obsahuje vrstvu řešení: strany se vykreslí bez ní a řešení se odkryjí přesně jako v tištěné knize.");
  }
  const first = plan.find(Boolean);
  const trim = first?.box ?? (slots[0]?.box ?? [0, 0, pageSize.w, pageSize.h]);
  return {
    doc, close: () => task.destroy(), plan, notes, solLayers, layerCfg,
    info: { name: file.name, size: file.size, kind: marked ? "print" : "export", trim, pages: doc.numPages, renderWidth: RENDER_WIDTH, unused },
  };
}

const ranges = (ns: number[]) => {
  const out: string[] = [];
  for (let i = 0; i < ns.length; i++) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    out.push(i === j ? String(ns[i]) : `${ns[i]}–${ns[j]}`);
    i = j;
  }
  return out.join(", ");
};

/** Renders one page area (PDF space), e.g. a trimmed page or half of a spread, as a large JPEG plus a thumbnail. */
export async function renderPage(pdf: OpenPdf, pageNumber: number, box: Box, layer?: "hide" | "show"): Promise<{ full: Blob; thumb: Blob }> {
  const page = await pdf.doc.getPage(pageNumber);
  const view = page.view as Box;
  const [tx0, ty0, tx1, ty1] = box;
  const scale = RENDER_WIDTH / (tx1 - tx0);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((tx1 - tx0) * scale);
  canvas.height = Math.round((ty1 - ty0) * scale);
  const viewport = page.getViewport({
    scale,
    offsetX: -(tx0 - view[0]) * scale,
    offsetY: -(view[3] - ty1) * scale,
  });
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const optionalContentConfigPromise = layer && pdf.layerCfg ? pdf.layerCfg[layer] : undefined;
  await page.render({ canvas, canvasContext: ctx, viewport, optionalContentConfigPromise }).promise;
  page.cleanup();
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = THUMB_WIDTH;
  thumbCanvas.height = Math.round(canvas.height * (THUMB_WIDTH / canvas.width));
  const tctx = thumbCanvas.getContext("2d")!;
  tctx.imageSmoothingQuality = "high";
  tctx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const toJpeg = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("Stránku se nepodařilo převést na obrázek."))), "image/jpeg", q));
  const [full, thumb] = await Promise.all([toJpeg(canvas, 0.85), toJpeg(thumbCanvas, 0.8)]);
  canvas.width = canvas.height = thumbCanvas.width = thumbCanvas.height = 0;
  return { full, thumb };
}
