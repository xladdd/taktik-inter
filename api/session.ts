import { checkPassword, editorState, isEditor, loginCookie, logoutCookie } from "./_lib/auth.js";
import { fail, json } from "./_lib/http.js";
import { storageReady, usesBlob } from "./_lib/store.js";

export function GET(request: Request) {
  return json({ editor: isEditor(request), ...editorState(), storage: usesBlob() ? "blob" : storageReady() ? "local" : "missing" });
}

export async function POST(request: Request) {
  const { password } = (await request.json().catch(() => ({}))) as { password?: string };
  if (!editorState().passwordSet) return fail("Heslo editoru není nastavené (proměnná EDITOR_PASSWORD).", 400);
  if (!password || !checkPassword(password)) return fail("Nesprávné heslo.", 401);
  return json({ editor: true }, 200, { "set-cookie": loginCookie(request) });
}

export function DELETE() {
  return json({ editor: false }, 200, { "set-cookie": logoutCookie() });
}
