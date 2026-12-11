import { useState } from "react";
import JSZip from "jszip";
import { api, uploadFile, type Session } from "../lib/api";
import { issuesOf, slugify } from "../lib/book";
import { bonusSlots } from "../lib/bonus";
import { navigate } from "../lib/router";
import type { Book, Page, PdfInfo } from "../lib/types";
import { importIdml, MARKER_LABEL, type IdmlFiles, type MarkerKind } from "../import/idml";
import type { DraftApi } from "./Editor";

const tick = () => new Promise((r) => setTimeout(r, 20));
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
const mm = (pt: number) => Math.round((pt / 72) * 25.4);

async function readIdml(file: File): Promise<IdmlFiles> {
  const zip = await JSZip.loadAsync(file);
  const out: IdmlFiles = {};
  const wanted = /^(designmap\.xml|Spreads\/.+\.xml|Stories\/.+\.xml|MasterSpreads\/.+\.xml)$/;
  await Promise.all(Object.values(zip.files).filter((f) => !f.dir && wanted.test(f.name)).map(async (f) => { out[f.name] = await f.async("string"); }));
  return out;
}

/**
 * Renders PDF pages (cropped to trim) and uploads them; calls onPage after each one.
 * With `solutions`, the PDF is the one exported with the solutions layer visible: only the
 * large image is kept (no thumbnail). A PDF that keeps InDesign layers ("Create Acrobat
 * Layers") serves both: pages are drawn without the solutions layer, and pages with
 * solutions are drawn a second time with it (reported through onSol).
 */
async function renderAndUpload(
  file: File, book: Pick<Book, "id" | "pages">, storage: Session["storage"],
  onProgress: (done: number, total: number) => void,
  onPage: (index: number, img: string, thumb: string | null) => void,
  solutions = false,
  onSol?: (index: number, img: string) => void,
): Promise<{ info: PdfInfo; notes: string[]; layered: boolean }> {
  const { openPdf, renderPage } = await import("../import/pdf");
  const first = book.pages[0];
  const pdf = await openPdf(file, { w: first.w, h: first.h }, book.pages.map((p) => p.text));
  const layered = !!pdf.layerCfg;
  const notes = (solutions ? pdf.notes.map((n) => `PDF s řešením – ${/^[A-ZÁ-Ž][a-zá-ž]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n}`) : [...pdf.notes]);
  const hasSol = (i: number) => book.pages[i].solutions.length > 0;
  // Pages without solutions look the same in both PDFs: skip them.
  const todo = pdf.plan.map((p, i) => ({ p, i })).filter((x) => x.p && (!solutions || hasSol(x.i)));
  const total = todo.length;
  const stamp = Date.now().toString(36);
  let pending: Promise<unknown> = Promise.resolve();
  let done = 0;
  for (const { p, i } of todo) {
    const n = String(i + 1).padStart(3, "0");
    const solName = `books/${book.id}/pages/p${n}-${stamp}-r.jpg`;
    if (solutions) {
      const { full } = await renderPage(pdf, p!.page, p!.box, layered ? "show" : undefined);
      await pending; // at most one page uploading while the next renders
      pending = uploadFile(storage, solName, full, "image/jpeg").then((img) => { onPage(i, img, null); onProgress(++done, total); });
      continue;
    }
    const { full, thumb } = await renderPage(pdf, p!.page, p!.box, layered ? "hide" : undefined);
    const sol = layered && onSol && hasSol(i) ? (await renderPage(pdf, p!.page, p!.box, "show")).full : null;
    await pending;
    pending = Promise.all([
      uploadFile(storage, `books/${book.id}/pages/p${n}-${stamp}.jpg`, full, "image/jpeg"),
      uploadFile(storage, `books/${book.id}/pages/p${n}-${stamp}-t.jpg`, thumb, "image/jpeg"),
      sol ? uploadFile(storage, solName, sol, "image/jpeg") : null,
    ]).then(([img, th, r]) => { onPage(i, img, th); if (r) onSol!(i, r); onProgress(++done, total); });
  }
  await pending;
  await pdf.close();
  return { info: pdf.info, notes, layered };
}

