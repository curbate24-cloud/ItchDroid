import React from "react";
import BrowserBar from "renderer/pages/BrowserPage/BrowserBar";
import BrowserContext from "renderer/pages/BrowserPage/BrowserContext";
import DisabledBrowser from "renderer/pages/BrowserPage/DisabledBrowser";
import disabledStyles from "renderer/pages/BrowserPage/DisabledBrowser.module.css";
import styles from "renderer/pages/BrowserPage/BrowserPage.module.css";
import Link from "renderer/basics/Link";
import Page from "renderer/pages/common/Page";
import { MeatProps } from "renderer/scenes/HubScene/Meats/types";
import { actions } from "common/actions";
import { ambientTab } from "common/util/navigation";
import { useAppDispatch, useAppSelector } from "renderer/hooks/redux";
import { useTab } from "renderer/hooks/useTab";

/**
 * Browser/Android replacement for `src/renderer/pages/BrowserPage/index.tsx`.
 *
 * The upstream desktop implementation uses Electron's `<webview>` tag, which
 * does not exist in standard browsers or Android WebView. Until the native
 * Android WebView overlay / Capacitor bridge is integrated (Phase 8), this
 * view keeps the original `Page` / `BrowserBar` / `BrowserContext` structure
 * and renders the existing `DisabledBrowser` state explicitly when disabled,
 * or an explicit browser-unavailable notice if the user clicks "Re-enable".
 *
 * Future Android integration point:
 *   Mount a native Android WebView aligned to `.webviewShell`'s bounding rect,
 *   inject `window.ItchApp = { refreshPage, openGameCollections }` via
 *   `@JavascriptInterface`, intercept `itch:` navigations, and sniff
 *   `X-Itch-Download-Key-Id` / `X-Itch-Download-Key-Owner-Id` headers.
 */
const BrowserPage = ({ visible }: MeatProps) => {
  const tab = useTab();
  const dispatch = useAppDispatch();
  const sleepy = useAppSelector((rs) => ambientTab(rs, { tab }).sleepy);
  const url = useAppSelector((rs) => ambientTab(rs, { tab }).location?.url);
  const disableBrowser = useAppSelector((rs) => rs.preferences.disableBrowser);

  if (sleepy && !visible) {
    return null;
  }

  return (
    <Page>
      <BrowserBar />
      <div className={styles.main}>
        <div
          className={styles.webviewShell}
          data-android-webview-slot="true"
        >
          {disableBrowser ? (
            <DisabledBrowser />
          ) : (
            <div className={disabledStyles.container}>
              <span>
                The embedded itch web browser is not available in the standalone
                browser build (native Android WebView integration is pending).
              </span>
              {url && /^https?:\/\//i.test(url) ? (
                <Link
                  label="Open externally"
                  onClick={() =>
                    dispatch(actions.openInExternalBrowser({ url }))
                  }
                />
              ) : null}
              <Link
                label="Keep disabled"
                onClick={() =>
                  dispatch(actions.updatePreferences({ disableBrowser: true }))
                }
              />
            </div>
          )}
        </div>
      </div>
      <BrowserContext />
    </Page>
  );
};

export default BrowserPage;
