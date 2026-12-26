import { Capacitor, registerPlugin } from "@capacitor/core";
import type { PathKind, SysinfoReport } from "common/ipc-types";
import { deserializeNativeError } from "web/errors";

export type NativeCapabilityStatus = "implemented" | "deferred" | "unsupported";

export interface NativePlatformInfo {
  platform: "android";
  appVersion: string;
  versionCode: number;
  sdkInt: number;
  release: string;
  primaryAbi: string;
}

export interface NativeCapabilitiesMap {
  getPlatformInfo: NativeCapabilityStatus;
  sysinfoReport: NativeCapabilityStatus;
  getUserCacheSize: NativeCapabilityStatus;
  openExternalUrl: NativeCapabilityStatus;
  readAppLog: NativeCapabilityStatus;
  showOpenDialog: NativeCapabilityStatus;
  pathKind: NativeCapabilityStatus;
  butlerdCall: NativeCapabilityStatus;
  getPathForFile: NativeCapabilityStatus;
  getGPUFeatureStatus: NativeCapabilityStatus;
  legacyMarketPath: NativeCapabilityStatus;
}

interface ItchNativeBridgePlugin {
  getCapabilities(): Promise<{ capabilities: NativeCapabilitiesMap }>;
  getPlatformInfo(): Promise<NativePlatformInfo>;
  sysinfoReport(): Promise<SysinfoReport>;
  getUserCacheSize(): Promise<{ bytes: number }>;
  openExternalUrl(options: {
    url: string;
  }): Promise<{ opened: boolean; url: string }>;
  readAppLog(): Promise<{ content: string }>;
  showOpenDialog(): Promise<{ filePaths: string[] }>;
  pathKind(options: { path: string }): Promise<{ kind: PathKind }>;
  butlerdCall(options: { method: string }): Promise<never>;
  getPathForFile(): Promise<never>;
  getGPUFeatureStatus(): Promise<never>;
  legacyMarketPath(): Promise<never>;
}

const nativePlugin = registerPlugin<ItchNativeBridgePlugin>("ItchNativeBridge");

/**
 * Returns true only when executing inside the native Capacitor Android shell.
 * Always false in desktop browsers and Electron.
 */
export function isAndroidNative(): boolean {
  return (
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"
  );
}

async function callNative<T>(
  capability: string,
  fn: () => Promise<T>,
  butlerMethod?: string
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw deserializeNativeError(err, capability, butlerMethod);
  }
}

export const androidBridge = {
  getCapabilities: () =>
    callNative("bridge.getCapabilities", () => nativePlugin.getCapabilities()),

  getPlatformInfo: () =>
    callNative("platform.getInfo", () => nativePlugin.getPlatformInfo()),

  sysinfoReport: () =>
    callNative("sysinfo.report", () => nativePlugin.sysinfoReport()),

  getUserCacheSize: async (): Promise<number> => {
    const res = await callNative("electron.getUserCacheSize", () =>
      nativePlugin.getUserCacheSize()
    );
    return res.bytes;
  },

  openExternalUrl: (url: string) =>
    callNative("actions.openInExternalBrowser", () =>
      nativePlugin.openExternalUrl({ url })
    ),

  readAppLog: async (): Promise<string> => {
    const res = await callNative("files.readAppLog", () =>
      nativePlugin.readAppLog()
    );
    return res.content;
  },

  showOpenDialog: async (): Promise<string[]> => {
    const res = await callNative("electron.showOpenDialog", () =>
      nativePlugin.showOpenDialog()
    );
    return res.filePaths;
  },

  pathKind: async (path: string): Promise<PathKind> => {
    const res = await callNative("files.pathKind", () =>
      nativePlugin.pathKind({ path })
    );
    return res.kind;
  },

  butlerdCall: (method: string): Promise<never> =>
    callNative(
      `butlerd.${method}`,
      () => nativePlugin.butlerdCall({ method }),
      method
    ),

  getGPUFeatureStatus: (): Promise<never> =>
    callNative("electron.getGPUFeatureStatus", () =>
      nativePlugin.getGPUFeatureStatus()
    ),
};
