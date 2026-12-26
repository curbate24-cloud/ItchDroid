import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

const APP_BAR_COLOR = "#141414";

/**
 * Configures native Android/Capacitor system chrome (dark #141414 status bar
 * with light/white icons) when running inside the Capacitor shell. Safe no-op
 * in standard desktop browsers.
 */
export async function configureNativeShell(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    // Non-fatal on unsupported OS versions
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Ignored on Android 15+ where edge-to-edge is enforced by the OS
  }

  try {
    await StatusBar.setBackgroundColor({ color: APP_BAR_COLOR });
  } catch {
    // Ignored on Android 15+ where edge-to-edge is enforced by the OS
  }
}

/**
 * Hides the native launch splash screen after the standalone React renderer
 * has mounted so there is no white flash or stuck splash curtain.
 */
export async function hideNativeSplash(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await SplashScreen.hide({ fadeOutDuration: 200 });
  } catch {
    // Non-fatal
  }
}
