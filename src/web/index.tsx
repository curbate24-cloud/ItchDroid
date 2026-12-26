// Standalone browser entry point for the original itch.io React + Redux UI.
// Zero Electron imports and zero Node.js runtime dependencies.

// Minimal browser shim for `setImmediate` (used by `src/common/util/watcher.ts`).
if (typeof (globalThis as any).setImmediate !== "function") {
  (globalThis as any).setImmediate = (
    fn: (...args: any[]) => void,
    ...args: any[]
  ) => window.setTimeout(() => fn(...args), 0);
}

// Minimal browser shim for `window.process` so shared modules reading
// `process.platform` or `process.env` work identically to the Electron preload.
if (typeof (globalThis as any).process === "undefined") {
  const isAndroid =
    typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
  (globalThis as any).process = {
    platform: isAndroid ? "android" : "browser",
    env: {
      NODE_ENV: process.env.NODE_ENV,
    },
  };
}

import React from "react";
import { createRoot, Root } from "react-dom/client";
import { Provider } from "react-redux";
import { actions } from "common/actions";
import { ExtendedWindow } from "common/types";
import App from "renderer/App";
import { rendererLogger } from "renderer/logger";
import store from "web/store";
import { loadInitialLocales } from "web/reactors";
import { itchPlatform } from "web/platform";
import { ButlerUnavailableError } from "web/errors";
import { configureNativeShell, hideNativeSplash } from "web/native-shell";

declare const __APP_VERSION__: string;

let appRoot: Root | null = null;

function render(RealApp: typeof App) {
  document.body.classList.remove("loading");
  const appNode = document.querySelector("#app");
  if (!appNode) {
    return;
  }

  appRoot = createRoot(appNode);
  appRoot.render(
    <Provider store={store}>
      <RealApp />
    </Provider>
  );
}

window.addEventListener("beforeunload", () => {
  if (appRoot) {
    appRoot.unmount();
    appRoot = null;
  }
});

async function start() {
  await configureNativeShell();

  const extWindow = window as unknown as ExtendedWindow;
  extWindow.windSpec = {
    wind: "root",
    role: "main",
  };

  const version =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
  const detectedPlatform = itchPlatform();
  const isAndroid = detectedPlatform === "android";

  store.dispatch(
    actions.systemAssessed({
      system: {
        appName: "itch",
        appVersion: version,
        platform: detectedPlatform,
        arch: "",
        macos: false,
        windows: false,
        linux: false,
        sniffedLanguage: navigator.language || "en",
        homePath: "",
        userDataPath: "",
        quitting: false,
        locationScanProgress: null,
      },
    })
  );

  // Open the single root window tab. Start on `itch://new-tab` so dev-only
  // `?scene=hub` shows real navigation shortcuts and an authentic page with
  // no fake user, library, or download data.
  store.dispatch(
    actions.windOpened({
      wind: "root",
      role: "main",
      nativeId: 1,
      initialURL: "itch://new-tab",
    })
  );

  // Load real upstream locale files (locales.json + en.json + browser lang).
  await loadInitialLocales(store, rendererLogger);

  // Report honestly that Butler is not yet connected in this standalone build.
  const butlerError = new ButlerUnavailableError("setup");
  store.dispatch(
    actions.setupStatus({
      icon: "error",
      message: butlerError.message,
      rawError: {
        message: butlerError.message,
        stack: butlerError.stack,
      },
      log: isAndroid
        ? "Android ButlerService native bridge is not attached yet (Phase 3)."
        : "Standalone browser build running without Electron or Butler daemon.",
    })
  );

  // Disable in-app browser preference by default because <webview> is
  // Electron-only and replaced by DisabledBrowser in this build.
  store.dispatch(actions.updatePreferences({ disableBrowser: true }));

  render(App);
  await hideNativeSplash();
}

start().catch(async (e) => {
  await hideNativeSplash();
  document.body.classList.remove("loading");
  const node = document.querySelector("#app");
  if (node) {
    node.textContent = `itch web renderer failed to start: ${e}`;
  }
});

// Catch unhandled form submissions that would navigate the page away.
document.addEventListener("submit", (event) => {
  if (event.defaultPrevented) {
    return;
  }
  console.error("Unhandled form submission intercepted:", event.target);
  event.preventDefault();
});
