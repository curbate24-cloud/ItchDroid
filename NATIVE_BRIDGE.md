# Native Android Bridge Contract (Phase 3A)

This document specifies the JavaScript-to-Kotlin Capacitor bridge (`ItchNativeBridge`) added in Phase 3A. It keeps `MainActivity.java` unchanged aside from plugin registration, keeps browser fallback behavior identical, and keeps desktop Electron untouched.

## Architecture

- **Kotlin plugin:** `android/app/src/main/kotlin/io/itch/unofficial/app/ItchNativeBridgePlugin.kt` (`@CapacitorPlugin(name = "ItchNativeBridge")`)
- **Plugin registration:** `registerPlugin(ItchNativeBridgePlugin.class);` in `MainActivity.java` before `super.onCreate(savedInstanceState)`
- **Kotlin toolchain:** `org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.20` with `kotlin { jvmToolchain(21) }` (matches AGP `8.13.0`, Gradle `8.14.3`, JDK `21`, and Capacitor `8`)
- **TypeScript adapter:** `src/web/native-bridge.ts`
- **Shared error types:** `src/web/errors.ts` (`NativeBridgeError`, `ButlerUnavailableError`, `UnsupportedInBrowserError`, `deserializeNativeError`)
- **Bridge consumer:** `src/web/bridge.ts` (and `actions.openInExternalBrowser` in `src/web/reactors/index.ts`)

## Lifecycle & Threading

- Background work (`getPlatformInfo`, `sysinfoReport`, `getUserCacheSize`) runs on a single daemon thread (`Executors.newSingleThreadExecutor`) so the Android main thread is never blocked.
- `handleOnDestroy()` marks `destroyed = true` and calls `executor.shutdownNow()`, avoiding leaks or work after activity teardown.
- `openExternalUrl` validates the URL before dispatching `Intent.ACTION_VIEW` on the active `Activity` UI thread, guarded against finishing/destroyed activities, `ActivityNotFoundException`, and `SecurityException`.
- `getUserCacheSize` iterates `context.cacheDir` with an explicit stack (no recursion overflow), guards canonical paths to stay inside `cacheDir`, and skips symbolic links.

## Serialized Error Contract

All rejections from `ItchNativeBridgePlugin` use `call.reject(message, code, data)` with:

```json
{
  "code": "NOT_IMPLEMENTED | UNSUPPORTED_ON_PLATFORM | BUTLER_UNAVAILABLE | INVALID_URL | NO_ACTIVITY_HANDLER | IO_ERROR",
  "capability": "<upstream capability name>",
  "message": "<human-readable reason>"
}
```

On the TypeScript side, `deserializeNativeError()` converts:
- `BUTLER_UNAVAILABLE` → `ButlerUnavailableError`
- All other codes → `NativeBridgeError` (`name`, `code`, `capability`, `message`)

## Capability Matrix

| Upstream Method | Browser Behavior | Android Phase 3A Behavior | Permissions | Requires Butler? | Status / Testing |
|---|---|---|---|---|---|
| `url.parse` / `url.format` | WHATWG `URL` shim | Same JS shim | None | No | Implemented (JS) |
| `querystring.parse` / `stringify` | `URLSearchParams` shim | Same JS shim | None | No | Implemented (JS) |
| `resources.getImageURL` | `/static/images/...` | Same local asset URL | None | No | Implemented (JS) |
| `github.fetchReleases` | `fetch()` (`https://api.github.com/` only) | Same (Android WebView HTTPS) | `INTERNET` | No | Implemented (JS) |
| `electron.getApp` | `{ getName: "itch", isPackaged }` | Same contract | None | No | Implemented (JS) |
| `useragent.userAgent` | `navigator.userAgent + " itch/<ver>"` | Same contract | None | No | Implemented (JS) |
| `butlerd.createRequest` | `@itchio/butlerd/lib/support` | Same JS import | None | No | Implemented (JS) |
| `platform.getInfo` *(new)* | N/A (`isAndroidNative() === false`) | Returns `platform`, `appVersion`, `versionCode`, `sdkInt`, `release`, `primaryAbi` | None | No | Implemented (Kotlin, awaiting Gradle/device test) |
| `sysinfo.report` | Throws `UnsupportedInBrowserError` | Returns minimal non-sensitive `Build` OS/CPU fields (no serial/Android ID/IMEI/fingerprint); graphics returns honest unsupported string | None | No | Implemented (Kotlin, awaiting Gradle/device test) |
| `electron.getUserCacheSize` | Throws `UnsupportedInBrowserError` | Returns recursive byte size of app-private `context.cacheDir` | None | No | Implemented (Kotlin, awaiting Gradle/device test) |
| `actions.openInExternalBrowser` | `window.open` (`http`/`https`/`mailto`) | Native `ACTION_VIEW` + `CATEGORY_BROWSABLE`; strictly allows absolute `http://` and `https://` URLs with non-blank host | None | No | Implemented (Kotlin, awaiting Gradle/device test) |
| `files.readAppLog` | Throws `UnsupportedInBrowserError` | Rejects `NOT_IMPLEMENTED` (awaits rotating app-private logger with bounded reads & redaction) | None | No | Deferred |
| `electron.showOpenDialog` | Throws `UnsupportedInBrowserError` | Rejects `NOT_IMPLEMENTED` (awaits SAF picker) | None (SAF later) | No | Deferred |
| `files.pathKind` | Throws `UnsupportedInBrowserError` | Rejects `NOT_IMPLEMENTED` (no raw filesystem access exposed) | None | No | Deferred |
| `butlerd.rcall` | Throws `ButlerUnavailableError` | Rejects `BUTLER_UNAVAILABLE` (awaits Butler ARM64 POC & transport) | N/A | Yes | Deferred |
| `electron.getPathForFile` | Throws `UnsupportedInBrowserError` | Throws/rejects `UNSUPPORTED_ON_PLATFORM` (sync in TS) | N/A | No | Unsupported |
| `electron.getGPUFeatureStatus` | Throws `UnsupportedInBrowserError` | Rejects `UNSUPPORTED_ON_PLATFORM` | N/A | No | Unsupported |
| `paths.legacyMarketPath` | Throws `UnsupportedInBrowserError` | Throws/rejects `UNSUPPORTED_ON_PLATFORM` (sync in TS) | N/A | No | Unsupported |
| OAuth / Downloads / APK Install | Not implemented | Not implemented | Deferred | Yes (except OAuth launch) | Deferred (later phases) |

## Security Boundaries

- **No arbitrary shell execution.**
- **No unrestricted filesystem access** (`pathKind` is deferred; `getUserCacheSize` only reads `context.cacheDir` and skips symlinks).
- **No arbitrary Android intents** (`openExternalUrl` allows only `http://` and `https://` with non-blank host, max length 2048, and no control characters).
- **No sensitive device identifiers** (`Build.SERIAL`, `ANDROID_ID`, IMEI, and `Build.FINGERPRINT` are never read).
- **No misleading empty logs** (`readAppLog` rejects `NOT_IMPLEMENTED` until real logging exists).
