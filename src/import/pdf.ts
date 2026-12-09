// PDF page rendering in the browser (pdf.js). Pages are cropped to the trim box, so
// printer's marks and bleed never reach the published images.

import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Box, PdfInfo } from "../lib/types";
import { detectTrim } from "./trim";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const RENDER_WIDTH = 1600;
export const THUMB_WIDTH = 240;

export interface OpenPdf {
  doc: pdfjs.PDFDocumentProxy;
  close: () => Promise<void>;
  info: PdfInfo;
}

export async function openPdf(file: File, pageSize: { w: number; h: number }): Promise<OpenPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const trimFromFile = detectTrim(bytes, pageSize);
  // pdf.js takes ownership of (detaches) the buffer, so scan for the trim box first.
  const task = pdfjs.getDocument({ data: bytes });
  const doc = await task.promise;
  const first = await doc.getPage(1);
  const view = first.view as Box; // CropBox (or MediaBox), PDF space
  const vw = view[2] - view[0], vh = view[3] - view[1];
  let trim: Box;
  let kind: PdfInfo["kind"];
  if (Math.abs(vw - pageSize.w) < 3 && Math.abs(vh - pageSize.h) < 3) {
    kind = "export";
    trim = view;
  } else {
    kind = "print";
    trim = trimFromFile ?? [
      view[0] + (vw - pageSize.w) / 2, view[1] + (vh - pageSize.h) / 2,
      view[0] + (vw + pageSize.w) / 2, view[1] + (vh + pageSize.h) / 2,
    ];
  }
  return { doc, close: () => task.destroy(), info: { name: file.name, size: file.size, kind, trim, pages: doc.numPages, renderWidth: RENDER_WIDTH } };
}

/** Renders one page, cropped to the trim box, as a large JPEG plus a thumbnail. */
export async function renderPage(pdf: OpenPdf, pageNumber: number): Promise<{ full: Blob; thumb: Blob }> {
  const page = await pdf.doc.getPage(pageNumber);
  const view = page.view as Box;
  const [tx0, ty0, tx1, ty1] = pdf.info.trim;
  // The trim box was measured on page 1; follow this page if its box is shifted.
  const first = await pdf.doc.getPage(1);
  const fv = first.view as Box;
  const dx = view[0] - fv[0], dy = view[1] - fv[1];
  const scale = RENDER_WIDTH / (tx1 - tx0);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((tx1 - tx0) * scale);
  canvas.height = Math.round((ty1 - ty0) * scale);
  const viewport = page.getViewport({
    scale,
    offsetX: -(tx0 + dx - view[0]) * scale,
    offsetY: -(view[3] - (ty1 + dy)) * scale,
  });
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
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
