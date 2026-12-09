import { useEffect, useState } from "react";
import type { Bonus } from "../lib/types";

export function BonusFrame({ bonus, title }: { bonus: Bonus; title?: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    fetch(bonus.url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => { if (live) setHtml(t); }).catch(() => { if (live) setErr("Bonus se nepodařilo načíst."); });
    return () => { live = false; };
  }, [bonus.url]);
  if (err) return <div className="msg err">{err}</div>;
  if (html === null) return <p>Načítám bonus…</p>;
  // sandbox without allow-same-origin: the uploaded HTML cannot reach cookies, storage or the app.
  return <iframe className="bonusframe" title={title ?? bonus.title} sandbox="allow-scripts" srcDoc={html} referrerPolicy="no-referrer" />;
}
