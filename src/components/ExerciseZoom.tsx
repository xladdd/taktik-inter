import { useState } from "react";
import type { Box, Exercise, Page, Solution } from "../lib/types";

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;

interface LayerProps {
  solutions: Solution[];
  /** Area the layer covers, in page points: [x0, y0, x1, y1]. */
  frame: Box;
  revealAll?: boolean;
  /** Show yellow boxes over hidden answers (editor preview). Readers just click the blank spot. */
  hints?: boolean;
  /** The page with the solutions layer visible: answers are shown as cut-outs of it. */
  solPage?: { img: string; w: number; h: number };
}

/** Click-to-reveal answers. Hidden answers are invisible click targets on the blank spot. */
const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);

// Margin around a solution's box in the cut-out, so strokes and outlines are not clipped.
const PAD = 2;

export function SolutionLayer({ solutions, frame, revealAll, hints, solPage }: LayerProps) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [x0, y0, x1, y1] = frame;
  const bw = x1 - x0, bh = y1 - y0;
  return (
    <>
      {/* Load the solved page early so the first click shows the answer at once. */}
      {solPage && <img src={solPage.img} alt="" style={{ display: "none" }} />}
      {/* Larger areas first, so smaller answers lying on top of them stay clickable. */}
      {[...solutions].sort((a, b) => area(b.b) - area(a.b)).map((s) => {
        const open = revealAll || !!shown[s.id];
        const h = s.b[3] - s.b[1];
        const thin = s.kind === "shape" && h < 4;
        // With the solved page, the target is the solution's area plus a small margin.
        const b: Box = solPage
          ? [s.b[0] - PAD, s.b[1] - PAD - (thin ? 2 : 0), Math.max(s.b[2], s.b[0] + 6) + PAD, s.b[3] + PAD + (thin ? 2 : 0)]
          : [s.b[0], s.b[1], Math.max(s.b[2], s.b[0] + 6), s.b[1] + Math.max(h, thin ? 6 : 2)];
        const sw = b[2] - b[0], sh = b[3] - b[1];
        const style: React.CSSProperties = {
          left: pct(b[0] - x0, bw), top: pct(b[1] - y0, bh), width: pct(sw, bw), height: pct(sh, bh),
          fontSize: `${((Math.min(Math.max(h, 6), 14) * 0.82) / bw * 100).toFixed(3)}cqw`,
        };
        const kind = solPage ? "cut" : s.kind === "shape" ? (thin ? "line" : "shape") : "text";
        const cls = `sol ${open ? "open" : ""} ${hints ? "hint" : ""} ${kind}`;
        return (
          <button key={s.id} type="button" className={cls} style={style}
            aria-label={open ? `Skrýt řešení${s.text ? `: ${s.text}` : ""}` : "Odkrýt řešení"}
            onClick={(e) => { e.stopPropagation(); setShown((v) => ({ ...v, [s.id]: !open })); }}>
            {open && solPage ? (
              <img className="solcut" src={solPage.img} alt={s.text} draggable={false}
                style={{ width: pct(solPage.w, sw), left: pct(-b[0], sw), top: pct(-b[1], sh) }} />
            ) : open && s.kind === "text" ? s.text : ""}
          </button>
        );
      })}
    </>
  );
}

interface Props {
  page: Page;
  exercise: Exercise;
  solutions: Solution[];
  teacher: boolean;
  revealAll?: boolean;
  hints?: boolean;
}

/** The exercise cut out of the page image, with click-to-reveal answers on top. */
export function ExerciseZoom({ page, exercise, solutions, teacher, revealAll, hints }: Props) {
  const [x0, y0, x1, y1] = exercise.box;
  const bw = x1 - x0, bh = y1 - y0;
  return (
    <div className="zoom-crop" style={{ aspectRatio: `${bw} / ${bh}` }}>
      {page.img ? (
        <img src={page.img} alt={`Úloha ${exercise.n}, strana ${page.name}`} draggable={false}
          style={{ width: pct(page.w, bw), left: pct(-x0, bw), top: pct(-y0, bh) }} />
      ) : <div className="zoom-noimg">Strana zatím nemá obrázek.</div>}
      {teacher && <SolutionLayer solutions={solutions} frame={exercise.box} revealAll={revealAll} hints={hints}
        solPage={page.imgSol ? { img: page.imgSol, w: page.w, h: page.h } : undefined} />}
    </div>
  );
}
