import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { linkClick } from "../lib/router";
import type { BookSummary } from "../lib/types";

export function Shelf() {
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { document.title = "Taktik Interaktivita"; api.books("public").then((r) => setBooks(r.books)).catch((e) => setErr(e.message)); }, []);
  return (
    <div className="shelf">
      <header className="rd-top"><a className="brand" href="/" onClick={linkClick}>Taktik</a><span className="title">Interaktivní učebnice</span></header>
      <div className="shelf-in">
        <h1>Učebnice a pracovní sešity</h1>
        {err && <p>{err}</p>}
        {books && !books.length && <p>Zatím tu nejsou žádné publikované knihy.</p>}
        <div className="books">
          {books?.map((b) => (
            <a key={b.id} className="bookcard" href={`/kniha/${b.id}`} onClick={linkClick}>
              {b.cover ? <img src={b.cover} alt="" /> : <div className="ph" />}
              <b className="bitter" style={{ fontSize: 16 }}>{b.title}</b>
              <span style={{ fontSize: 12, color: "#4d4d4d" }}>{b.pages} stran</span>
            </a>
          ))}
        </div>
        <p style={{ marginTop: 40, fontSize: 12 }}><a href="/editor" onClick={linkClick} style={{ color: "#4d4d4d" }}>Editor pro e-learningové inženýry</a></p>
      </div>
    </div>
  );
}
