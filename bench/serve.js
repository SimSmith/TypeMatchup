// A small static server for the built pages, shared by the browser checks.
// It can compress like a CDN, for realistic transfer sizes.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const types = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon", ".png": "image/png", ".webmanifest": "application/manifest+json" };

export function serve(dir, { compress = false, headers: extra = {} } = {}) {
  const cache = new Map();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname.slice(1) || "index.html";
    try {
      if (!cache.has(path)) {
        const body = await readFile(join(dir, path));
        const br = compress && !path.endsWith(".png")
          ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }) : null;
        cache.set(path, br ?? body);
      }
      const body = cache.get(path);
      const headers = { "content-type": types[extname(path)] ?? "application/octet-stream", "cache-control": "no-store", ...extra };
      if (compress && !path.endsWith(".png")) headers["content-encoding"] = "br";
      res.writeHead(200, headers).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}