export function NewBook({ session }: { session: Session }) {
  const [idml, setIdml] = useState<File | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [solPdf, setSolPdf] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const add = (s: string) => setLog((l) => [...l, s]);

  async function run() {
    if (!idml || !pdf) return;
    setBusy(true); setErr(""); setLog([]);
    try {
      add(`Čtu ${idml.name}…`); await tick();
      const files = await readIdml(idml);
      const r = importIdml(files);
      if (!r.pages.length) throw new Error("V IDML se nenašly žádné strany.");
      const notes = [
        `IDML: ${r.pages.length} stran, ${r.chapters.length} kapitol`,
        `Úlohy: ${r.stats.exercises}${r.stats.loose ? ` (z toho ${r.stats.loose} s neseskupeným číslem)` : ""}`,
        `Úlohy rozpoznány podle: ${Object.entries(r.stats.byKind).map(([k, v]) => `${MARKER_LABEL[k as MarkerKind]} (${v})`).join(", ") || "nic nenalezeno"}`,
        `Názvy kapitol: ${r.stats.chapterSource === "styl" ? "podle odstavcového stylu" : r.stats.chapterSource === "vzor" ? "podle textu na vzorových stranách" : r.stats.chapterSource === "záhlaví" ? "podle záhlaví stran" : "nenalezeny"}`,
        `Řešení: ${r.stats.solutions}, ke kontrole ${r.stats.unassigned} na ${r.stats.pagesWithIssues} stranách`,
        ...r.warnings,
      ];
      notes.forEach(add);
      const name = title.trim() || idml.name.replace(/\.idml$/i, "").replace(/[_]+/g, " ");
      const now = new Date().toISOString();
      const book: Book = {
        id: `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}`, title: name, createdAt: now, updatedAt: now,
        idml: { name: idml.name, size: idml.size }, chapters: r.chapters, pages: r.pages, bonuses: [], log: notes,
      };
      await api.create(book);
      add("Kniha založena. Převádím strany PDF na obrázky (ořez na čistý formát)…");
      const pages: Page[] = book.pages;
      let lastSave = 0;
      const { info, notes: pdfNotes, layered } = await renderAndUpload(pdf, book, session.storage, (d, t) => {
        setProgress([d, t]);
        if (d - lastSave >= 15) { lastSave = d; api.save({ ...book, pages }).catch(() => {}); }
      }, (i, img, thumb) => { pages[i] = { ...pages[i], img, thumb: thumb ?? undefined }; }, false,
      (i, img) => { pages[i] = { ...pages[i], imgSol: img }; });
      pdfNotes.forEach(add);
      const pdfNote = `Ořez na čistý formát ${mm(info.trim[2] - info.trim[0])} × ${mm(info.trim[3] - info.trim[1])} mm`;
      add(pdfNote);
      let log = [...notes, ...pdfNotes, pdfNote];
      let pdfSol: PdfInfo | undefined = layered ? info : undefined;
      if (solPdf && !layered) {
        await api.save({ ...book, pages, pdf: info, log });
        add("Převádím PDF s řešením…");
        const res = await renderAndUpload(solPdf, book, session.storage, (d, t) => setProgress([d, t]),
          (i, img) => { pages[i] = { ...pages[i], imgSol: img }; }, true);
        res.notes.forEach(add);
        pdfSol = res.info;
        log = [...log, ...res.notes];
      }
      await api.save({ ...book, pages, pdf: info, pdfSol, log });
      add("Hotovo.");
      navigate(`/editor/${book.id}/podklady`);
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <>
      <div className="ed-head"><div style={{ flex: 1 }}><div className="cap">Nová kniha</div><h1>Nahrát podklady z InDesignu</h1></div></div>
      <div className="cols">
        <div className="panel grow">
          <label className="field">Název knihy<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="např. Hravý zeměpis 6 – pracovní sešit" /></label>
          <div className="cols" style={{ gap: 10 }}>
            <label className="drop grow" style={{ flexBasis: 220 }}>
              <b className="bitter">Balíček InDesign (.idml)</b><br /><span style={{ fontSize: 11, color: "var(--muted)" }}>Struktura, úlohy, vrstva řešení</span>
              <input type="file" accept=".idml" onChange={(e) => setIdml(e.target.files?.[0] ?? null)} disabled={busy} />
            </label>
            <label className="drop grow" style={{ flexBasis: 220 }}>
              <b className="bitter">PDF stran (.pdf)</b><br /><span style={{ fontSize: 11, color: "var(--muted)" }}>Tiskové i běžné, strany i dvoustrany; značky se oříznou, obálka se přeskočí. S vrstvami Acrobatu se z něj vezmou i řešení.</span>
              <input type="file" accept="application/pdf,.pdf" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} disabled={busy} />
            </label>
            <label className="drop grow" style={{ flexBasis: 220 }}>
              <b className="bitter">PDF s řešením (.pdf)</b> <span style={{ fontSize: 11, color: "var(--muted)" }}>nepovinné</span><br /><span style={{ fontSize: 11, color: "var(--muted)" }}>Jen když PDF nemá vrstvy: stejné PDF se zapnutou vrstvou řešení. Učitel uvidí řešení přesně jako v tištěné knize.</span>
              <input type="file" accept="application/pdf,.pdf" onChange={(e) => setSolPdf(e.target.files?.[0] ?? null)} disabled={busy} />
            </label>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)" }}>Soubory se zpracují přímo v tomto prohlížeči. Na server se nahrají jen obrázky stran a zjištěná struktura. Velké PDF (80+ MB) může trvat několik minut; nechte okno otevřené.</p>
          <button className="btn pri" onClick={run} disabled={!idml || !pdf || busy}>{busy ? "Zpracovávám…" : "Zpracovat"}</button>
          {progress && <><div className="progress" aria-hidden="true"><i style={{ width: `${(progress[0] / progress[1]) * 100}%` }} /></div><div style={{ fontSize: 12 }} role="status">Strana {progress[0]} / {progress[1]}</div></>}
          {err && <div className="msg err" role="alert">{err}</div>}
        </div>
        {log.length > 0 && <div className="panel side"><div className="cap">Průběh</div><div className="log mono">{log.join("\n")}</div></div>}
      </div>
    </>
  );
}

