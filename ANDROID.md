# Android Shell (Phase 2 — Capacitor 8)

This project wraps the standalone browser build of the original itch.io React + Redux renderer (`dist/web`) inside a Capacitor 8.x Android shell. The desktop Electron application (`npm run start` / `npm run compile`) remains unchanged.

> **Current Scope (Phase 3A):** Android shell + native bridge foundation (`ItchNativeBridgePlugin.kt`, registered in `MainActivity.java`). Implements only safe device/OS info, app-private `cacheDir` size, and validated `http`/`https` external URL opening. No Butler daemon, OAuth sign-in, downloads, APK installation, SAF picker, app log reader, native browser overlay, or HTML5 game launcher are implemented yet. See [`NATIVE_BRIDGE.md`](./NATIVE_BRIDGE.md) for the full contract and capability matrix.

## Identity & Toolchain

| Setting | Value |
|---|---|
| Application ID | `io.itch.unofficial.app` |
| Display Name | `itch (Unofficial)` |
| Capacitor | `8.7.2` (`core`, `android`, `cli`), `status-bar` `8.0.5`, `splash-screen` `8.0.3` |
| Android SDK | `minSdkVersion 24`, `compileSdkVersion 36`, `targetSdkVersion 36` |
| JDK | `21` (Temurin recommended) |
| Android Gradle Plugin | `8.13.0` |
| Gradle Wrapper | `8.14.3` |
| Android Studio | `2025.2.1+` |
| Node.js | `22+` |
| JS Package Manager | Bun `1.4.5` (`bun.lock` is the sole lockfile) |
| System Chrome | `#141414` splash, status bar, and navigation bar with light icons |
| Permissions (Phase 2) | `INTERNET`, `ACCESS_NETWORK_STATE` |

## Browser Dev Server vs. Android APK

- **Browser dev server (`npm run dev` or `npm run dev:web` / `bun run dev:web`):**
  - Serves `dist/web` on `http://0.0.0.0:3000` with esbuild watch mode.
  - Built in **development** mode: the `?scene=hub` flag is enabled for visual inspection of `HubScene` with real empty/signed-out states.
  - Capacitor native plugins (`StatusBar`, `SplashScreen`) automatically no-op in regular desktop browsers.
- **Android APK (`bun run android:apk:debug` or GitHub Actions):**
  - Runs `compile:web` (**production** mode, where `?scene=hub` is stripped), runs `check:web -- --prod`, executes `cap sync android`, and compiles `android/app/build/outputs/apk/debug/app-debug.apk`.
  - Static assets are embedded locally inside the APK and served from `https://localhost/`.
- **Desktop Electron (unchanged):**
  - `npm run start` launches Electron via `develop.mjs`.
  - `npm run compile` builds `dist/main` and `dist/renderer`.

## Local Setup & Commands

```bash
# 1. Install dependencies (preserve bun.lock — do not generate package-lock.json)
bun install --frozen-lockfile

# 2. Type-check, build production web bundle, audit, and sync to android/
bun run ts-check:web
bun run android:sync

# 3. Inspect Capacitor Android environment
bun run android:doctor

# 4. Open in Android Studio (2025.2.1+ with JDK 21 & API 36 SDK)
bun run android:open

# 5. Build debug APK from CLI (requires JDK 21 + ANDROID_HOME/ANDROID_SDK_ROOT)
bun run android:apk:debug
```

On Windows/macOS/Linux, you can also run Gradle directly after `bun run android:sync`:

```bash
cd android
./gradlew assembleDebug
```

The debug APK is written to:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

To install onto a connected device or emulator:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## GitHub Actions CI Build

The workflow `.github/workflows/android-debug.yml` builds and uploads the debug APK on `ubuntu-latest`:

1. Pins Node `22`, Bun `1.4.5`, JDK `21` (Temurin), and Android SDK API `36`.
2. Installs dependencies with `bun install --frozen-lockfile`.
3. Runs `bun run ts-check:web`, `bun run android:sync`, and `bun run android:doctor`.
4. Executes `./gradlew assembleDebug --no-daemon` inside `android/`.
5. Uploads artifact `itch-unofficial-android-debug` (`android/app/build/outputs/apk/debug/app-debug.apk`).

Trigger it manually anytime from the repository's **Actions → android-debug → Run workflow** button, or automatically on push/PR.

## Notes on Phase Boundaries

- Do **not** raise `targetSdkVersion` beyond `36` while on Capacitor 8.
- Do **not** commit a second `package-lock.json`; keep `bun.lock` as the single lockfile.
- Android 15/16 (API 35/36) enforces edge-to-edge display. `MainActivity.java` sets the `#141414` decor background and uses `WindowInsetsControllerCompat` (`setAppearanceLightStatusBars(false)` / `setAppearanceLightNavigationBars(false)`) so system bar icons stay light across API 24–36.
- `android/app/src/main/res/` icons and `#141414` splash drawables were generated from `release/images/itch-icons/icon1024.png`.
