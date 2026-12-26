import classNames from "classnames";
import { ambientWind } from "common/util/navigation";
import React from "react";
import HintTooltip from "renderer/App/HintTooltip";
import NonLocalIndicator from "renderer/App/Layout/NonLocalIndicator";
import StatusBar from "renderer/App/Layout/StatusBar";
import { useAppSelector } from "renderer/hooks/redux";
import { ProfileProvider } from "renderer/hooks/useProfile";
import GateScene from "renderer/scenes/GateScene";
import HubScene from "renderer/scenes/HubScene";
import styles from "renderer/App/Layout/Layout.module.css";

/**
 * Dev-only inspection flag allowing `HubScene` to be rendered directly with
 * genuine empty / signed-out state (no fake profile, session, or library).
 * Completely compiled out when `NODE_ENV === "production"`.
 */
function shouldInspectHubScene(): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return new URLSearchParams(window.location.search).get("scene") === "hub";
}

const Layout = () => {
  const maximized = useAppSelector(
    (rs) => rs.winds[ambientWind()]?.native.maximized ?? false
  );
  const hasModal = useAppSelector(
    (rs) => (rs.winds[ambientWind()]?.modals.length ?? 0) > 0
  );
  const setupDone = useAppSelector((rs) => rs.setup.done);
  const profile = useAppSelector((rs) => rs.profile.profile);

  const devInspectHub = shouldInspectHubScene();

  let scene: React.ReactNode;
  if (setupDone && profile) {
    scene = (
      <ProfileProvider value={profile}>
        <HubScene />
      </ProfileProvider>
    );
  } else if (devInspectHub) {
    // Renders the authentic HubScene shell with NO ProfileProvider and NO fake
    // profile. Pages that require an authenticated profile will hit their real
    // MeatBoundary error state honestly.
    scene = <HubScene />;
  } else {
    scene = <GateScene />;
  }

  return (
    <div className={classNames(styles.layout, maximized && styles.maximized)}>
      {scene}
      {ambientWind() === "root" ? <StatusBar /> : null}
      {hasModal ? null : <HintTooltip />}
      <NonLocalIndicator />
    </div>
  );
};

export default Layout;
