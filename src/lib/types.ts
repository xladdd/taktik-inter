// Shared data model for the editor (draft) and the reader (published snapshot).
// All geometry is in PDF points, relative to the trimmed page's top-left corner.

export type Box = [x0: number, y0: number, x1: number, y1: number];

export interface Solution {
  id: string;
  /** "text" reveals its text; "shape" (lines, arrows, circles) reveals a coloured mark. */
  kind: "text" | "shape";
  b: Box;
  text: string;
  /** Manually pinned to an exercise id; otherwise assigned by position. */
  ex?: string;
  /** Hidden by the engineer (decoration, duplicate). Never shown to readers. */
  ignored?: boolean;
}

export interface Exercise {
  id: string;
  n: string;
  box: Box;
  /** Text of the assignment inside the box (for bonus prompts). */
  text: string;
  /** Marker number frame was not grouped with its bubble in InDesign. */
  loose?: boolean;
}

export interface Page {
  index: number;
  name: string;
  /** IDML spread index; the reader shows pages of one spread side by side. */
  spread: number;
  title: string;
  chapter: number;
  w: number;
  h: number;
  img?: string;
  thumb?: string;
  /** The same page with the solutions layer visible (from the "PDF s řešením"). */
  imgSol?: string;
  exercises: Exercise[];
  solutions: Solution[];
  reviewed?: boolean;
  /** Short plain text of the page (bonus prompts). */
  text: string;
}

export interface Chapter {
  name: string;
  /** False when the name could not be found in the IDML. */
  found: boolean;
  color: string;
}

export interface Bonus {
  id: string;
  page: number;
  title: string;
  url: string;
  uploadedAt: string;
}

export interface PdfInfo {
  name: string;
  size: number;
  kind: "print" | "export";
  /** Trim box inside the PDF page, in points from the bottom-left (PDF space). */
  trim: Box;
  pages: number;
  renderWidth: number;
  /** PDF pages not used for any IDML page (covers, inserts). */
  unused?: number[];
}

export interface Book {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  idml: { name: string; size: number };
  pdf?: PdfInfo;
  /** PDF exported with the solutions layer visible; answers are revealed as cut-outs of it. */
  pdfSol?: PdfInfo;
  chapters: Chapter[];
  pages: Page[];
  bonuses: Bonus[];
  /** Import notes shown under "Technické podrobnosti". */
  log: string[];
}

export interface PublishedBook extends Book {
  version: number;
  publishedAt: string;
}

export interface BookSummary {
  id: string;
  title: string;
  updatedAt: string;
  pages: number;
  cover?: string;
  published?: { version: number; publishedAt: string };
}
