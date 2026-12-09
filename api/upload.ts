// Browser uploads of page images and bonus HTML (files never pass through a function on Vercel).
// POST: Vercel Blob client-upload token exchange. PUT ?path=: local development only.
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { isEditor } from "./_lib/auth.js";
import { fail, forbidden, json } from "./_lib/http.js";
import { usesBlob, writeLocalFile } from "./_lib/store.js";

const PATH = /^books\/[a-z0-9][a-z0-9-]{2,80}\/(pages|bonus)\/[A-Za-z0-9._-]{1,120}$/;
const TYPES = ["image/jpeg", "text/html"];
const MAX = 8 * 1024 * 1024;

export async function POST(request: Request) {
  if (!usesBlob()) return fail("Vercel Blob není nastavený.", 503);
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body, request,
      onBeforeGenerateToken: async (pathname) => {
        if (!isEditor(request)) throw new Error("Přihlaste se do editoru.");
        if (!PATH.test(pathname)) throw new Error("Neplatná cesta souboru.");
        return { allowedContentTypes: TYPES, maximumSizeInBytes: MAX, addRandomSuffix: true, cacheControlMaxAge: 60 * 60 * 24 * 365 };
      },
      onUploadCompleted: async () => {},
    });
    return json(result);
  } catch (e) {
    return fail((e as Error).message, 400);
  }
}

export async function PUT(request: Request) {
  if (usesBlob() || process.env.VERCEL) return fail("Jen pro místní vývoj.", 400);
  if (!isEditor(request)) return forbidden();
  const path = new URL(request.url).searchParams.get("path") || "";
  if (!PATH.test(path)) return fail("Neplatná cesta souboru.");
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > MAX) return fail("Soubor je příliš velký.", 413);
  const unique = path.replace(/(\.[a-z]+)$/, `-${Date.now().toString(36)}$1`);
  return json({ url: await writeLocalFile(unique, buf) });
}
