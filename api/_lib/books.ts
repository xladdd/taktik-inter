import type { Book, BookSummary, PublishedBook } from "../../src/lib/types.js";
import { latest, listEntries, putJson, readJson, removeEntries, type Entry } from "./store.js";

const stamp = () => String(Date.now()).padStart(15, "0");

export async function loadDraft(id: string): Promise<Book | null> {
  const e = latest(await listEntries(`books/${id}/draft/`));
  return e ? readJson<Book>(e) : null;
}

export async function saveDraft(book: Book) {
  const prev = await listEntries(`books/${book.id}/draft/`);
  await putJson(`books/${book.id}/draft/${stamp()}.json`, book);
  // keep the two previous saves as a safety net
  const old = [...prev].sort((a, b) => (a.pathname < b.pathname ? 1 : -1)).slice(2);
  await removeEntries(old);
}

export async function publishedVersions(id: string): Promise<Entry[]> {
  return (await listEntries(`books/${id}/published/`)).sort((a, b) => (a.pathname < b.pathname ? 1 : -1));
}

export async function loadPublished(id: string): Promise<PublishedBook | null> {
  const e = (await publishedVersions(id))[0];
  return e ? readJson<PublishedBook>(e) : null;
}

export async function publish(book: Book): Promise<PublishedBook> {
  const versions = await publishedVersions(book.id);
  const version = versions.length ? Number(versions[0].pathname.split("/").pop()!.split("-")[0]) + 1 : 1;
  const snapshot: PublishedBook = { ...book, version, publishedAt: new Date().toISOString() };
  await putJson(`books/${book.id}/published/${String(version).padStart(4, "0")}-${stamp()}.json`, snapshot);
  return snapshot;
}

export async function bookIds(): Promise<string[]> {
  const all = await listEntries("books/");
  return [...new Set(all.filter((e) => /\/(draft|published)\//.test(e.pathname)).map((e) => e.pathname.split("/")[1]))];
}

export function summarize(b: Book, pub?: PublishedBook | null): BookSummary {
  return {
    id: b.id, title: b.title, updatedAt: b.updatedAt, pages: b.pages.length, cover: b.pages[0]?.thumb,
    ...(pub ? { published: { version: pub.version, publishedAt: pub.publishedAt } } : {}),
  };
}

export async function deleteBook(id: string) {
  await removeEntries(await listEntries(`books/${id}/`));
}
