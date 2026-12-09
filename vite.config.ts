import { defineConfig } from "vitest/config";
import type { Plugin, ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync } from "node:fs";
import { join, normalize } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

// Development only: runs the Vercel functions in api/*.ts and serves the local file store (.data/).
function devApi(): Plugin {
  const attach = (server: Pick<ViteDevServer, "middlewares"> & { ssrLoadModule?: ViteDevServer["ssrLoadModule"] }, load: (p: string) => Promise<Record<string, unknown>>) => {
    server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.pathname.startsWith("/_local/")) {
        const root = join(process.cwd(), ".data");
        const file = normalize(join(root, decodeURIComponent(url.pathname.slice(8))));
        if (!file.startsWith(root + "/") || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
        const type = file.endsWith(".jpg") ? "image/jpeg" : file.endsWith(".json") ? "application/json" : file.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream";
        res.setHeader("content-type", type);
        res.setHeader("access-control-allow-origin", "*");
        createReadStream(file).pipe(res);
        return;
      }
      const m = /^\/api\/([a-z-]+)$/.exec(url.pathname);
      if (!m) return next();
      try {
        const mod = await load(`/api/${m[1]}.ts`);
        const handler = mod[req.method || "GET"] as ((r: Request) => Promise<Response> | Response) | undefined;
        if (!handler) { res.statusCode = 405; res.end(); return; }
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
        const request = new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method, headers, body: ["GET", "HEAD"].includes(req.method || "") ? undefined : Buffer.concat(chunks),
        });
        const response = await handler(request);
        res.statusCode = response.status;
        response.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (e) {
        console.error(e);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
  };
  return {
    name: "dev-api",
    configureServer(server) { attach(server, (p) => server.ssrLoadModule(p)); },
  };
}

export default defineConfig({
  plugins: [react(), devApi()],
  build: { chunkSizeWarningLimit: 1500 },
  test: { environment: "node" },
});
