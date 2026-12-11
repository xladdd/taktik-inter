import type { Book, BookSummary, PublishedBook } from "./types";
import { withTimeout } from "./timeout";

export interface Session { editor: boolean; passwordSet: boolean; lockedWithoutPassword: boolean; storage: "blob" | "local" | "missing" }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error || `Chyba serveru (${r.status}).`);
  return data as T;
}

export const api = {
  session: () => call<Session>("/api/session"),
  login: (password: string) => call<{ editor: boolean }>("/api/session", { method: "POST", body: JSON.stringify({ password }) }),
  logout: () => call<{ editor: boolean }>("/api/session", { method: "DELETE" }),
  books: (scope?: "public") => call<{ books: BookSummary[] }>(`/api/books${scope ? "?scope=public" : ""}`),
  create: (book: Book) => call<{ id: string }>("/api/books", { method: "POST", body: JSON.stringify(book) }),
  draft: (id: string) => call<{ book: Book; versions: { file: string; at: number }[] }>(`/api/book?id=${encodeURIComponent(id)}`),
  save: (book: Book) => call<{ updatedAt: string }>(`/api/book?id=${encodeURIComponent(book.id)}`, { method: "PUT", body: JSON.stringify(book) }),
  remove: (id: string) => call<{ ok: true }>(`/api/book?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  published: (id: string) => call<PublishedBook>(`/api/book?id=${encodeURIComponent(id)}&published=1`),
  publish: (id: string) => call<{ version: number; publishedAt: string }>(`/api/publish?id=${encodeURIComponent(id)}`, { method: "POST" }),
};

/** Longest wait for one file upload before giving up with an error. */
export const UPLOAD_TIMEOUT_MS = 90_000;
const UPLOAD_TIMEOUT_MESSAGE = "Nahrání souboru trvá příliš dlouho (přes 90 s). Zkontrolujte připojení k internetu a zkuste to znovu.";

/** Uploads a file straight from the browser to storage and returns its public URL. */
export async function uploadFile(storage: Session["storage"], pathname: string, body: Blob, contentType: string): Promise<string> {
  return withTimeout((signal) => uploadOnce(storage, pathname, body, contentType, signal), UPLOAD_TIMEOUT_MS, UPLOAD_TIMEOUT_MESSAGE);
}

async function uploadOnce(storage: Session["storage"], pathname: string, body: Blob, contentType: string, signal: AbortSignal): Promise<string> {
  if (storage === "blob") {
    const { upload } = await import("@vercel/blob/client");
    const r = await upload(pathname, body, { access: "public", handleUploadUrl: "/api/upload", contentType, abortSignal: signal });
    return r.url;
  }
  const r = await fetch(`/api/upload?path=${encodeURIComponent(pathname)}`, { method: "PUT", body, headers: { "content-type": contentType }, signal });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error || "Nahrání se nezdařilo.");
  return (data as { url: string }).url;
}
