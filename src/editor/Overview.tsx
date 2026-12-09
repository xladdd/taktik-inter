import { issuesOf } from "../lib/book";
import { bonusSlots, slotDone } from "../lib/bonus";
import { linkClick } from "../lib/router";
import type { DraftApi } from "./Editor";

export function Overview({ d }: { d: DraftApi }) {
  const { book } = d;
  const slots = new Set(bonusSlots(book));
  const bonusPages = new Set(book.bonuses.map((b) => b.page));
  const total = { ex: 0, issues: 0, reviewed: 0 };
  for (const p of book.pages) { total.ex += p.exercises.length; total.issues += issuesOf(p) ? 1 : 0; total.reviewed += p.reviewed ? 1 : 0; }

  return (
    <>
      <div className="ed-head"><div style={{ flex: 1 }}><div className="cap">Krok 2 · struktura z IDML</div><h1>Přehled knihy</h1></div>
        <a className="btn pri" href={`/editor/${book.id}/kontrola`} onClick={linkClick}>Kontrolovat strany</a></div>
      <div className="cols">
        <div className="panel grow">
          <label className="field">Název knihy
            <input value={book.title} onChange={(e) => { const v = e.target.value; d.update((b) => ({ ...b, title: v })); }} />
          </label>
          {book.chapters.map((c, ci) => {
            const pages = book.pages.filter((p) => p.chapter === ci);
            const issues = pages.reduce((s, p) => s + issuesOf(p), 0);
            return (
              <section key={ci} className="chapter">
                <div className="chapter-h">
                  <span className="dot" style={{ background: c.color }} />
                  <input aria-label={`Název kapitoly ${ci + 1}`} value={c.name} onChange={(e) => {
                    const v = e.target.value;
                    d.update((b) => ({ ...b, chapters: b.chapters.map((x, i) => (i === ci ? { ...x, name: v, found: true } : x)) }));
                  }} />
                  {!c.found && <span className="label mute">název chybí v IDML</span>}
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>str. {pages[0]?.name}–{pages[pages.length - 1]?.name}</span>
                  {issues ? <span className="label warn">{issues} ke kontrole</span> : <span className="label">v pořádku</span>}
                </div>
                <div className="thumbs">
                  {pages.map((p) => {
                    const n = issuesOf(p);
                    return (
                      <a key={p.index} className={`thumb ${n ? "issue" : ""}`} href={`/editor/${book.id}/kontrola?str=${p.index + 1}`} onClick={linkClick}
                        title={`${p.title || "Strana " + p.name}${n ? ` · ${n} řešení ke kontrole` : ""}`}>
                        {p.thumb ? <img src={p.thumb} alt={`Strana ${p.name}`} loading="lazy" /> : <div style={{ aspectRatio: "595 / 842" }} />}
                        <span className="pn mono">{p.name}</span>
                        {n > 0 && <span className="flag label warn">{n}</span>}
                        {!n && p.reviewed && <span className="flag label">✓</span>}
                        {(bonusPages.has(p.index) || slots.has(p.index)) && <span className="bon">{bonusPages.has(p.index) ? "BONUS" : "bonus?"}</span>}
                      </a>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
        <div className="panel side">
          <div className="cap">Souhrn</div>
          <dl className="kv">
            <dt>Stran</dt><dd>{book.pages.length}</dd>
            <dt>Kapitol</dt><dd>{book.chapters.length}</dd>
            <dt>Úloh s výřezem</dt><dd>{total.ex}</dd>
            <dt>Stran ke kontrole</dt><dd style={{ color: total.issues ? "var(--warn)" : undefined }}>{total.issues}</dd>
            <dt>Stran označených jako zkontrolované</dt><dd>{total.reviewed}</dd>
            <dt>Bonusy (pokrytá místa)</dt><dd>{[...slots].filter((s) => slotDone(book, s)).length} / {slots.size}</dd>
          </dl>
          <p style={{ fontSize: 11, color: "var(--muted)" }}>Oranžový rámeček = některá řešení nepatří k žádné úloze. „bonus?“ = navržené místo pro bonus (každá třetí strana).</p>
        </div>
      </div>
    </>
  );
}
