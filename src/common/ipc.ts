import { ipcRenderer, OpenDialogOptions } from "electron";
import type { PathKind, SysinfoReport } from "common/ipc-types";

export * from "common/ipc-types";

export type AsyncIpcHandlers = {
  showOpenDialog: (o: OpenDialogOptions) => Promise<string[]>;
  getUserCacheSize: (n: number) => Promise<number>;
  getGPUFeatureStatus: (x: undefined) => Promise<any>;
  fetchGitHubReleases: (url: string) => Promise<any>;
  sysinfoReport: (x: undefined) => Promise<SysinfoReport>;
  readAppLog: (x: undefined) => Promise<string>;
  pathKind: (path: string) => Promise<PathKind>;
};

export type SyncIpcHandlers = {
  buildApp: (x: undefined) => { name: string; isPackaged: boolean };
  userAgent: (x: undefined) => string;
  getImageURL: (p: string) => string;
  legacyMarketPath: () => string;
};

export const emitSyncIpcEvent = <K extends keyof SyncIpcHandlers>(
  eventName: K,
  arg: Parameters<SyncIpcHandlers[K]>[0]
): ReturnType<SyncIpcHandlers[K]> => {
  return ipcRenderer.sendSync(eventName, arg);
};

export const emitAsyncIpcEvent = <K extends keyof AsyncIpcHandlers>(
  eventName: K,
  arg: Parameters<AsyncIpcHandlers[K]>[0]
): ReturnType<AsyncIpcHandlers[K]> => {
  return ipcRenderer.invoke(eventName, arg) as ReturnType<AsyncIpcHandlers[K]>;
};
