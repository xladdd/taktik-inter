import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Session } from "../lib/api";
import { issuesOf } from "../lib/book";
import { bonusSlots, slotDone } from "../lib/bonus";
import { linkClick, navigate } from "../lib/router";
import type { Book, BookSummary } from "../lib/types";
import { NewBook, Sources } from "./Import";
import { Overview } from "./Overview";
import { Review } from "./Review";
import { Bonuses } from "./Bonuses";
import { Publish } from "./Publish";

export type SaveState = "saved" | "dirty" | "saving" | "error";

export interface DraftApi {
  book: Book;
  versions: { file: string; at: number }[];
  session: Session;
  update: (fn: (b: Book) => Book) => void;
  flush: () => Promise<void>;
  reload: () => Promise<void>;
}

const STEPS = [
  { key: "podklady", label: "Podklady" },
  { key: "prehled", label: "Přehled knihy" },
  { key: "kontrola", label: "Kontrola stran" },
  { key: "bonusy", label: "Bonusy" },
  { key: "publikovat", label: "Publikovat" },
] as const;

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => (localStorage.getItem("ti-theme") === "dark" ? "dark" : "light"));
  useEffect(() => { localStorage.setItem("ti-theme", theme); }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))] as const;
}

const Sun = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></svg>);
const Moon = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>);

export default function Editor({ parts, query }: { parts: string[]; query: URLSearchParams }) {
  const [theme, toggleTheme] = useTheme();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(() => api.session().then(setSession).catch((e) => setError(e.message)), []);
  useEffect(() => { refresh(); }, [refresh]);

  const bookId = parts[0] && parts[0] !== "nova" ? parts[0] : null;
  const draft = useDraft(session?.editor ? bookId : null, session);
  const step = (parts[1] as (typeof STEPS)[number]["key"]) || "prehled";
  const book = draft.book;

  const themeLabel = theme === "dark" ? "Světlý motiv" : "Tmavý motiv";
  const statusText = !book ? "" : draft.state === "saving" ? "ukládám…" : draft.state === "dirty" ? "neuloženo" : draft.state === "error" ? "uložení selhalo" : "uloženo";

  let body: React.ReactNode;
  if (error) body = <Centered><div className="msg err">{error}</div></Centered>;
  else if (!session) body = <Centered><p>Načítám…</p></Centered>;
  else if (!session.editor) body = <Login session={session} onDone={refresh} />;
  else if (session.storage === "missing") body = <Centered><div className="msg err">Úložiště není nastavené. Připojte k projektu Vercel Blob (proměnná BLOB_READ_WRITE_TOKEN).</div></Centered>;
  else if (parts[0] === "nova") body = <Main><NewBook session={session} /></Main>;
  else if (!bookId) body = <Main><Library session={session} onLogout={refresh} /></Main>;
  else if (draft.error) body = <Centered><div className="msg err">{draft.error}</div><a className="btn" href="/editor" onClick={linkClick}>Zpět na knihy</a></Centered>;
  else if (!book || !draft.api) body = <Centered><p>Načítám knihu…</p></Centered>;
  else {
    const issues = book.pages.filter((p) => issuesOf(p) > 0).length;
    const slotList = bonusSlots(book);
    const slots = slotList.length;
    const covered = slotList.filter((s) => slotDone(book, s)).length;
    const badges: Record<string, React.ReactNode> = {
      kontrola: issues ? <span className="badge warn">{issues}</span> : <span className="badge">✓</span>,
      bonusy: <span className="badge">{covered}/{slots}</span>,
    };
    const view = {
      podklady: <Sources d={draft.api} />, prehled: <Overview d={draft.api} />, kontrola: <Review d={draft.api} query={query} />,
      bonusy: <Bonuses d={draft.api} query={query} />, publikovat: <Publish d={draft.api} />,
    }[step] ?? <Overview d={draft.api} />;
    body = (
      <div className="ed-body">
        <nav className="ed-nav" aria-label="Kroky">
          {STEPS.map((s, i) => (
            <a key={s.key} href={`/editor/${book.id}/${s.key}`} onClick={linkClick} aria-current={s.key === step ? "page" : undefined}>
              <span className="n">{String(i + 1).padStart(2, "0")}</span><span>{s.label}</span>{badges[s.key] ?? <span />}
            </a>
          ))}
          <div className="note">Změny se ukládají průběžně. Čtenáři vidí jen publikovanou verzi.</div>
        </nav>
        <main className="ed-main">{view}</main>
      </div>
    );
  }

  return (
    <div className="ed" data-theme={theme}>
      <header className="ed-top">
        <a className="ed-brand" href="/editor" onClick={linkClick}><b>Taktik Interaktivita</b><span>editor</span></a>
        <div className="ed-book">
          {book ? <span className="t" title={book.title}>{book.title}</span> : <span className="t" />}
        </div>
        <div className="ed-tools">
          {book && <span className={`ed-status mono ${draft.state === "error" ? "err" : ""}`} role="status">{statusText}</span>}
          {book && <a className="btn small" href={`/kniha/${book.id}`} target="_blank" rel="noreferrer">Čítanka ↗</a>}
          <button className="iconbtn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>{theme === "dark" ? <Sun /> : <Moon />}</button>
        </div>
      </header>
      {body}
    </div>
  );
}

