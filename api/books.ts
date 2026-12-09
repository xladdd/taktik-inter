// GET  /api/books            editor: all books (drafts); everyone else: published books only
// POST /api/books            editor: create a book from an imported draft
import type { Book } from "../src/lib/types.js";
import { isEditor } from "./_lib/auth.js";
import { bookIds, loadDraft, loadPublished, saveDraft, summarize } from "./_lib/books.js";
import { fail, forbidden, ID, json } from "./_lib/http.js";
import { storageReady } from "./_lib/store.js";

export async function GET(request: Request) {
  if (!storageReady()) return fail("Úložiště není nastavené (Vercel Blob).", 503);
  const editor = isEditor(request) && new URL(request.url).searchParams.get("scope") !== "public";
  const ids = await bookIds();
  const out = [];
  for (const id of ids) {
    const pub = await loadPublished(id);
    if (editor) {
      const draft = await loadDraft(id);
      if (draft) out.push(summarize(draft, pub));
    } else if (pub) out.push(summarize(pub, pub));
  }
  out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return json({ books: out });
}

export async function POST(request: Request) {
  if (!isEditor(request)) return forbidden();
  if (!storageReady()) return fail("Úložiště není nastavené (Vercel Blob).", 503);
  const book = (await request.json().catch(() => null)) as Book | null;
  if (!book || !ID.test(book.id) || !Array.isArray(book.pages)) return fail("Neplatná data knihy.");
  if (await loadDraft(book.id)) return fail("Kniha s tímto označením už existuje.", 409);
  book.updatedAt = new Date().toISOString();
  await saveDraft(book);
  return json({ ok: true, id: book.id });
}
