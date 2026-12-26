import reducer from "common/reducers";
import { ChromeStore } from "common/types";
import { makeRouteMiddleware } from "common/util/route";
import shouldLogAction from "common/util/should-log-action";
import { Watcher } from "common/util/watcher";
import { applyMiddleware, createStore, Middleware } from "redux";
import { createLogger } from "redux-logger";
import { rendererLogger } from "renderer/logger";
import { registerWebReactors } from "web/reactors";

const watcher = new Watcher(rendererLogger);
registerWebReactors(watcher);

const middleware: Middleware[] = [];

const logger = createLogger({
  predicate: (getState: () => any, action: any) => {
    if (!getState()?.status?.reduxLoggingEnabled) return false;
    return shouldLogAction(action);
  },
  diff: true,
});
middleware.push(logger);

const initialState = {} as any;
const store = createStore(
  reducer,
  initialState,
  applyMiddleware(...middleware, makeRouteMiddleware(watcher))
) as unknown as ChromeStore;

store.watcher = watcher;

// Already in-process — no Electron IPC state hydration step needed.
export const hydrated: Promise<void> = Promise.resolve();

export default store;

(window as any).ReduxStore = store;
