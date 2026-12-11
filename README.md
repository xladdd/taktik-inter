# Taktik Interaktivita (prototype)

Replacement for the in-house interactive-textbook platform. E-learning engineers upload an
InDesign package (IDML + PDF); the app builds the interactive book automatically (chapters,
page images, zoom boxes per exercise, per-answer reveals from the solutions layer). Engineers
fix only the one-off cases, add bonuses, and publish. Teachers and pupils read the published
book on the same platform.

## 1. Requirements

- **Import**: IDML + PDF. The PDF may be a print PDF (bleed, printer's marks) or a plain export,
  single pages or spreads, and may include pages that are not in the IDML (covers, inserts);
  published page images never show printer's marks. Book layouts differ, so detection tries
  several known patterns and reports which one it used. Engineers can replace the PDF with a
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
  mode reveals an answer by clicking its place on the page (or in the zoomed exercise), pupil
  mode hides them. Czech UI.
- Light and fast on old school PCs and tablets; usable at phone width and by keyboard.

## 2. Decisions

- **Stack**: Vite + React + TypeScript; Vercel Functions in `api/` (Web `Request`/`Response`).
- **Processing happens in the browser** (JSZip + DOMParser for IDML, pdf.js for the PDF). Print
  PDFs are 80+ MB, far above the Vercel function body limit; only page JPEGs (1600 px wide +
  240 px thumbnails) and JSON are uploaded.
- **Trim and page pairing**: each PDF page is split into one or two page areas (spreads), each
  the IDML page size centred in the page (or a matching `/TrimBox` from the file). Areas are
  paired with IDML pages by their words with an order-keeping alignment, so covers and inserts
  are skipped; unused PDF pages and unmatched IDML pages are listed in the import log.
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

- Exercise markers, by strength (the import log says which one was used):
  1. a linked graphic named `bublina*` with a number frame `1.` on it (grouped or overlapping);
  2. a label (`1`, `1.` or a letter `A`) in a frame anchored at the very start of the
     instruction text;
  3. a stand-alone number frame with the instruction text starting right after it;
  4. an instruction that starts with `1.`/`1)`.
  The book's convention is the strongest kind that is common in it (found at least
  3 times and at least as often as 15 % of the page count);
  only that kind is used, so unit numbers, lesson tabs and table digits do not count. With
  the weak kinds 3–4, the longest growing run of numbers on a page is kept.
- No zoom-in where it is unclear: an exercise whose box is almost all one big illustration
  (≥ 40 % of the page, e.g. "Watch the video" on a unit opener) gets no exercise box; the log
  says how many. If that would hit over 40 % of exercises, nothing is dropped (the picture is
  a page background).
- Exercise box: from the marker down to the next marker in the same column. Markers side by
  side, or an exercise starting further right while this one still runs (also when the
  columns start at different heights), split the page into columns.
- Solutions: every item on the layer whose name contains `řešení`/`reseni` (books without one
  get no solutions; the log says so). Text frames reveal their text; lines/shapes reveal a
  coloured mark. A solution belongs to the exercise box that
  contains its centre, else the nearest box at the same height; otherwise it is flagged.
- Solution appearance: by default the reveal is the IDML text or a coloured mark. If the PDF
  was exported with "Create Acrobat Layers", the app finds the solutions layer in it (same
  name rule), renders the page images without it and, for pages with solutions, a second
  image with it; each reveal then shows that image cut out at the solution's box (circles,
  lines, colouring exactly as printed). A PDF without layers can be paired with a second,
  optional "PDF s řešením" exported with the solutions layer visible (on import or later in
  Podklady).
- Chapter name: paragraph style `NADPIS VPRAVO ROH` (or any style named *kapitola/chapter*), on
  the page or its master; otherwise the short text that only some master pages carry (text on
  most masters, like the book title, is skipped; capitals and shorter text preferred);
  otherwise the running head printed on the pages (short text at one spot near the top or
  bottom edge that repeats on several pages but not on most of them).
  Page topic: `NADPIS VLEVO SIPKA`.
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
(region fra1) connected; `BLOB_READ_WRITE_TOKEN` is set by the connection. `main` is the only
branch and the production branch: every push to it deploys https://taktik-inter.vercel.app.
