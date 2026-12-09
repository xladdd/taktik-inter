import { useState } from "react";
import { api } from "../lib/api";
import { issuesOf } from "../lib/book";
import { bonusSlots, slotDone } from "../lib/bonus";
import type { DraftApi } from "./Editor";

export function Publish({ d }: { d: DraftApi }) {
  const { book } = d;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const noImg = book.pages.filter((p) => !p.img).length;
  const issues = book.pages.filter((p) => issuesOf(p) > 0).length;
  const reviewed = book.pages.filter((p) => p.reviewed).length;
  const unnamed = book.chapters.filter((c) => !c.found).length;
  const checks: { ok: boolean; block?: boolean; text: string }[] = [
    { ok: noImg === 0, block: true, text: noImg ? `${noImg} stran nemá obrázek (nahrajte PDF)` : "Všechny strany mají obrázek bez tiskových značek" },
    { ok: issues === 0, text: issues ? `${issues} stran má řešení mimo úlohy (čtenář je neuvidí)` : "Všechna řešení patří k úlohám" },
    { ok: unnamed === 0, text: unnamed ? `${unnamed} kapitol má výchozí název` : "Kapitoly mají názvy" },
    { ok: reviewed === book.pages.length, text: `Zkontrolováno ${reviewed} z ${book.pages.length} stran` },
    { ok: bonusSlots(book).every((s) => slotDone(book, s)), text: `Bonusy: ${book.bonuses.length}, pokryto ${bonusSlots(book).filter((s) => slotDone(book, s)).length} z ${bonusSlots(book).length} navržených míst` },
  ];
  const blocked = checks.some((c) => c.block && !c.ok);

  async function publish() {
    setBusy(true); setMsg(null);
    try {
      await d.flush();
      const r = await api.publish(book.id);
      await d.reload();
      setMsg({ kind: "ok", text: `Publikováno jako verze ${r.version}. Čtenáři ji uvidí hned.` });
    } catch (e) { setMsg({ kind: "err", text: (e as Error).message }); } finally { setBusy(false); }
  }

  const link = `${location.origin}/kniha/${book.id}`;
  return (
    <>
      <div className="ed-head"><div style={{ flex: 1 }}><div className="cap">Krok 5 · na tuto platformu</div><h1>Publikovat</h1></div></div>
      <div className="cols">
        <div className="panel grow">
          <div className="cap">Kontrola před publikací</div>
          <ul style={{ listStyle: "none", padding: 0, margin: "0 0 14px", display: "grid", gap: 6 }}>
            {checks.map((c) => (
              <li key={c.text} className="row"><span className={`label ${c.ok ? "" : c.block ? "warn" : "mute"}`}>{c.ok ? "OK" : c.block ? "CHYBA" : "POZOR"}</span>{c.text}</li>
            ))}
          </ul>
          <p style={{ fontSize: 12, color: "var(--muted)" }}>Publikace vytvoří novou verzi. Čtenáři vidí vždy jen poslední publikovanou verzi; další úpravy v editoru se k nim dostanou až po dalším publikování.</p>
          <button className="btn pri" onClick={publish} disabled={busy || blocked}>{busy ? "Publikuji…" : "Publikovat novou verzi"}</button>
          {msg && <div className={`msg ${msg.kind}`} role="status">{msg.text}</div>}
        </div>
        <div className="panel side">
          <div className="cap">Adresa pro učitele a žáky</div>
          <p style={{ wordBreak: "break-all", fontSize: 12 }}><a href={`/kniha/${book.id}`} target="_blank" rel="noreferrer">{link}</a></p>
          <div className="cap" style={{ marginTop: 14 }}>Verze</div>
          {!d.versions.length && <p style={{ fontSize: 12, color: "var(--muted)" }}>Kniha zatím není publikovaná.</p>}
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 12 }}>
            {d.versions.map((v, i) => (
              <li key={v.file} className="row" style={{ justifyContent: "space-between", borderTop: "1px solid var(--line)", padding: "6px 0" }}>
                <span>verze {Number(v.file.split("-")[0])}</span>
                <span style={{ color: "var(--muted)" }}>{new Date(v.at).toLocaleString("cs-CZ")}</span>
                {i === 0 && <span className="label">aktuální</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
