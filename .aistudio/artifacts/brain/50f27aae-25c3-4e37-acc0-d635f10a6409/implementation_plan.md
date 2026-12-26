# Phase 3A — Native Android Bridge Foundation

Establish a clean, typed, lifecycle-safe JavaScript-to-Kotlin Capacitor bridge between the isolated web renderer layer and the Android shell — implementing only low-risk, non-sensitive capabilities while keeping Butler, OAuth, downloads, filesystem operations, and log reading explicitly deferred with consistent typed errors.

## User Review & Critical Decisions

> [!IMPORTANT]
> All Phase 3A architectural choices are confirmed and locked in below. No source code or Gradle files have been modified yet.

- **Confirmed Host Activity & Kotlin Setup**: Keep `MainActivity.java` in Java with its Phase 2 splash screen and `#141414` system-bar setup untouched; add only plugin registration before `super.onCreate`. Enable the Kotlin Gradle plugin (`2.2.20`, JDK `21` toolchain, matching AGP `8.13.0` and Capacitor `8`) solely for the separate native Kotlin plugin.
- **Confirmed Safe Capabilities Implemented Now**: Minimal non-sensitive device/system info, app-private cache size (`cacheDir`), and strictly validated external URL opening (`https:` and `http:` only).
- **Confirmed Deferred Capabilities (Explicit Typed Errors)**: `readAppLog` (kept as `NOT_IMPLEMENTED` until a real app-private logger with rotation, bounded reads, and redaction exists — never returning a misleading empty log), SAF file picker, filesystem access, Butler RPC, OAuth/authentication, downloads, and game/APK installation.
- **Verification Constraint**: Because JDK 21, Android SDK, and Gradle are not installed in this container, Gradle compilation of the new Kotlin plugin cannot run locally; CI compilation is configured via the existing GitHub Actions workflow, and no physical-device execution will be claimed.

## 1. Overview & Core Concept

- **What It Does**: Adds a typed, narrowly scoped native Capacitor plugin (`ItchNativeBridge`) in Kotlin and a matching TypeScript adapter in the isolated browser layer so the original itch.io React renderer talks cleanly to Android native APIs when running inside the APK, while behaving identically in standard browsers and desktop Electron.
- **Target Audience / Persona**: Port maintainers preparing a stable, auditable native communication layer ahead of the separate Butler ARM64 proof of concept (Phase 3B).
- **Key Value**: Proves the JS-to-Kotlin bridge contract, background execution, lifecycle cleanup, and structured error serialization before tackling higher-risk features (Butler daemon, OAuth, storage, APK installation).

## 2. User Experience & Visual Design

- **Key User Flows**:
  - *Standard Browser*: Identical to Phase 1/1.1/2 — native capabilities throw explicit `UnsupportedInBrowserError`, Butler calls throw `ButlerUnavailableError`, and `openInExternalBrowser` uses safe `window.open`.
  - *Android Shell (Implemented Safe Calls)*: Feedback/system queries receive real, minimal Android OS/hardware info without personal identifiers; cache size queries inspect app-private `cacheDir` on a background thread; external links validate `https:`/`http:` and hand off cleanly to the system browser (showing a clear status error if rejected or no browser is available).
  - *Android Shell (Deferred Calls)*: Triggering app log viewing, file dialogs, path checks, or Butler-backed routes surfaces clear, typed `NOT_IMPLEMENTED`, `UNSUPPORTED_ON_PLATFORM`, or `BUTLER_UNAVAILABLE` errors — never fake success or empty data.
- **Visual Identity & Theme**: Zero UI redesign. Preserves 100% of the original itch.io React components, CSS Modules, localization, `#141414` splash screen, and system bars.

## 3. Key Product Decisions & Trade-Offs

- **Keep `MainActivity.java` + Separate Kotlin Plugin**
  - *Chosen Approach*: Enable Kotlin Gradle plugin (`2.2.20`, `jvmToolchain(21)`) and keep `MainActivity.java` intact, adding only the `registerPlugin(...)` call before `super.onCreate`.
  - *Why*: Minimizes churn to the verified Phase 2 shell while giving the bridge modern Kotlin null-safety, clean error modeling, and background execution.
- **Strict Capability Scoping & No Arbitrary Intents / Shell**
  - *Chosen Approach*: Only `getPlatformInfo`, `sysinfoReport`, `getUserCacheSize`, and `openExternalUrl` (`http`/`https` only) execute native Android APIs.
  - *Why*: Prevents security risks (`intent:`, `file:`, `javascript:`, arbitrary filesystem paths, shell execution) and avoids requesting premature Android permissions.
- **Consistent Serialized Error Contract**
  - *Chosen Approach*: Every native rejection returns a stable machine-readable code (`NOT_IMPLEMENTED`, `UNSUPPORTED_ON_PLATFORM`, `BUTLER_UNAVAILABLE`, `INVALID_URL`, `NO_ACTIVITY_HANDLER`, `IO_ERROR`), the capability name, and a human-readable message — mapped on the TypeScript side into typed Error subclasses.
  - *Why*: Gives React error boundaries and `StatusBar` deterministic handling instead of opaque Capacitor strings.
- **Honest `readAppLog` Deferral**
  - *Chosen Approach*: Return typed `NOT_IMPLEMENTED` rather than an empty string until an app-private rotating logger with redaction is built.
  - *Why*: Prevents an empty log view from implying there were no errors.

## 4. Technical Architecture & Capability Matrix

- **Architecture & Data Flow Diagram**:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Original itch.io React Renderer                      │
│       (Unchanged imports from renderer/bridge & common/actions)         │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │ esbuild build-time alias
                                 ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 Isolated Browser/Android Bridge Layer                   │
