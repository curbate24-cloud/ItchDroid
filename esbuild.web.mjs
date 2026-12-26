import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === "production";
const pkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8")
);

const webDir = path.resolve(__dirname, "src/web");

// Build-time module substitutions that keep upstream Electron renderer files
// untouched while guaranteeing zero Electron/Node dependencies in `dist/web`.
const moduleOverrides = new Map([
  ["electron", path.resolve(webDir, "errors.ts")],
  ["@itchio/butlerd", path.resolve(webDir, "butlerd-shim.ts")],
  ["renderer/bridge", path.resolve(webDir, "bridge.ts")],
  ["renderer/store", path.resolve(webDir, "store.ts")],
  ["renderer/env", path.resolve(webDir, "env.ts")],
  ["renderer/App/Layout", path.resolve(webDir, "Layout.tsx")],
  [
    "renderer/scenes/HubScene/Sidebar/Search",
    path.resolve(webDir, "SidebarSearch.tsx"),
  ],
  ["renderer/pages/BrowserPage", path.resolve(webDir, "BrowserPage.tsx")],
  ["common/os/platform", path.resolve(webDir, "platform.ts")],
  ["common/ipc", path.resolve(webDir, "ipc-types.ts")],
  ["url", path.resolve(webDir, "node-shims/url.ts")],
  ["querystring", path.resolve(webDir, "node-shims/querystring.ts")],
]);

/**
 * Resolves browser overrides while letting files inside `src/web/` delegate
 * back to the original upstream module without causing circular imports.
 */
const webOverridesPlugin = {
  name: "itch-web-overrides",
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind !== "import-statement" && args.kind !== "require-call") {
        return null;
      }
      const target = moduleOverrides.get(args.path);
      if (!target) {
        return null;
      }
      // Allow src/web/SidebarSearch.tsx to import the unmodified upstream Search
      if (
        args.path === "renderer/scenes/HubScene/Sidebar/Search" &&
        args.importer.startsWith(webDir)
      ) {
        return {
          path: path.resolve(
            __dirname,
            "src/renderer/scenes/HubScene/Sidebar/Search.tsx"
          ),
        };
      }
      // Allow src/web/bridge.ts or src/web/* to avoid self-redirecting
      if (path.resolve(args.importer) === target) {
        return null;
      }
      return { path: target };
    });

    // Guard: fail immediately if any Node built-in or electron import slips in.
    build.onResolve({ filter: /^(node:|original-fs$|fs$|path$|crypto$|net$|tls$|child_process$|zlib$|stream$|os$|http$|https$|dgram$|dns$|readline$)/ }, (args) => {
      return {
        errors: [
          {
            text: `Forbidden Node.js built-in "${args.path}" imported from "${args.importer}" in standalone web build.`,
          },
        ],
      };
    });
  },
};

export const webConfig = {
  tsconfig: "tsconfig.web.json",
  entryPoints: {
    web: "src/web/index.tsx",
  },
  bundle: true,
  platform: "browser",
  target: ["es2021", "chrome110"],
  outdir: "dist/web",
  outExtension: { ".js": ".bundle.js" },
  format: "iife",
  globalName: "ITCH_WEB",
  sourcemap: true,
  minify: isProduction,
  metafile: true,
  plugins: [webOverridesPlugin],
  alias: {
    common: path.resolve(__dirname, "src/common"),
    renderer: path.resolve(__dirname, "src/renderer"),
    static: path.resolve(__dirname, "src/static"),
    web: webDir,
  },
  loader: {
    ".png": "file",
    ".svg": "file",
    ".woff": "file",
    ".woff2": "file",
    ".ttf": "file",
    ".css": "css",
  },
  assetNames: "assets/[name]-[hash]",
  define: {
    "process.env.NODE_ENV": JSON.stringify(
      isProduction ? "production" : "development"
    ),
    "process.env.OFFLINE_MODE": JSON.stringify("0"),
    "process.env.WHEN_IN_ROME": JSON.stringify(""),
    "process.env.ITCH_INTEGRATION_TESTS": JSON.stringify(""),
    "process.env.ITCH_ENABLE_PROFILING": JSON.stringify("0"),
    "process.env.ELECTRON_IS_DEV": JSON.stringify(isProduction ? "0" : "1"),
    "__APP_VERSION__": JSON.stringify(pkg.version),
    global: "window",
  },
};

export const webModuleOverrides = Object.fromEntries(
  Array.from(moduleOverrides.entries()).map(([k, v]) => [
    k,
    path.relative(__dirname, v),
  ])
);