const Centered = ({ children }: { children: React.ReactNode }) => <div style={{ maxWidth: 520, margin: "48px auto", padding: "0 16px" }}>{children}</div>;
const Main = ({ children }: { children: React.ReactNode }) => <main className="ed-main" style={{ maxWidth: 1200 }}>{children}</main>;

function Login({ session, onDone }: { session: Session; onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (session.lockedWithoutPassword) return <Centered><div className="panel"><h1 className="bitter" style={{ marginTop: 0 }}>Editor je zamčený</h1><p>Správce musí ve Vercelu nastavit heslo editoru (proměnná <code>EDITOR_PASSWORD</code>).</p></div></Centered>;
  return (
    <Centered>
      <form className="panel" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { await api.login(pw); onDone(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }}>
        <div className="cap">Editor pro e-learningové inženýry</div>
        <h1 className="bitter" style={{ margin: "0 0 12px", fontSize: 24 }}>Přihlášení</h1>
        <label className="field">Heslo editoru<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></label>
        {err && <div className="msg err" role="alert">{err}</div>}
        <button className="btn pri" disabled={busy || !pw}>Přihlásit</button>
      </form>
    </Centered>
  );
}

function Library({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.books().then((r) => setBooks(r.books)).catch((e) => setErr(e.message)); }, []);
  return (
    <>
      <div className="ed-head">
        <div style={{ flex: 1 }}><div className="cap">Knihy</div><h1>Interaktivní učebnice</h1></div>
        <a className="btn pri" href="/editor/nova" onClick={linkClick}>Nová kniha z InDesignu</a>
        {session.passwordSet && <button className="btn" onClick={() => api.logout().then(onLogout)}>Odhlásit</button>}
      </div>
      {!session.passwordSet && <div className="msg warn">Editor nemá nastavené heslo (EDITOR_PASSWORD). Mimo produkci je proto otevřený komukoli s odkazem.</div>}
      {session.storage === "local" && <div className="msg warn">Místní vývoj: soubory se ukládají do složky .data/, ne do Vercel Blob.</div>}
      {err && <div className="msg err">{err}</div>}
      {books && !books.length && <div className="panel"><p style={{ margin: 0 }}>Zatím tu nejsou žádné knihy. Začněte nahráním balíčku z InDesignu (IDML + PDF).</p></div>}
      <div className="books">
        {books?.map((b) => (
          <a key={b.id} className="bookcard panel" href={`/editor/${b.id}/prehled`} onClick={linkClick}>
            {b.cover ? <img src={b.cover} alt="" /> : <div className="ph" />}
            <b className="bitter">{b.title}</b>
            <span className="row">
              <span style={{ fontSize: 11, color: "var(--muted)" }}>{b.pages} stran</span>
              {b.published ? <span className="label">publikováno v{b.published.version}</span> : <span className="label mute">koncept</span>}
            </span>
          </a>
        ))}
      </div>
    </>
  );
}

function useDraft(id: string | null, session: Session | null) {
  const [book, setBook] = useState<Book | null>(null);
  const [versions, setVersions] = useState<{ file: string; at: number }[]>([]);
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const ref = useRef<Book | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const saving = useRef<Promise<void> | null>(null);
  const dirty = useRef(false);

  const load = useCallback(async () => {
    if (!id) { ref.current = null; setBook(null); return; }
    setError("");
    try {
      const r = await api.draft(id);
      ref.current = r.book; setBook(r.book); setVersions(r.versions); setState("saved");
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (saving.current) { await saving.current; }
    if (!dirty.current || !ref.current) return;
    dirty.current = false;
    setState("saving");
    const p = api.save(ref.current).then(() => setState(dirty.current ? "dirty" : "saved")).catch(() => { dirty.current = true; setState("error"); });
    saving.current = p;
    await p;
    saving.current = null;
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const update = useCallback((fn: (b: Book) => Book) => {
    if (!ref.current) return;
    ref.current = fn(ref.current);
    setBook(ref.current);
    dirty.current = true;
    setState("dirty");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, 900);
  }, [save]);

  const flush = useCallback(async () => { await save(); if (dirty.current) throw new Error("Změny se nepodařilo uložit."); }, [save]);

  const apiObj: DraftApi | null = book && session ? { book, versions, session, update, flush, reload: load } : null;
  return { book, state, error, api: apiObj };
}

export { navigate };
