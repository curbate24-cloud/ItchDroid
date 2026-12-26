import fs from "fs";
import path from "path";

const distDir = path.resolve("dist/web");
const metafilePath = path.join(distDir, "metafile.json");
const bundlePath = path.join(distDir, "web.bundle.js");

const forbiddenModules = new Set([
  "electron",
  "original-fs",
  "fs",
  "fs/promises",
  "path",
  "crypto",
  "net",
  "tls",
  "child_process",
  "zlib",
  "stream",
  "os",
  "http",
  "https",
  "dgram",
  "dns",
  "readline",
  "worker_threads",
  "perf_hooks",
  "util",
  "events",
  "buffer",
  "url",
  "querystring",
  "systeminformation",
  "yauzl",
  "logrotate-stream",
  "progress-stream",
  "split2",
  "which",
  "redux-cli-logger",
]);

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
}

if (!fs.existsSync(metafilePath) || !fs.existsSync(bundlePath)) {
  console.error(
    "Missing dist/web/metafile.json or dist/web/web.bundle.js. Run `npm run compile:web` first."
  );
  process.exit(1);
}

const metafile = JSON.parse(fs.readFileSync(metafilePath, "utf8"));
const bundle = fs.readFileSync(bundlePath, "utf8");

// 1. Check metafile inputs for forbidden source directories / Node-only packages
const inputs = Object.keys(metafile.inputs || {});
for (const input of inputs) {
  const normalized = input.replace(/\\/g, "/");
  if (normalized.startsWith("src/main/")) {
    fail(`Electron main-process file included in web bundle: ${normalized}`);
  }
  if (normalized.includes("node_modules/electron/")) {
    fail(`Electron package file included in web bundle: ${normalized}`);
  }
  if (
    normalized.includes("node_modules/@itchio/butlerd/lib/instance.js") ||
    normalized.includes("node_modules/@itchio/butlerd/lib/client.js") ||
    normalized.includes("node_modules/@itchio/butlerd/lib/conversation.js")
  ) {
    fail(`Node-only @itchio/butlerd module included in web bundle: ${normalized}`);
  }
  if (normalized.includes("node_modules/systeminformation/")) {
    fail(`Node-only systeminformation included in web bundle: ${normalized}`);
  }
}

// 2. Check metafile outputs for any external/unresolved RUNTIME imports.
//    (Erased TypeScript type-only imports only appear in `inputs`, never `outputs`.)
for (const [output, info] of Object.entries(metafile.outputs || {})) {
  for (const imp of info.imports || []) {
    if (imp.external) {
      fail(`External/unresolved runtime import "${imp.path}" in output "${output}"`);
    }
    if (imp.path.startsWith("node:") || forbiddenModules.has(imp.path)) {
      fail(`Forbidden runtime module import "${imp.path}" in output "${output}"`);
    }
  }
}

// 3. Scan compiled bundle output for raw require("electron") or require("node:*")
const badRequireRe = /require\(\s*["'](electron|original-fs|node:[^"']+|fs|path|crypto|net|tls|child_process|zlib|stream|os|http|https)["']\s*\)/g;
let match;
while ((match = badRequireRe.exec(bundle)) !== null) {
  fail(`Compiled bundle contains unbundled require("${match[1]}")`);
}

// 4. Verify required real static assets exist
const requiredAssets = [
  "index.html",
  "web.css",
  "web.bundle.js",
  "static/locales.json",
  "static/locales/en.json",
  "static/images/logos/app-white.svg",
  "static/images/avatars/frog.svg",
];
for (const rel of requiredAssets) {
  if (!fs.existsSync(path.join(distDir, rel))) {
    fail(`Missing required asset in dist/web: ${rel}`);
  }
}

// 5. Verify production bundle strips the dev-only ?scene=hub flag
const isProdCheck = process.argv.includes("--prod");
if (isProdCheck) {
  if (
    bundle.includes('get("scene")==="hub"') ||
    bundle.includes('get("scene") === "hub"')
  ) {
    fail("Production bundle still contains dev-only ?scene=hub switch");
  }
}

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}

const bundleSizeKb = (bundle.length / 1024).toFixed(1);
console.log(
  `PASS: dist/web/web.bundle.js (${bundleSizeKb} KB, ${inputs.length} input modules) — zero Electron imports, zero Node built-ins, zero unresolved runtime externals, all static assets present${
    isProdCheck ? ", dev ?scene=hub flag stripped" : ""
  }.`
);