export function Sources({ d }: { d: DraftApi }) {
  const { book } = d;
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const solutions = book.pages.reduce((s, p) => s + p.solutions.filter((x) => !x.ignored).length, 0);
  const toCheck = book.pages.reduce((s, p) => s + issuesOf(p), 0);
  const issuePages = book.pages.filter((p) => issuesOf(p) > 0).length;
  const tiles: [string, string, string][] = [
    [String(book.pages.length), `stran · ${book.chapters.length} kapitol`, "info"],
    [String(book.pages.reduce((s, p) => s + p.exercises.length, 0)), "úloh s výřezem", "ok"],
    [String(solutions - toCheck), "řešení přiřazeno", "ok"],
    [String(toCheck), `řešení ke kontrole (${issuePages} stran)`, toCheck ? "warn" : "ok"],
    [String(book.pages.filter((p) => !p.img).length), "stran bez obrázku", book.pages.some((p) => !p.img) ? "warn" : "info"],
    [String(bonusSlots(book).length), "míst pro bonus (à 3 strany)", "info"],
  ];

  async function uploadSolutions(file: File) {
    setBusy(true); setMsg(null);
    try {
      const { info, notes } = await renderAndUpload(file, book, d.session.storage, (a, t) => setProgress([a, t]), (i, img) => {
        d.update((b) => ({ ...b, pages: b.pages.map((p) => (p.index === i ? { ...p, imgSol: img } : p)) }));
      }, true);
      d.update((b) => ({ ...b, pdfSol: info, log: [...b.log, `PDF s řešením: ${info.name}`, ...notes] }));
      await d.flush();
      setMsg({ kind: "ok", text: "Řešení se teď v čítance odkrývají přesně tak, jak vypadají ve vrstvě řešení." });
    } catch (e) { setMsg({ kind: "err", text: (e as Error).message }); } finally { setBusy(false); }
  }

  async function replace(file: File) {
    setBusy(true); setMsg(null);
    try {
      const { info, notes, layered } = await renderAndUpload(file, book, d.session.storage, (a, t) => setProgress([a, t]), (i, img, thumb) => {
        d.update((b) => ({ ...b, pages: b.pages.map((p) => (p.index === i ? { ...p, img, thumb: thumb ?? undefined } : p)) }));
      }, false, (i, img) => {
        d.update((b) => ({ ...b, pages: b.pages.map((p) => (p.index === i ? { ...p, imgSol: img } : p)) }));
      });
      d.update((b) => ({ ...b, pdf: info, ...(layered ? { pdfSol: info } : {}), log: [...b.log, `Nahrazeno PDF: ${info.name}`, ...notes] }));
      await d.flush();
      setMsg({ kind: "ok", text: "Obrázky stran jsou nahrazené. Úlohy, výřezy, řešení i bonusy zůstaly." });
    } catch (e) { setMsg({ kind: "err", text: (e as Error).message }); } finally { setBusy(false); }
  }

  const p = book.pdf;
  return (
    <>
      <div className="ed-head"><div style={{ flex: 1 }}><div className="cap">Krok 1 · zpracováno v prohlížeči</div><h1>Podklady</h1></div>
        <a className="btn pri" href={`/editor/${book.id}/prehled`} onClick={(e) => { e.preventDefault(); navigate(`/editor/${book.id}/prehled`); }}>Pokračovat</a></div>
      <div className="cols">
        <div className="panel grow">
          <div className="cap">Výsledek rozpoznání</div>
          <div className="tiles">{tiles.map(([v, t, k]) => <div key={t} className={`tile ${k}`}><div className="v">{v}</div><div className="t">{t}</div></div>)}</div>
          <details style={{ marginTop: 12 }}><summary>Technické podrobnosti zpracování</summary><div className="log mono">{book.log.join("\n") || "—"}</div></details>
        </div>
        <div className="panel side">
          <div className="cap">InDesign · IDML</div>
          <dl className="kv"><dt>{book.idml.name}</dt><dd>{mb(book.idml.size)}</dd></dl>
          <div className="cap" style={{ marginTop: 14 }}>Obrázky stran · PDF</div>
          {p ? (
            <dl className="kv">
              <dt>{p.name}</dt><dd>{mb(p.size)}</dd>
              <dt>Typ PDF</dt><dd>{p.kind === "print" ? "se spadávkou / značkami" : "bez značek"}</dd>
              <dt>Ořez na čistý formát</dt><dd>{mm(p.trim[2] - p.trim[0])} × {mm(p.trim[3] - p.trim[1])} mm</dd>
              {p.unused && p.unused.length > 0 && <><dt>Nepoužité strany PDF</dt><dd>{p.unused.length} (obálka, přílohy…)</dd></>}
              <dt>Tiskové značky ve výsledku</dt><dd style={{ color: "var(--teal)" }}>žádné</dd>
              <dt>Šířka obrázku strany</dt><dd>{p.renderWidth} px</dd>
            </dl>
          ) : <p className="msg warn">PDF zatím nebylo nahrané.</p>}
          <label className="btn" style={{ width: "100%", marginTop: 8 }}>
            {busy ? "Převádím…" : "Nahradit PDF kvalitnějším"}
            <input type="file" accept="application/pdf,.pdf" className="sr" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) replace(f); e.target.value = ""; }} />
          </label>
          <p style={{ fontSize: 11, color: "var(--muted)" }}>Výměna PDF zachová úlohy, výřezy, řešení i bonusy. Přepočítají se jen obrázky stran.</p>
          <div className="cap" style={{ marginTop: 14 }}>Řešení · PDF s vrstvou řešení</div>
          {book.pdfSol ? (
            <dl className="kv"><dt>{book.pdfSol.name}</dt><dd>{mb(book.pdfSol.size)}</dd>
              <dt>Stran s obrázkem řešení</dt><dd>{book.pages.filter((x) => x.imgSol).length} z {book.pages.filter((x) => x.solutions.length).length}</dd></dl>
          ) : <p style={{ fontSize: 12 }}>{solutions ? "Zatím ne: řešení se odkrývají jen jako text a vyznačená místa." : "Kniha nemá vrstvu řešení."}</p>}
          {solutions > 0 && <label className="btn" style={{ width: "100%", marginTop: 8 }}>
            {busy ? "Převádím…" : book.pdfSol ? "Nahradit PDF s řešením" : "Nahrát PDF s řešením"}
            <input type="file" accept="application/pdf,.pdf" className="sr" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadSolutions(f); e.target.value = ""; }} />
          </label>}
          {solutions > 0 && <p style={{ fontSize: 11, color: "var(--muted)" }}>Nejjednodušší: v InDesignu při exportu PDF zaškrtněte „Vytvořit vrstvy Acrobatu“ (Create Acrobat Layers) a nahrajte toto PDF místo původního. Jinak exportujte PDF se zapnutou vrstvou řešení a nahrajte ho sem. Učitel pak po kliknutí uvidí řešení přesně jako v tištěné knize: zakroužkování, čáry, vybarvení i text.</p>}
          {progress && busy && <><div className="progress"><i style={{ width: `${(progress[0] / progress[1]) * 100}%` }} /></div><div style={{ fontSize: 12 }} role="status">Strana {progress[0]} / {progress[1]}</div></>}
          {msg && <div className={`msg ${msg.kind}`} role="status">{msg.text}</div>}
        </div>
      </div>
    </>
  );
}
