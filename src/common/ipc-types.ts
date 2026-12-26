export type InjectName = "game" | "preload" | "browser";

/**
 * Channel for the in-app browser bridge (inject-browser.ts). Carries no
 * payload: it only asks the main process to re-run analyzePage for the
 * sending tab. Guarded by an itch.io origin check on the sender frame in
 * main.ts, separately from the app shell handlers below.
 */
export const BROWSER_REFRESH_PAGE_CHANNEL = "browser-refresh-page";

/**
 * Channel for the in-app browser bridge (inject-browser.ts). Carries a game
 * id from the page. Lets the site's "Add to collection" buttons use the app's
 * dialog, which works even when the in-app browser isn't logged in. Same
 * sender checks as BROWSER_REFRESH_PAGE_CHANNEL.
 */
export const BROWSER_OPEN_GAME_COLLECTIONS_CHANNEL =
  "browser-open-game-collections";

// subsets of the systeminformation results: only what the feedback
// form reports crosses the IPC boundary
export type SysinfoCpu = {
  manufacturer: string;
  brand: string;
  vendor: string;
  speed: number;
  cores: number;
};

export type SysinfoGraphics = {
  controllers: {
    model: string;
    vendor: string;
    vram: number | null;
  }[];
};

export type SysinfoOs = {
  platform: string;
  arch: string;
  distro: string;
  release: string;
  codename: string;
  logofile: string;
};

// sections that fail to probe come back as an error string
export type SysinfoReport = {
  cpu: SysinfoCpu | string;
  graphics: SysinfoGraphics | string;
  osInfo: SysinfoOs | string;
};

/** what is at a path, without following a symlink */
export type PathKind =
  | "file"
  | "directory"
  | "symlink"
  | "missing"
  | "unreadable";
