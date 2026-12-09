import { useEffect, useState } from "react";
import { uploadFile } from "../lib/api";
import { bonusPrompt, bonusSlots, bonusTitleFromHtml, slotDone, suggestIdeas } from "../lib/bonus";
import { navigate } from "../lib/router";
import type { Bonus } from "../lib/types";
import { BonusFrame } from "../components/BonusFrame";
import type { DraftApi } from "./Editor";

export function Bonuses({ d, query }: { d: DraftApi; query: URLSearchParams }) {
  const { book } = d;
  const slots = bonusSlots(book);
  const idx = Math.min(Math.max((Number(query.get("str")) || (slots[0] ?? 0) + 1) - 1, 0), book.pages.length - 1);
  const page = book.pages[idx];
  const ideas = suggestIdeas(page);
  const [idea, setIdea] = useState(ideas[0]?.type ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => { setIdea(suggestIdeas(book.pages[idx]).at(0)?.type ?? ""); setMsg(null); }, [idx, book.pages]);
  const onPage = book.bonuses.filter((b) => b.page === idx);
  const go = (i: number) => navigate(`/editor/${book.id}/bonusy?str=${i + 1}`, true);

  function download() {
    const text = bonusPrompt(book, page, idea, note.trim());
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
    a.download = `bonus-zadani-str-${page.name}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function onUpload(file: File) {
    setBusy(true); setMsg(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Soubor je větší než 2 MB. Bonus má být jeden malý soubor HTML.");
      const html = await file.text();
      if (!/<html|<body|<script|<div/i.test(html)) throw new Error("Soubor nevypadá jako HTML.");
      const url = await uploadFile(d.session.storage, `books/${book.id}/bonus/str-${page.name.replace(/[^A-Za-z0-9]/g, "")}.html`, new Blob([html], { type: "text/html" }), "text/html");
      const bonus: Bonus = { id: Date.now().toString(36), page: idx, title: bonusTitleFromHtml(html) || idea || "Bonus", url, uploadedAt: new Date().toISOString() };
      d.update((b) => ({ ...b, bonuses: [...b.bonuses, bonus].sort((x, y) => x.page - y.page) }));
      setPreview(bonus.id);
      setMsg({ kind: "ok", text: `Bonus „${bonus.title}“ je přidaný ke straně ${page.name}. Zkontrolujte ho v náhledu.` });
    } catch (e) { setMsg({ kind: "err", text: (e as Error).message }); } finally { setBusy(false); }
  }

  const shown = book.bonuses.find((b) => b.id === preview);
  return (
    <>
      <div className="ed-head"><div style={{ flex: 1 }}><div className="cap">Krok 4 · zhruba každá třetí strana</div><h1>Bonusy</h1></div></div>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="cap">Plán bonusů · {slots.filter((s) => slotDone(book, s)).length} z {slots.length} míst pokryto · {book.bonuses.length} bonusů celkem</div>
        <div className="slots">
          {slots.map((s) => {
            const has = slotDone(book, s);
            return (
              <button key={s} className={`slot ${s === idx ? "cur" : ""}`} onClick={() => go(s)} aria-label={`Strana ${book.pages[s].name}${has ? ", bonus nahraný" : ""}`}>
                <b>{book.pages[s].name}</b>{has ? <span className="label">nahráno</span> : <span className="label mute">čeká</span>}
              </button>
            );
          })}
        </div>
        <p style={{ fontSize: 11, color: "var(--muted)", margin: "8px 0 0" }}>Plán je jen orientační: místo je pokryté i bonusem o stranu vedle. Bonus můžete přidat k libovolné straně.</p>
      </div>
      <div className="cols">
        <div className="panel grow">
          <label className="field">Strana
            <select value={idx} onChange={(e) => go(Number(e.target.value))}>
              {book.pages.map((p) => <option key={p.index} value={p.index}>str. {p.name}{p.title ? ` – ${p.title}` : ""}{book.bonuses.some((b) => b.page === p.index) ? " ★" : ""}</option>)}
            </select>
          </label>
          <div className="cap">Vhodné typy podle obsahu strany</div>
          <ul className="ideas">
            {ideas.map((i) => (
              <li key={i.type}><label><input type="radio" name="idea" checked={idea === i.type} onChange={() => setIdea(i.type)} />
                <span><b>{i.type}</b><br /><span style={{ fontSize: 11, color: "var(--muted)" }}>{i.why}</span></span></label></li>
            ))}
          </ul>
          <label className="field" style={{ marginTop: 12 }}>Vlastní nápad nebo upřesnění (nepovinné)
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="např. přiřazování vrstev Země k tloušťkám v km" />
          </label>
          <div className="cap">Postup</div>
          <ol style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 12 }}>
            <li>Stáhněte zadání (obsahuje text strany a požadavky na bonus).</li>
            <li>Ve vlastním Claude Code napište: „Vytvoř bonus podle tohoto zadání“ a přiložte soubor.</li>
            <li>Výsledný <code>bonus.html</code> si otevřete a vyzkoušejte, pak ho nahrajte sem.</li>
          </ol>
          <div className="row">
            <button className="btn pri" onClick={download}>Stáhnout zadání pro Claude Code (.md)</button>
            <label className="btn">{busy ? "Nahrávám…" : "Nahrát hotový bonus (.html)"}
              <input type="file" accept=".html,text/html" className="sr" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ""; }} /></label>
          </div>
          {msg && <div className={`msg ${msg.kind}`} role="status">{msg.text}</div>}
        </div>
        <div className="panel side">
          <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
            {page.thumb && <img src={page.thumb} alt={`Strana ${page.name}`} style={{ width: 90, border: "1px solid var(--line)" }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="cap">Strana {page.name}</div>
              <b className="bitter">{page.title || "bez nadpisu"}</b>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>{page.exercises.length} úloh · {book.chapters[page.chapter]?.name}</div>
            </div>
          </div>
          <div className="cap" style={{ marginTop: 14 }}>Bonusy na této straně</div>
          {!onPage.length && <p style={{ fontSize: 12, color: "var(--muted)" }}>Zatím žádný.</p>}
          {onPage.map((b) => (
            <div key={b.id} className="row" style={{ justifyContent: "space-between", borderTop: "1px solid var(--line)", padding: "6px 0" }}>
              <input aria-label="Název bonusu" value={b.title} style={{ flex: 1, minWidth: 0, border: "1px solid var(--line)", borderRadius: 6, padding: "4px 6px", background: "var(--surface)" }}
                onChange={(e) => { const v = e.target.value; d.update((bk) => ({ ...bk, bonuses: bk.bonuses.map((x) => (x.id === b.id ? { ...x, title: v } : x)) })); }} />
              <button className="btn small" onClick={() => setPreview(preview === b.id ? null : b.id)}>{preview === b.id ? "Zavřít" : "Náhled"}</button>
              <button className="btn small" onClick={() => { if (confirm(`Odebrat bonus „${b.title}“?`)) d.update((bk) => ({ ...bk, bonuses: bk.bonuses.filter((x) => x.id !== b.id) })); }}>Odebrat</button>
            </div>
          ))}
        </div>
      </div>
      {shown && <div className="panel" style={{ marginTop: 16 }}><div className="cap">Náhled · {shown.title}</div><BonusFrame bonus={shown} /></div>}
    </>
  );
}
