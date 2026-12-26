import { Platform } from "common/butlerd/messages";

/**
 * Browser/Android platform detector used via esbuild alias for
 * `common/os/platform` in the standalone web build.
 * Returns `Platform.Android` when running in an Android WebView/browser and
 * `Platform.Unknown` otherwise — never spoofing a desktop OS.
 */
export function itchPlatform(): Platform {
  if (typeof navigator !== "undefined") {
    if (/android/i.test(navigator.userAgent)) {
      return Platform.Android;
    }
  }
  if (typeof process !== "undefined" && process.platform === "android") {
    return Platform.Android;
  }
  return Platform.Unknown;
}
