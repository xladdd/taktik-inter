import { lazy, Suspense } from "react";
import { usePath } from "./lib/router";
import { Shelf } from "./reader/Shelf";
import { Reader } from "./reader/Reader";

const Editor = lazy(() => import("./editor/Editor"));

export function App() {
  const path = usePath();
  const url = new URL(path, location.origin);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "editor") {
    return <Suspense fallback={<p style={{ padding: 24 }}>Načítám editor…</p>}><Editor parts={parts.slice(1)} query={url.searchParams} /></Suspense>;
  }
  if (parts[0] === "kniha" && parts[1]) return <Reader id={parts[1]} query={url.searchParams} />;
  return <Shelf />;
}
