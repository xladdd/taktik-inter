// POST /api/publish?id=..  editor: publish the current draft as a new version
import { isEditor } from "./_lib/auth.js";
import { loadDraft, publish } from "./_lib/books.js";
import { fail, forbidden, ID, json } from "./_lib/http.js";

export async function POST(request: Request) {
  if (!isEditor(request)) return forbidden();
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!ID.test(id)) return fail("Chybí označení knihy.");
  const draft = await loadDraft(id);
  if (!draft) return fail("Kniha nenalezena.", 404);
  if (draft.pages.some((p) => !p.img)) return fail("Některé strany nemají obrázek. Nahrajte PDF.");
  const pub = await publish(draft);
  return json({ ok: true, version: pub.version, publishedAt: pub.publishedAt });
}
