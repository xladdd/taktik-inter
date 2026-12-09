# Taktik Interaktivita (prototype)

Replacement for the in-house interactive-textbook platform. E-learning engineers upload an
InDesign package (IDML + PDF); the app builds the interactive book automatically (chapters,
page images, zoom boxes per exercise, per-answer reveals from the solutions layer). Engineers
fix only the one-off cases, add bonuses, and publish. Teachers and pupils read the published
book on the same platform.

## 1. Requirements

- **Import**: IDML + PDF. The PDF may be a print PDF (bleed, printer's marks) or a plain export;
  published page images never show printer's marks. Engineers can replace the PDF with a
  better one without losing any edits.
- **Automatic structure**: chapters, page titles, exercises (number bubbles), exercise boxes and
  solution reveals from the solutions layer. Anything that cannot be placed is flagged.
- **Review**: engineers see flagged pages, accept the suggested fix or adjust boxes and
  assignments by hand.
- **Bonuses**: roughly one every 3 pages, on any page. No AI API in the app yet: the engineer
  downloads a prompt (`.md`), runs it in their own Claude Code, and uploads the resulting
  single-file `bonus.html`.
- **Publishing**: onto this platform (no export/handoff). Readers see only the latest
  published version.
- **Reader**: textbook first. Bonuses are bookmark tabs peeking out behind the page. Teacher
  mode reveals answers in the zoomed exercise, pupil mode hides them. Czech UI.
- Light and fast on old school PCs and tablets; usable at phone width and by keyboard.

## 2. Decisions

- **Stack**: Vite + React + TypeScript; Vercel Functions in `api/` (Web `Request`/`Response`).
- **Processing happens in the browser** (JSZip + DOMParser for IDML, pdf.js for the PDF). Print
  PDFs are 80+ MB, far above the Vercel function body limit; only page JPEGs (1600 px wide +
  240 px thumbnails) and JSON are uploaded.
- **Trim**: the PDF's `/TrimBox` matching the IDML page size; otherwise the IDML page size
  centred in the PDF page; a PDF whose page already equals the IDML size is used as is.
- **Storage**: Vercel Blob (`BLOB_READ_WRITE_TOKEN`), public blobs. Every JSON write uses a new
  pathname (no stale CDN reads): `books/<id>/draft/<ts>.json` (latest wins, two kept),
  `books/<id>/published/<version>-<ts>.json`, `books/<id>/pages/*`, `books/<id>/bonus/*`.
  Without a token (local development only) files go to `.data/`.
- **Login**: one shared editor password (`EDITOR_PASSWORD`). If it is not set, the editor is
  open outside production and locked in production. Readers need no account. No tracking.
- **Bonus isolation**: bonus HTML runs in `<iframe sandbox="allow-scripts">` via `srcdoc`
  (opaque origin: no cookies, storage or access to the app).
- **Teacher/pupil**: a switch in the reader (prototype; answers are not access-controlled).
- **Design**: editor is compact Taktik style (Bitter headings, orange/teal, light/dark theme);
  reader is Atlas-like and textbook-first.

## 3. Import conventions (Taktik workbooks)

- Exercise marker: a linked graphic named `bublina*` plus a number text frame `1.`; grouped or
  just overlapping. The exercise box runs from the marker to the next marker (last one to the
  page bottom), full content width.
- Solutions: every item on the layer whose name contains `řešení`/`reseni`. Text frames reveal
  their text; lines/shapes reveal a coloured mark. A solution belongs to the exercise whose box
  contains its vertical centre; otherwise it is flagged.
- Chapter name: paragraph style `NADPIS VPRAVO ROH` (usually on master pages); page topic:
  `NADPIS VLEVO SIPKA`.
- Reader spreads: InDesign facing pages if present, else 1 | 2–3 | 4–5 …

## 4. Development

```bash
npm install
npm run dev        # app + api/ functions + local .data/ storage on http://localhost:5173
npm run check      # type-check, tests, build
IDML_DIR=/path/to/unzipped-idml npx vitest run tests/real-idml.test.ts   # optional real-file check
```

Environment variables (Vercel project settings):

| Variable | Purpose |
| --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob store (added when the store is connected to the project) |
| `EDITOR_PASSWORD` | shared editor password; required for the editor in production |

Routes: `/` shelf of published books · `/kniha/<id>` reader · `/editor` engineer editor.

## 5. Hosting

Vercel project `taktik-inter` (linked to this repository) with the Blob store `taktik-inter-blob`
(region fra1) connected; `BLOB_READ_WRITE_TOKEN` is set by the connection. Every push deploys.