│   Browser: UnsupportedInBrowserError / ButlerUnavailableError / window  │
│   Android: typed Capacitor adapter + error deserialization              │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │ Capacitor JS Bridge (async JSON)
                                 ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              ItchNativeBridgePlugin (Kotlin · Separate File)            │
│   Registered in MainActivity.java before super.onCreate()               │
│   Background single-thread ExecutorService (shutdown in handleOnDestroy)│
│                                                                         │
│   IMPLEMENTED (No extra perms):                                         │
│     • getPlatformInfo()   -> OS/app version, SDK int, primary ABI       │
│     • sysinfoReport()     -> minimal Build/CPU/OS (no PII/serials)      │
│     • getUserCacheSize()  -> app-private context.cacheDir bytes         │
│     • openExternalUrl()   -> strict http/https URI + ACTION_VIEW        │
│                                                                         │
│   EXPLICITLY DEFERRED (Typed rejection codes):                          │
│     • readAppLog()        -> NOT_IMPLEMENTED (awaits real logger)       │
│     • showOpenDialog()    -> NOT_IMPLEMENTED (awaits SAF picker)        │
│     • pathKind()          -> NOT_IMPLEMENTED (no raw FS access)         │
│     • getPathForFile()    -> UNSUPPORTED_ON_PLATFORM                    │
│     • getGPUFeatureStatus -> UNSUPPORTED_ON_PLATFORM                    │
│     • legacyMarketPath()  -> UNSUPPORTED_ON_PLATFORM                    │
│     • butlerdCall()       -> BUTLER_UNAVAILABLE (Phase 3B/3C)           │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Capability Matrix**:

| Upstream Method | Current Browser Behavior | Proposed Android Behavior (Phase 3A) | Permissions | Requires Butler? | Safe Independent? |
|---|---|---|---|---|---|
| `url.parse` / `url.format` | WHATWG `URL` shim | Same JS shim | None | No | Yes |
| `querystring.parse` / `stringify` | `URLSearchParams` shim | Same JS shim | None | No | Yes |
| `resources.getImageURL` | `/static/images/...` | Same local asset URL | None | No | Yes |
| `github.fetchReleases` | `fetch()` restricted to `https://api.github.com/` | Same (Android WebView HTTPS) | `INTERNET` (existing) | No | Yes |
| `electron.getApp` | `{ getName: "itch", isPackaged }` | Same contract (app identity preserved) | None | No | Yes |
| `useragent.userAgent` | `navigator.userAgent + " itch/<ver>"` | Same contract (future option to read native version) | None | No | Yes |
| `sysinfo.report` | Throws `UnsupportedInBrowserError` | Native `Build` OS + CPU core/hardware info (no identifiers/serials); honest string note for graphics | None | No | Yes |
| `electron.getUserCacheSize` | Throws `UnsupportedInBrowserError` | Recursive byte size of app-private `context.cacheDir` off main thread | None | No | Yes |
| `actions.openInExternalBrowser` | `window.open` (`http`/`https`/`mailto`) | Native `openExternalUrl` strictly allowing `https:`/`http:` (`ACTION_VIEW` + `CATEGORY_BROWSABLE`); safe fallback/error if no handler | None | No | Yes |
| `files.readAppLog` | Throws `UnsupportedInBrowserError` | Rejects with typed `NOT_IMPLEMENTED` until rotating app-private logger exists | None | No | Deferred |
| `electron.showOpenDialog` | Throws `UnsupportedInBrowserError` | Rejects with typed `NOT_IMPLEMENTED` (SAF picker deferred) | None (SAF later) | No | Deferred |
| `files.pathKind` | Throws `UnsupportedInBrowserError` | Rejects with typed `NOT_IMPLEMENTED` (no raw FS access) | None | No | Deferred |
| `electron.getPathForFile` | Throws `UnsupportedInBrowserError` | Rejects with typed `UNSUPPORTED_ON_PLATFORM` | N/A | No | No (WebView) |
| `electron.getGPUFeatureStatus` | Throws `UnsupportedInBrowserError` | Rejects with typed `UNSUPPORTED_ON_PLATFORM` | N/A | No | No (Desktop) |
| `paths.legacyMarketPath` | Throws `UnsupportedInBrowserError` | Rejects with typed `UNSUPPORTED_ON_PLATFORM` | N/A | No | No (Desktop) |
| `butlerd.rcall` | Throws `ButlerUnavailableError` | Rejects with typed `BUTLER_UNAVAILABLE` (Phase 3B/3C) | N/A | Yes | No |
| `butlerd.createRequest` | Browser-safe `@itchio/butlerd/lib/support` | Same JS import | None | No | Yes |
| OAuth / Downloads / APK Install | Not implemented | Deferred to Phases 4+ | Deferred | Yes (except OAuth launch) | Deferred |

- **Lifecycle & Threading Strategy**:
  - Background work (`getUserCacheSize`, `sysinfoReport`, `getPlatformInfo`) executes on a dedicated daemon single-thread executor owned by the plugin, never blocking the Android main thread.
  - `openExternalUrl` validates the URI first, then dispatches `startActivity` safely on the main thread with an `Activity` availability check and `ActivityNotFoundException` handling.
  - `handleOnDestroy` cleanly shuts down the executor to prevent leaks across activity recreation.
- **Verification Scope**:
  - Run web TypeScript check, production web build, bundle audit (confirming zero Electron/Node/unresolved externals), existing unit tests, desktop Electron TypeScript check & build, Capacitor sync & doctor, and plugin registration check.
  - Report local Gradle/APK compilation honestly as blocked (no JDK 21 / Android SDK in this container); update docs so contributors know exactly which methods are implemented, deferred, or unsupported and how to verify in Android CI or Android Studio.
