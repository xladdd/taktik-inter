import { useEffect, useMemo, useState } from "react";
import { assign } from "../import/idml";
import { ExerciseZoom, SolutionLayer } from "../components/ExerciseZoom";
import { BonusFrame } from "../components/BonusFrame";
import { api } from "../lib/api";
import { spreadsOf } from "../lib/book";
import { navigate } from "../lib/router";
import type { Bonus, PublishedBook } from "../lib/types";

const ZOOMS = [1, 1.25, 1.5, 2];
const Icon = ({ d, size = 20, w = 2 }: { d: string; size?: number; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PUZZLE = "M4 8h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4H4v-4a2 2 0 1 0 0-4z";

function useViewport() {
  const [s, set] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => set({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return s;
}

export function Reader({ id, query }: { id: string; query: URLSearchParams }) {
  const [book, setBook] = useState<PublishedBook | null>(null);
  const [err, setErr] = useState("");
  const [teacher, setTeacher] = useState(() => localStorage.getItem("ti-role") !== "zak");
  const [single, setSingle] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [pop, setPop] = useState<"toc" | "bonus" | null>(null);
  const [open, setOpen] = useState<{ page: number; ex: string } | null>(null);
  const [revealAll, setRevealAll] = useState(false);
  const [revealPage, setRevealPage] = useState(false);
  const [bonus, setBonus] = useState<Bonus | null>(null);
  const vp = useViewport();
  const narrow = vp.w < 760;

  useEffect(() => { api.published(id).then(setBook).catch((e) => setErr(e.message)); }, [id]);
  useEffect(() => { localStorage.setItem("ti-role", teacher ? "ucitel" : "zak"); }, [teacher]);

  const spreads = useMemo(() => {
    if (!book) return [];
    return single || narrow ? book.pages.map((p) => [p.index]) : spreadsOf(book.pages);
  }, [book, single, narrow]);
  const pos = Math.min(Math.max((Number(query.get("s")) || 1) - 1, 0), Math.max(0, (book?.pages.length ?? 1) - 1));
  const si = Math.max(0, spreads.findIndex((s) => s.includes(pos)));
  const spread = spreads[si] ?? [];
  const goSpread = (i: number) => {
    setRevealPage(false); const s = spreads[Math.min(Math.max(i, 0), spreads.length - 1)]; if (s) navigate(`/kniha/${id}?s=${s[0] + 1}`, true); };
  const goPage = (p: number) => { setRevealPage(false); navigate(`/kniha/${id}?s=${p + 1}`, true); setPop(null); };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(null); setBonus(null); setPop(null); return; }
      if (open || bonus || (e.target as HTMLElement).closest("input, select, textarea")) return;
      if (e.key === "ArrowRight") goSpread(si + 1);
      if (e.key === "ArrowLeft") goSpread(si - 1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });
  useEffect(() => { if (book) document.title = `${book.title} · Taktik`; }, [book]);

  if (err) return <div className="shelf"><div className="shelf-in"><a className="bitter" style={{ color: "var(--orange)", textDecoration: "none", fontSize: 19 }} href="/">Taktik</a><h1>Kniha není k dispozici</h1><p>{err}</p></div></div>;
  if (!book) return <div className="shelf"><div className="shelf-in"><p>Načítám knihu…</p></div></div>;

  const first = book.pages[spread[0]] ?? book.pages[0];
  const chrome = narrow ? 150 : 190;
  const fitH = Math.max(240, vp.h - chrome);
  const fitW = Math.max(200, (vp.w - (narrow ? 16 : 240)) / spread.length);
  const pageW = Math.min(fitW, (fitH * first.w) / first.h) * ZOOMS[zoom];
  const opened = open && book.pages[open.page];
  const openedEx = opened && opened.exercises.find((e) => e.id === open!.ex);
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
  const chapterOf = (i: number) => book.pages[i]?.chapter ?? 0;

  return (
    <div className="rd">
      <header className="rd-top">
        <a className="brand" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>Taktik</a>
        <span className="title" title={book.title}>{book.title}</span>
        <div className="row" style={{ gap: 2 }}>
          <button className="ib" aria-label="Zmenšit" onClick={() => setZoom((z) => Math.max(0, z - 1))} disabled={zoom === 0}><Icon d="M15 15l6 6M7 10h6M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" /></button>
          <span style={{ fontSize: 13, minWidth: 44, textAlign: "center" }} aria-live="polite">{Math.round(ZOOMS[zoom] * 100)} %</span>
          <button className="ib" aria-label="Zvětšit" onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoom === ZOOMS.length - 1}><Icon d="M15 15l6 6M7 10h6M10 7v6M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" /></button>
          {!narrow && <>
            <button className="ib" aria-label="Dvojstrana" aria-pressed={!single} onClick={() => setSingle(false)}><Icon d="M3 5h8v15H3zM13 5h8v15h-8z" /></button>
            <button className="ib" aria-label="Jedna strana" aria-pressed={single} onClick={() => setSingle(true)}><Icon d="M7 4h10v16H7z" /></button>
          </>}
          <button className="ib" aria-label="Celá obrazovka" onClick={toggleFs}><Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></button>
        </div>
        <div className="roles" role="group" aria-label="Režim">
          <button aria-pressed={teacher} onClick={() => setTeacher(true)}>Učitel</button>
          <button aria-pressed={!teacher} onClick={() => setTeacher(false)}>Žák</button>
        </div>
      </header>

      <div className="rd-stage">
        <button className="ib round" aria-label="Předchozí" onClick={() => goSpread(si - 1)} disabled={si === 0}><Icon d="M15 5l-7 7 7 7" size={22} w={2.4} /></button>
        <div className="rd-spread-wrap">
          <div className="rd-spread" style={{ margin: zoom ? "0 auto" : undefined }}>
            {spread.map((pi, k) => {
              const p = book.pages[pi];
              const side = spread.length === 2 && k === 0 ? "l" : "r";
              const marks = book.bonuses.filter((b) => b.page === pi);
              const { byEx } = assign(p);
              return (
                <div key={pi} className="rd-page" style={{ width: pageW }}>
                  {marks.map((b, j) => (
                    <button key={b.id} className={`mark ${side}`} style={{ top: `calc(10% + ${j * 58}px)` }} onClick={() => setBonus(b)} aria-label={`Bonus: ${b.title}`} title={`Bonus: ${b.title}`}>
                      <Icon d={PUZZLE} size={24} />
                    </button>
                  ))}
                  <div className="rd-page-inner" style={{ aspectRatio: `${p.w} / ${p.h}` }}>
                    {p.img && <img src={p.img} alt={`Strana ${p.name}`} draggable={false} />}
                    {teacher && <SolutionLayer key={`${pi}-${revealPage}`} solutions={p.exercises.flatMap((e) => byEx.get(e.id) ?? [])} frame={[0, 0, p.w, p.h]} revealAll={revealPage}
                      solPage={p.imgSol ? { img: p.imgSol, w: p.w, h: p.h } : undefined} />}
                    {p.exercises.map((e) => (
                      <button key={e.id} className={`lupa ${side}`} aria-label={`Zvětšit úlohu ${e.n} na straně ${p.name}`} title={`Zvětšit úlohu ${e.n}`}
                        onClick={() => { setOpen({ page: pi, ex: e.id }); setRevealAll(false); }}
                        style={{ top: `${(e.box[1] / p.h) * 100}%` }}>
                        <Icon d="M15 15l6 6M10 7v6M7 10h6M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" size={15} w={2.6} />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <button className="ib round" aria-label="Další" onClick={() => goSpread(si + 1)} disabled={si >= spreads.length - 1}><Icon d="M9 5l7 7-7 7" size={22} w={2.4} /></button>
      </div>

      <footer className="rd-foot">
        <button className="pill" aria-expanded={pop === "toc"} onClick={() => setPop(pop === "toc" ? null : "toc")}>Obsah</button>
        <div className="slider">
          <span style={{ fontSize: 13, whiteSpace: "nowrap" }}>str. <b>{spread.map((i) => book.pages[i].name).join("–")}</b> / {book.pages[book.pages.length - 1].name}</span>
          <input type="range" min={0} max={Math.max(0, spreads.length - 1)} value={si} onChange={(e) => goSpread(Number(e.target.value))} aria-label="Přejít na stranu" />
        </div>
        <span className="rd-hint">{teacher ? "Učitel: klikněte na místo odpovědi a řešení se odkryje" : "Žák: řešení jsou skrytá"}</span>
        {teacher && <button className="pill" aria-pressed={revealPage} onClick={() => setRevealPage((v) => !v)}>{revealPage ? "Skrýt řešení" : "Odkrýt vše"}</button>}
        <button className="pill" aria-expanded={pop === "bonus"} onClick={() => setPop(pop === "bonus" ? null : "bonus")}>Bonusy <span className="count">{book.bonuses.length}</span></button>
      </footer>

      {pop === "toc" && (
        <div className="pop left" role="dialog" aria-label="Obsah">
          {book.chapters.map((c, ci) => {
            const pages = book.pages.filter((p) => p.chapter === ci);
            if (!pages.length) return null;
            return (
              <button key={ci} aria-current={chapterOf(spread[0]) === ci} onClick={() => goPage(pages[0].index)}>
                <span style={{ fontWeight: 700 }}>{c.name}</span><span>str. {pages[0].name}{pages.length > 1 ? `–${pages[pages.length - 1].name}` : ""}</span>
              </button>
            );
          })}
        </div>
      )}
      {pop === "bonus" && (
        <div className="pop right" role="dialog" aria-label="Bonusy">
          {!book.bonuses.length && <p style={{ margin: 8, fontSize: 13 }}>Tato kniha zatím nemá bonusy.</p>}
          {book.bonuses.map((b) => (
            <button key={b.id} onClick={() => { goPage(b.page); setBonus(b); }}>
              <span style={{ fontWeight: 700 }}>{b.title}</span><span>str. {book.pages[b.page]?.name}</span>
            </button>
          ))}
        </div>
      )}

      {opened && openedEx && (
        <div className="modal-bg" onClick={() => setOpen(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={`Úloha ${openedEx.n}`} onClick={(e) => e.stopPropagation()}>
            <div className="modal-h">
              <span className="n">{openedEx.n}.</span>
              <h2>Úloha {openedEx.n} · str. {opened.name}</h2>
              {teacher && (assign(opened).byEx.get(openedEx.id)?.length ?? 0) > 0 && <button className="rbtn" onClick={() => setRevealAll((v) => !v)}>{revealAll ? "Skrýt řešení" : "Odkrýt vše"}</button>}
              <button className="ib" style={{ background: "#f2f2f2", fontSize: 20 }} aria-label="Zavřít" onClick={() => setOpen(null)} autoFocus>×</button>
            </div>
            <ExerciseZoom key={`${openedEx.id}-${revealAll}`} page={opened} exercise={openedEx} solutions={assign(opened).byEx.get(openedEx.id) ?? []} teacher={teacher} revealAll={revealAll} />
            <p style={{ margin: "10px 0 0", fontSize: 13, color: "#4d4d4d" }}>{teacher ? "Klikněte na místo odpovědi a odkryje se." : "Řešení jsou dostupná v režimu učitele."}</p>
          </div>
        </div>
      )}

      {bonus && (
        <div className="modal-bg" onClick={() => setBonus(null)}>
          <div className="modal bonus" role="dialog" aria-modal="true" aria-label={`Bonus: ${bonus.title}`} onClick={(e) => e.stopPropagation()}>
            <div className="modal-h">
              <h2>Bonus · {bonus.title} <span style={{ fontFamily: "Verdana, sans-serif", fontWeight: 400, fontSize: 13 }}>str. {book.pages[bonus.page]?.name}</span></h2>
              <button className="ib" style={{ background: "#fff", fontSize: 20 }} aria-label="Zavřít" onClick={() => setBonus(null)} autoFocus>×</button>
            </div>
            <BonusFrame bonus={bonus} />
          </div>
        </div>
      )}
    </div>
  );
}
