import * as esbuild from "esbuild";
import fs from "fs";
import http from "http";
import path from "path";
import { webConfig } from "./esbuild.web.mjs";
import { copyWebStaticAssets } from "./build-web.mjs";

const outdir = path.resolve("dist/web");
const host = process.env.HOST || "0.0.0.0";
const port = Number(
  process.env.WEB_PORT ||
    (process.env.PORT && process.env.PORT !== process.env.NGINX_PORT
      ? process.env.PORT
      : process.env.DEFAULT_APP_PORT || 3000)
);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
};

async function main() {
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outdir, "static"), { recursive: true });

  const ctx = await esbuild.context(webConfig);
  const result = await ctx.rebuild();
  if (result.metafile) {
    fs.writeFileSync(
      path.join(outdir, "metafile.json"),
      JSON.stringify(result.metafile)
    );
  }
  copyWebStaticAssets();
  await ctx.watch();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", `http://${host}:${port}`);
    let pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === "/") {
      pathname = "/index.html";
    }

    const filePath = path.resolve(outdir, pathname.replace(/^\/+/, ""));
    if (!filePath.startsWith(outdir + path.sep) && filePath !== outdir) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const target =
      fs.existsSync(filePath) && fs.statSync(filePath).isFile()
        ? filePath
        : path.join(outdir, "index.html");

    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      "content-type": mimeTypes[ext] || "application/octet-stream",
      "cache-control": "no-store",
    });
    fs.createReadStream(target).pipe(res);
  });

  server.listen(port, host, () => {
    console.log(`Standalone itch web renderer running at http://${host}:${port}`);
    console.log(`Dev-only HubScene inspection: http://${host}:${port}/?scene=hub`);
  });

  const shutdown = async () => {
    server.close();
    await ctx.dispose();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
