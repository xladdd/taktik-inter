// GET    /api/book?id=..            editor: draft; ?published=1 (anyone): latest published version
// PUT    /api/book?id=..            editor: save draft
// DELETE /api/book?id=..            editor: delete the book and all its files
import type { Book } from "../src/lib/types.js";
import { isEditor } from "./_lib/auth.js";
import { deleteBook, loadDraft, loadPublished, publishedVersions, saveDraft } from "./_lib/books.js";
import { fail, forbidden, ID, json } from "./_lib/http.js";

const idOf = (request: Request) => {
  const id = new URL(request.url).searchParams.get("id") || "";
  return ID.test(id) ? id : null;
};

export async function GET(request: Request) {
  const id = idOf(request);
  if (!id) return fail("Chybí označení knihy.");
  if (new URL(request.url).searchParams.get("published") === "1") {
    const pub = await loadPublished(id);
    return pub ? json(pub) : fail("Kniha zatím není publikovaná.", 404);
  }
  if (!isEditor(request)) return forbidden();
  const draft = await loadDraft(id);
  if (!draft) return fail("Kniha nenalezena.", 404);
  const versions = (await publishedVersions(id)).map((e) => ({ file: e.pathname.split("/").pop(), at: e.uploadedAt }));
  return json({ book: draft, versions });
}

export async function PUT(request: Request) {
  if (!isEditor(request)) return forbidden();
  const id = idOf(request);
  const book = (await request.json().catch(() => null)) as Book | null;
  if (!id || !book || book.id !== id || !Array.isArray(book.pages)) return fail("Neplatná data knihy.");
  book.updatedAt = new Date().toISOString();
  await saveDraft(book);
  return json({ ok: true, updatedAt: book.updatedAt });
}

export async function DELETE(request: Request) {
  if (!isEditor(request)) return forbidden();
  const id = idOf(request);
  if (!id) return fail("Chybí označení knihy.");
  await deleteBook(id);
  return json({ ok: true });
}
