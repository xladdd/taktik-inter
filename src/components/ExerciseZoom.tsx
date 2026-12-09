import { useState } from "react";
import type { Exercise, Page, Solution } from "../lib/types";

interface Props {
  page: Page;
  exercise: Exercise;
  solutions: Solution[];
  teacher: boolean;
  /** Controlled "reveal all" from outside (optional). */
  revealAll?: boolean;
}

/** The exercise cut out of the page image, with click-to-reveal answers on top. */
export function ExerciseZoom({ page, exercise, solutions, teacher, revealAll }: Props) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [x0, y0, x1, y1] = exercise.box;
  const bw = x1 - x0, bh = y1 - y0;
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  return (
    <div className="zoom-crop" style={{ aspectRatio: `${bw} / ${bh}` }}>
      {page.img ? (
        <img src={page.img} alt={`Úloha ${exercise.n}, strana ${page.name}`} draggable={false}
          style={{ width: pct(page.w, bw), left: pct(-x0, bw), top: pct(-y0, bh) }} />
      ) : <div className="zoom-noimg">Strana zatím nemá obrázek.</div>}
      {teacher && solutions.map((s) => {
        const open = revealAll || !!shown[s.id];
        const h = s.b[3] - s.b[1];
        const thin = s.kind === "shape" && h < 4;
        const style: React.CSSProperties = {
          left: pct(s.b[0] - x0, bw), top: pct(s.b[1] - y0, bh),
          width: pct(Math.max(s.b[2] - s.b[0], 6), bw), height: pct(Math.max(h, 2), bh),
          fontSize: `${((Math.min(Math.max(h, 6), 14) * 0.82) / bw * 100).toFixed(3)}cqw`,
        };
        const cls = `sol ${open ? "open" : ""} ${s.kind === "shape" ? (thin ? "line" : "shape") : "text"}`;
        return (
          <button key={s.id} type="button" className={cls} style={style}
            aria-label={open ? `Skrýt řešení${s.text ? `: ${s.text}` : ""}` : "Odkrýt řešení"}
            onClick={() => setShown((v) => ({ ...v, [s.id]: !open }))}>
            {open && s.kind === "text" ? s.text : ""}
          </button>
        );
      })}
    </div>
  );
}
