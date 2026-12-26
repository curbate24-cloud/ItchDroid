import React from "react";
import Icon from "renderer/basics/Icon";
import { useAppSelector } from "renderer/hooks/redux";
import RealSearch from "renderer/scenes/HubScene/Sidebar/Search";
import styles from "renderer/scenes/HubScene/Sidebar/Search.module.css";

/**
 * Wraps the sidebar search box for the standalone browser build.
 * When a real logged-in profile is present, delegates to the unmodified
 * upstream `Search` component. When signed out (e.g., dev-only `?scene=hub`
 * inspection without a fake profile), renders the same styled input disabled
 * rather than throwing from `useProfile()`.
 */
const SidebarSearch = () => {
  const profile = useAppSelector((rs) => rs.profile.profile);
  if (profile) {
    return <RealSearch />;
  }

  return (
    <div className={styles.search} title="Sign in with Butler to search">
      <div className={styles.icon}>
        <Icon icon="search" />
      </div>
      <input
        type="search"
        className={styles.input}
        placeholder="Sign in required"
        disabled
        aria-disabled="true"
      />
    </div>
  );
};

export default SidebarSearch;
