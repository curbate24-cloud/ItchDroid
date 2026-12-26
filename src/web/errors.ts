export type NativeBridgeErrorCode =
  | "UNSUPPORTED_IN_BROWSER"
  | "UNSUPPORTED_ON_PLATFORM"
  | "NOT_IMPLEMENTED"
  | "BUTLER_UNAVAILABLE"
  | "INVALID_URL"
  | "NO_ACTIVITY_HANDLER"
  | "IO_ERROR";

export type UnsupportedErrorCode =
  | "UNSUPPORTED_IN_BROWSER"
  | "BUTLER_UNAVAILABLE";

/**
 * Raised when a renderer code path requests a desktop/native capability
 * (filesystem, native dialogs, sysinfo, GPU probing, etc.) that has no
 * browser implementation. Intentionally fails explicitly rather than
 * returning fabricated data or pretending to succeed.
 */
export class UnsupportedInBrowserError extends Error {
  readonly code: UnsupportedErrorCode = "UNSUPPORTED_IN_BROWSER";
  readonly capability: string;

  constructor(capability: string, detail?: string) {
    super(
      detail
        ? `${capability} is not supported in the standalone browser build: ${detail}`
        : `${capability} is not supported in the standalone browser build.`
    );
    this.name = "UnsupportedInBrowserError";
    this.capability = capability;
  }
}

/**
 * Raised when a butlerd RPC method is invoked without a connected Butler
 * daemon (for example, before the native Android ButlerService bridge is
 * attached).
 */
export class ButlerUnavailableError extends Error {
  readonly code: UnsupportedErrorCode = "BUTLER_UNAVAILABLE";
  readonly method: string;

  constructor(method: string, detail?: string) {
    super(
      detail ||
        `Butler daemon is not connected; cannot call "${method}" in the standalone browser build.`
    );
    this.name = "ButlerUnavailableError";
    this.method = method;
  }
}

/**
 * Typed error representing a serialized rejection from the Kotlin
 * `ItchNativeBridge` Capacitor plugin.
 */
export class NativeBridgeError extends Error {
  readonly code: NativeBridgeErrorCode;
  readonly capability: string;

  constructor(
    code: NativeBridgeErrorCode,
    capability: string,
    message: string
  ) {
    super(message);
    this.name = "NativeBridgeError";
    this.code = code;
    this.capability = capability;
  }
}

const KNOWN_CODES = new Set<NativeBridgeErrorCode>([
  "UNSUPPORTED_IN_BROWSER",
  "UNSUPPORTED_ON_PLATFORM",
  "NOT_IMPLEMENTED",
  "BUTLER_UNAVAILABLE",
  "INVALID_URL",
  "NO_ACTIVITY_HANDLER",
  "IO_ERROR",
]);

/**
 * Maps a raw Capacitor plugin rejection into a predictable typed error so
 * React error boundaries and StatusBar handlers always receive consistent
 * `name`, `code`, `capability`, and `message` fields.
 */
export function deserializeNativeError(
  err: unknown,
  fallbackCapability: string,
  fallbackButlerMethod?: string
): Error {
  if (
    err instanceof NativeBridgeError ||
    err instanceof ButlerUnavailableError ||
    err instanceof UnsupportedInBrowserError
  ) {
    return err;
  }

  const raw = err as {
    code?: unknown;
    message?: unknown;
    data?: { code?: unknown; capability?: unknown; message?: unknown };
  };

  const rawCode =
    typeof raw?.data?.code === "string"
      ? raw.data.code
      : typeof raw?.code === "string"
      ? raw.code
      : "";
  const code: NativeBridgeErrorCode = KNOWN_CODES.has(
    rawCode as NativeBridgeErrorCode
  )
    ? (rawCode as NativeBridgeErrorCode)
    : "IO_ERROR";

  const capability =
    typeof raw?.data?.capability === "string"
      ? raw.data.capability
      : fallbackCapability;

  const message =
    typeof raw?.data?.message === "string" && raw.data.message.length > 0
      ? raw.data.message
      : typeof raw?.message === "string" && raw.message.length > 0
      ? raw.message
      : `Native bridge call "${capability}" failed.`;

  if (code === "BUTLER_UNAVAILABLE") {
    return new ButlerUnavailableError(
      fallbackButlerMethod || capability.replace(/^butlerd\./, ""),
      message
    );
  }

  return new NativeBridgeError(code, capability, message);
}
