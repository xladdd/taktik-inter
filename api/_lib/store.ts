// Storage: Vercel Blob when BLOB_READ_WRITE_TOKEN is set, otherwise a local folder (.data/)
// for development. Layout:
//   books/<id>/draft/<timestamp>.json        latest editor state (older ones are pruned)
//   books/<id>/published/<v>-<timestamp>.json one file per published version
//   books/<id>/pages/..., books/<id>/bonus/... page images and bonus HTML (uploaded by the browser)
// Every JSON write uses a new pathname, so CDN caching can never serve a stale copy.

import { del, list, put } from "@vercel/blob";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";

export interface Entry { pathname: string; url: string; uploadedAt: number }

export const usesBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
export const storageReady = () => usesBlob() || !process.env.VERCEL;
export const LOCAL_ROOT = join(process.cwd(), ".data");
export const LOCAL_PREFIX = "/_local/";

function localPath(pathname: string) {
  const p = normalize(join(LOCAL_ROOT, pathname));
  if (!p.startsWith(LOCAL_ROOT + "/")) throw new Error("bad path");
  return p;
}

async function walk(dir: string, base: string, out: Entry[]) {
  let names: string[] = [];
  try { names = await readdir(dir); } catch { return; }
  for (const n of names) {
    const full = join(dir, n), rel = base ? `${base}/${n}` : n;
    const s = await stat(full);
    if (s.isDirectory()) await walk(full, rel, out);
    else out.push({ pathname: rel, url: LOCAL_PREFIX + rel, uploadedAt: s.mtimeMs });
  }
}

export async function listEntries(prefix: string): Promise<Entry[]> {
  if (!usesBlob()) {
    const out: Entry[] = [];
    const dir = prefix.endsWith("/") ? prefix.slice(0, -1) : dirname(prefix);
    await walk(localPath(dir), dir, out);
    return out.filter((e) => e.pathname.startsWith(prefix));
  }
  const out: Entry[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    for (const b of r.blobs) out.push({ pathname: b.pathname, url: b.url, uploadedAt: new Date(b.uploadedAt).getTime() });
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

export async function putJson(pathname: string, data: unknown): Promise<Entry> {
  const body = JSON.stringify(data);
  if (!usesBlob()) {
    const p = localPath(pathname);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
    return { pathname, url: LOCAL_PREFIX + pathname, uploadedAt: Date.now() };
  }
  const r = await put(pathname, body, { access: "public", contentType: "application/json", addRandomSuffix: false, cacheControlMaxAge: 60 * 60 * 24 * 365 });
  return { pathname: r.pathname, url: r.url, uploadedAt: Date.now() };
}

export async function readJson<T>(entry: Entry): Promise<T> {
  if (!usesBlob()) return JSON.parse(await readFile(localPath(entry.pathname), "utf8")) as T;
  const r = await fetch(entry.url, { cache: "no-store" });
  if (!r.ok) throw new Error(`read ${entry.pathname}: ${r.status}`);
  return (await r.json()) as T;
}

export async function removeEntries(entries: Entry[]) {
  if (!entries.length) return;
  if (!usesBlob()) { await Promise.all(entries.map((e) => rm(localPath(e.pathname), { force: true }))); return; }
  for (let i = 0; i < entries.length; i += 500) await del(entries.slice(i, i + 500).map((e) => e.url));
}

export async function writeLocalFile(pathname: string, body: Uint8Array) {
  const p = localPath(pathname);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, body);
  return LOCAL_PREFIX + pathname;
}

export const latest = (entries: Entry[]) => [...entries].sort((a, b) => (a.pathname < b.pathname ? 1 : -1))[0];
