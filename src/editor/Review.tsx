import { useRef, useState } from "react";
import { applyFix, assign, suggestFix } from "../import/idml";
import { ExerciseZoom } from "../components/ExerciseZoom";
import { issuesOf } from "../lib/book";
import { navigate } from "../lib/router";
import type { Box, Exercise, Page } from "../lib/types";
import type { DraftApi } from "./Editor";

type Edge = "t" | "b" | "l" | "r";

export function Review({ d, query }: { d: DraftApi; query: URLSearchParams }) {
  const { book } = d;
  const count = book.pages.length;
  const idx = Math.min(Math.max((Number(query.get("str")) || 1) - 1, 0), count - 1);
  const page = book.pages[idx];
  const [selEx, setSelEx] = useState<string | null>(null);
  const [selSol, setSelSol] = useState<string | null>(null);
  const [showSol, setShowSol] = useState(true);
  const viewRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; edge: Edge; start: Box; x: number; y: number } | null>(null);

  const go = (i: number) => { setSelEx(null); setSelSol(null); navigate(`/editor/${book.id}/kontrola?str=${i + 1}`, true); };
  const setPage = (fn: (p: Page) => Page) => d.update((b) => ({ ...b, pages: b.pages.map((p) => (p.index === idx ? fn(p) : p)) }));
  const { byEx, unassigned } = assign(page);
  const unassignedIds = new Set(unassigned.map((s) => s.id));
  const fix = suggestFix(page);
  const fixEx = fix && page.exercises.find((e) => e.id === fix.exerciseId);
  const ex = page.exercises.find((e) => e.id === selEx) ?? null;
  const sol = page.solutions.find((s) => s.id === selSol) ?? null;
  const nextIssue = [...book.pages.slice(idx + 1), ...book.pages.slice(0, idx)].find((p) => issuesOf(p) > 0);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  function onDown(e: React.PointerEvent, id: string, edge: Edge) {
    e.stopPropagation(); e.preventDefault();
    const x = page.exercises.find((q) => q.id === id)!;
    drag.current = { id, edge, start: x.box, x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onMove(e: React.PointerEvent) {
    const g = drag.current, el = viewRef.current;
    if (!g || !el) return;
    const k = page.w / el.getBoundingClientRect().width;
    const dx = (e.clientX - g.x) * k, dy = (e.clientY - g.y) * k;
    const b = [...g.start] as Box;
    if (g.edge === "t") b[1] = Math.min(Math.max(0, g.start[1] + dy), b[3] - 10);
    if (g.edge === "b") b[3] = Math.max(Math.min(page.h, g.start[3] + dy), b[1] + 10);
    if (g.edge === "l") b[0] = Math.min(Math.max(0, g.start[0] + dx), b[2] - 10);
    if (g.edge === "r") b[2] = Math.max(Math.min(page.w, g.start[2] + dx), b[0] + 10);
    const box = b.map((v) => Math.round(v * 10) / 10) as Box;
    setPage((p) => ({ ...p, exercises: p.exercises.map((q) => (q.id === g.id ? { ...q, box } : q)) }));
  }
  const onUp = () => { drag.current = null; };

  function nudge(id: string, edge: Edge, delta: number) {
    setPage((p) => ({ ...p, exercises: p.exercises.map((q) => {
      if (q.id !== id) return q;
      const b = [...q.box] as Box;
      const i = { l: 0, t: 1, r: 2, b: 3 }[edge];
      b[i] = Math.round((b[i] + delta) * 10) / 10;
      return b[2] - b[0] > 10 && b[3] - b[1] > 10 ? { ...q, box: b } : q;
    }) }));
  }

  function addExercise() {
    const nums = page.exercises.map((e) => Number(e.n)).filter(Number.isFinite);
    const y = page.exercises.length ? Math.min(page.h - 140, Math.max(...page.exercises.map((e) => e.box[3])) + 10) : 80;
    const e: Exercise = { id: `${idx}-m${Date.now().toString(36)}`, n: String(nums.length ? Math.max(...nums) + 1 : 1), box: [30, y, page.w - 30, Math.min(page.h - 20, y + 120)], text: "" };
    setPage((p) => ({ ...p, exercises: [...p.exercises, e].sort((a, b) => a.box[1] - b.box[1]) }));
    setSelEx(e.id);
  }

  return (
    <>
      <div className="ed-head">
        <div style={{ flex: 1 }}><div className="cap">Krok 3 · kontrola</div><h1>Strana {page.name}{page.title ? ` · ${page.title}` : ""}</h1></div>
        <div className="row">
          <button className="btn" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Předchozí strana">‹</button>
          <select className="btn" value={idx} onChange={(e) => go(Number(e.target.value))} aria-label="Strana">
            {book.pages.map((p) => <option key={p.index} value={p.index}>str. {p.name}{issuesOf(p) ? " ⚠" : ""}</option>)}
          </select>
          <button className="btn" onClick={() => go(idx + 1)} disabled={idx === count - 1} aria-label="Další strana">›</button>
          {nextIssue && <button className="btn pri" onClick={() => go(nextIssue.index)}>Další strana s problémem</button>}
        </div>
      </div>
      <div className="review">
        <div>
          <div className="row" style={{ marginBottom: 8, justifyContent: "space-between" }}>
            <label className="row" style={{ fontSize: 12 }}><input type="checkbox" checked={showSol} onChange={(e) => setShowSol(e.target.checked)} /> Zobrazit řešení</label>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>Klikněte na úlohu a táhněte oranžové úchyty. Červené = řešení mimo úlohy.</span>
          </div>
          <div className="pageview" ref={viewRef} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onClick={() => { setSelEx(null); setSelSol(null); }}>
            {page.img ? <img src={page.img} alt={`Strana ${page.name}`} draggable={false} /> : <div className="noimg">Strana nemá obrázek – nahrajte PDF v kroku Podklady.</div>}
            {page.exercises.map((e) => {
              const sel = e.id === selEx;
              return (
                <div key={e.id} className={`exbox ${sel ? "sel" : ""}`} role="button" tabIndex={0} aria-label={`Úloha ${e.n}`} aria-pressed={sel}
                  style={{ left: pct(e.box[0], page.w), top: pct(e.box[1], page.h), width: pct(e.box[2] - e.box[0], page.w), height: pct(e.box[3] - e.box[1], page.h) }}
                  onClick={(ev) => { ev.stopPropagation(); setSelEx(e.id); setSelSol(null); }}
                  onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setSelEx(e.id); } }}>
                  <span className="tag">{e.n}</span>
                  {sel && (["t", "b", "l", "r"] as Edge[]).map((h) => <span key={h} className={`h ${h}`} onPointerDown={(ev) => onDown(ev, e.id, h)} />)}
                </div>
              );
            })}
            {showSol && page.solutions.map((s) => {
              const cls = s.ignored ? "ign" : unassignedIds.has(s.id) ? "un" : "";
              return (
                <button key={s.id} type="button" className={`solbox ${cls} ${s.id === selSol ? "pick" : ""}`}
                  title={s.text || "značka (čára, kroužek)"} aria-label={`Řešení ${s.text || "značka"}`}
                  style={{ left: pct(s.b[0], page.w), top: pct(s.b[1], page.h), width: pct(Math.max(s.b[2] - s.b[0], 3), page.w), height: pct(Math.max(s.b[3] - s.b[1], 3), page.h) }}
                  onClick={(ev) => { ev.stopPropagation(); setSelSol(s.id); }} />
              );
            })}
          </div>
        </div>

        <div style={{ display: "grid", gap: 12 }}>
          {unassigned.length > 0 && (
            <div className="panel" style={{ borderLeft: "4px solid var(--orange)" }}>
              <div className="cap" style={{ color: "var(--warn)" }}>Ke kontrole</div>
              <p style={{ margin: "0 0 8px" }}><b>Řešení mimo všechny úlohy: {unassigned.length}</b></p>
              {fixEx && <p style={{ margin: "0 0 10px", fontSize: 12 }}>Návrh: rozšířit úlohu <b>{fixEx.n}</b> tak, aby je zahrnula.</p>}
              <div className="row">
                {fix && <button className="btn ok" onClick={() => { setPage((p) => applyFix(p)); setSelEx(fix.exerciseId); }}>Přijmout návrh</button>}
                <button className="btn" onClick={() => setPage((p) => ({ ...p, solutions: p.solutions.map((s) => (unassignedIds.has(s.id) ? { ...s, ignored: true } : s)) }))}>Skrýt je</button>
              </div>
            </div>
          )}

          {sol && (
            <div className="panel">
              <div className="cap">Vybrané řešení</div>
              <p style={{ margin: "0 0 8px" }}><b>{sol.text || "značka (čára, šipka, kroužek)"}</b><br />
                <span style={{ fontSize: 12, color: "var(--muted)" }}>{sol.ignored ? "skryté" : unassignedIds.has(sol.id) ? "nepatří k žádné úloze" : `patří k úloze ${page.exercises.find((e) => byEx.get(e.id)?.some((x) => x.id === sol.id))?.n ?? "?"}${sol.ex ? " (ručně)" : ""}`}</span></p>
              <div className="row">
                {ex && <button className="btn small ok" onClick={() => setPage((p) => ({ ...p, solutions: p.solutions.map((s) => (s.id === sol.id ? { ...s, ex: ex.id, ignored: false } : s)) }))}>Přiřadit k úloze {ex.n}</button>}
                <button className="btn small" onClick={() => setPage((p) => ({ ...p, solutions: p.solutions.map((s) => (s.id === sol.id ? { ...s, ignored: !s.ignored } : s)) }))}>{sol.ignored ? "Znovu zobrazit" : "Skrýt (nepatří k řešení)"}</button>
                {sol.ex && <button className="btn small" onClick={() => setPage((p) => ({ ...p, solutions: p.solutions.map((s) => (s.id === sol.id ? { ...s, ex: undefined } : s)) }))}>Zrušit ruční přiřazení</button>}
              </div>
              {!ex && <p style={{ fontSize: 11, color: "var(--muted)", margin: "8px 0 0" }}>Pro ruční přiřazení nejdřív vyberte úlohu (klikněte na ni), pak řešení.</p>}
            </div>
          )}

          <div className="panel">
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
              <div className="cap" style={{ margin: 0 }}>Úlohy na straně ({page.exercises.length})</div>
              <button className="btn small" onClick={addExercise}>+ Přidat úlohu</button>
            </div>
            <ul className="exlist">
              {page.exercises.map((e) => (
                <li key={e.id}>
                  <button aria-pressed={e.id === selEx} onClick={() => { setSelEx(e.id); setSelSol(null); }}>
                    <span className="num">{e.n}</span>
                    <span style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.text || "—"}</span>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>{byEx.get(e.id)?.length ?? 0} řeš.</span>
                  </button>
                </li>
              ))}
            </ul>
            {!page.exercises.length && <p style={{ fontSize: 12, color: "var(--muted)" }}>Na straně se nenašla žádná úloha.</p>}
            {ex && (
              <div style={{ marginTop: 10 }}>
                <div className="row">
                  <label className="field" style={{ margin: 0, width: 90 }}>Číslo<input value={ex.n} onChange={(e) => { const v = e.target.value.slice(0, 4); setPage((p) => ({ ...p, exercises: p.exercises.map((q) => (q.id === ex.id ? { ...q, n: v } : q)) })); }} /></label>
                  <button className="btn small" onClick={() => { setPage((p) => ({ ...p, exercises: p.exercises.filter((q) => q.id !== ex.id), solutions: p.solutions.map((s) => (s.ex === ex.id ? { ...s, ex: undefined } : s)) })); setSelEx(null); }}>Smazat úlohu</button>
                </div>
                <div className="row" style={{ marginTop: 8, fontSize: 11, color: "var(--muted)" }}>
                  Posunout okraj:
                  <button className="btn small" onClick={() => nudge(ex.id, "t", -10)} aria-label="Horní okraj nahoru">↑ horní</button>
                  <button className="btn small" onClick={() => nudge(ex.id, "t", 10)} aria-label="Horní okraj dolů">↓ horní</button>
                  <button className="btn small" onClick={() => nudge(ex.id, "b", -10)} aria-label="Dolní okraj nahoru">↑ dolní</button>
                  <button className="btn small" onClick={() => nudge(ex.id, "b", 10)} aria-label="Dolní okraj dolů">↓ dolní</button>
                </div>
                <div className="cap" style={{ marginTop: 12 }}>Náhled pro učitele (klikněte na žluté pole)</div>
                <ExerciseZoom key={`${ex.id}-${ex.box.join()}`} page={page} exercise={ex} solutions={byEx.get(ex.id) ?? []} teacher hints />
              </div>
            )}
          </div>

          <label className="panel row" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={!!page.reviewed} onChange={(e) => { const v = e.target.checked; setPage((p) => ({ ...p, reviewed: v })); }} />
            Strana je zkontrolovaná
          </label>
        </div>
      </div>
    </>
  );
}
