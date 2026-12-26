import { createRequest } from "@itchio/butlerd/lib/support";
import type { Message } from "common/helpers/bridge";
import type { PathKind, SysinfoReport } from "common/ipc-types";
import type { Logger } from "common/logger";
import type { Store } from "common/types";
import {
  ButlerUnavailableError,
  NativeBridgeError,
  UnsupportedInBrowserError,
} from "web/errors";
import { androidBridge, isAndroidNative } from "web/native-bridge";
import * as nodeUrl from "web/node-shims/url";
import * as qs from "web/node-shims/querystring";

declare const __APP_VERSION__: string;

const browserApp = {
  getName: () => "itch",
  isPackaged: process.env.NODE_ENV === "production",
};

const appVersion =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";

export const url = {
  parse: nodeUrl.parse,
  format: nodeUrl.format,
};

export const querystring = {
  parse: qs.parse,
  stringify: qs.stringify,
};

export const github = {
  fetchReleases: async (releaseUrl: string): Promise<any> => {
    if (!releaseUrl.startsWith("https://api.github.com/")) {
      throw new Error("Only GitHub API URLs are allowed");
    }
    const response = await fetch(releaseUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    return response.json();
  },
};

export const electron = {
  getApp: () => browserApp,
  showOpenDialog: async (_options: unknown): Promise<string[]> => {
    if (isAndroidNative()) {
      return androidBridge.showOpenDialog();
    }
    throw new UnsupportedInBrowserError(
      "electron.showOpenDialog",
      "requires native Android SAF / desktop file dialog bridge"
    );
  },
  getPathForFile: (_file: File): string => {
    if (isAndroidNative()) {
      throw new NativeBridgeError(
        "UNSUPPORTED_ON_PLATFORM",
        "electron.getPathForFile",
        "Android WebView does not expose arbitrary filesystem paths for dropped files."
      );
    }
    throw new UnsupportedInBrowserError(
      "electron.getPathForFile",
      "browsers do not expose arbitrary filesystem paths for dropped files"
    );
  },
  getUserCacheSize: async (_userId: number): Promise<number> => {
    if (isAndroidNative()) {
      return androidBridge.getUserCacheSize();
    }
    throw new UnsupportedInBrowserError(
      "electron.getUserCacheSize",
      "requires native WebView cache inspection"
    );
  },
  getGPUFeatureStatus: async (): Promise<Record<string, unknown>> => {
    if (isAndroidNative()) {
      return androidBridge.getGPUFeatureStatus();
    }
    throw new UnsupportedInBrowserError(
      "electron.getGPUFeatureStatus",
      "Electron GPU feature probing is not available in browsers"
    );
  },
};

export const useragent = {
  userAgent: (): string => {
    const base =
      typeof navigator !== "undefined" ? navigator.userAgent : "Mozilla/5.0";
    return `${base} itch/${appVersion}`;
  },
};

export const resources = {
  getImageURL: (imagePath: string): string => {
    const normalized = imagePath.replace(/^\/+/, "");
    return `/static/images/${normalized}`;
  },
};

export const paths = {
  legacyMarketPath: (): string => {
    if (isAndroidNative()) {
      throw new NativeBridgeError(
        "UNSUPPORTED_ON_PLATFORM",
        "paths.legacyMarketPath",
        "No desktop legacy market database exists on Android."
      );
    }
    throw new UnsupportedInBrowserError(
      "paths.legacyMarketPath",
      "no desktop legacy market database exists on web/Android"
    );
  },
};

export const files = {
  readAppLog: async (): Promise<string> => {
    if (isAndroidNative()) {
      return androidBridge.readAppLog();
    }
    throw new UnsupportedInBrowserError(
      "files.readAppLog",
      "requires native Android log file bridge"
    );
  },
  pathKind: async (path: string): Promise<PathKind> => {
    if (isAndroidNative()) {
      return androidBridge.pathKind(path);
    }
    throw new UnsupportedInBrowserError(
      "files.pathKind",
      "requires native filesystem bridge"
    );
  },
};

export const sysinfo = {
  report: async (): Promise<SysinfoReport> => {
    if (isAndroidNative()) {
      return androidBridge.sysinfoReport();
    }
    throw new UnsupportedInBrowserError(
      "sysinfo.report",
      "requires native device telemetry bridge (Build/EGL)"
    );
  },
};

export const butlerd = {
  rcall: async (
    _s: Store,
    _l: Logger,
    requestMessage: string,
    _p: any,
    _ms?: Message[]
  ): Promise<any> => {
    if (isAndroidNative()) {
      return androidBridge.butlerdCall(requestMessage);
    }
    throw new ButlerUnavailableError(requestMessage);
  },
  createRequest,
};
