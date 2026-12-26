declare module "redux-logger" {
  import type { Middleware } from "redux";

  export interface ReduxLoggerOptions {
    predicate?: (getState: () => any, action: any) => boolean;
    diff?: boolean;
    collapsed?: boolean | ((getState: () => any, action: any) => boolean);
  }

  export function createLogger(options?: ReduxLoggerOptions): Middleware;
}
