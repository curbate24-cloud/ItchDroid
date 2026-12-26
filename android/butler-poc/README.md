# Butler Android ARM64 Proof of Concept (Isolated)

This directory is an **isolated Phase 3B feasibility proof of concept** for running the official [`itchio/butler`](https://github.com/itchio/butler) daemon (pinned commit `92d7dd6`) on Android `arm64-v8a`.

Nothing in this directory is wired into `android/app/`, `src/web/`, `src/renderer/`, or the Electron desktop app.

## Files

- `build-butler-arm64.sh` — Reproducible NDK + Go cross-compilation script producing `build/jniLibs/arm64-v8a/libbutler.so` with `16 KB` ELF page-size alignment (`-z,max-page-size=16384`), ELF dynamic-library inspection, and glibc-linkage guard.
- `patches/0001-android-getapppath.patch` — Optional minimal patch preventing `butlerd/getapppath_others.go` from panicking on `GOOS=android` (bypassed when `--dbpath` is always passed explicitly).
- `smoke-test-stdio.py` — Host/ADB-shell JSON-RPC 2.0 smoke test implementing Butler's newline-delimited `rwctransport` framing. Runs two full lifecycles (`first-boot` and `restart`): `Version.Get` → `Profile.List` → `System.StatFS` → `Meta.Shutdown` (expects exit code `0`).
- `harness/ButlerPocRunner.kt` — Isolated Kotlin runner demonstrating how an Android app launches `applicationInfo.nativeLibraryDir/libbutler.so` with `ProcessBuilder`, sets `HOME`/`XDG_CONFIG_HOME`/`XDG_CONFIG_PATH`/`TMPDIR` to app-private directories, and runs two complete stdio RPC lifecycles.
- `harness/AndroidManifest.snippet.xml` — Reference manifest attribute (`android:extractNativeLibs="true"`).

## Prerequisites

- Go `1.26.x` (official `butler` `go.mod` specifies `go 1.26.0` / `toolchain go1.26.12`)
- Android NDK (r27 or newer recommended for `16 KB` page-size alignment)
- An Android `arm64-v8a` physical device or ARM64 emulator (API 24+)

## 1. Cross-compile `libbutler.so`

```bash
export ANDROID_NDK_HOME=/path/to/android/ndk/27.x.xxxxxxx
bash android/butler-poc/build-butler-arm64.sh
```

To test with the optional `getapppath_others.go` patch:

```bash
bash android/butler-poc/build-butler-arm64.sh --apply-android-patch
```

Output: `android/butler-poc/build/jniLibs/arm64-v8a/libbutler.so` (+ `.sha256`).

## 2. Verify on an Android `arm64-v8a` device

### Quick `adb shell` test (note: shell UID differs from app sandbox!)

```bash
adb push android/butler-poc/build/jniLibs/arm64-v8a/libbutler.so /data/local/tmp/libbutler.so
adb shell chmod 755 /data/local/tmp/libbutler.so
adb shell /data/local/tmp/libbutler.so version
```

> **Important:** Passing in `/data/local/tmp` as `shell` does **not** prove app-sandbox SELinux compatibility. You must also run inside a real `untrusted_app` context (step 3).

### Real app-sandbox test (required for GO decision)

1. Package `libbutler.so` into a disposable test Android app's `src/main/jniLibs/arm64-v8a/libbutler.so` with `android:extractNativeLibs="true"`.
2. Add `harness/ButlerPocRunner.kt` and call `ButlerPocRunner(context).runTwoCycles()` from a background thread (or instrumented test).
3. Confirm both `first-boot` and `restart` return:
   - non-empty `version` / `versionString` from `Version.Get`
   - `profileCount == 0` from `Profile.List` (real empty SQLite query via `crawshaw.io/sqlite` CGO)
   - `totalBytes > 0` from `System.StatFS`
   - `exitCode == 0` after `Meta.Shutdown`
   - no SELinux `avc: denied` fatal crashes in `adb logcat | grep -iE "avc|butler"`

## Current Verification Status

In the AI Studio build container (`go`, JDK `21`, Android SDK/NDK, and Gradle are absent):

- Static source audit of official `itchio/butler` commit `92d7dd6`: **DONE**
- Shell/Python syntax checks: **Run locally**
- Cross-compilation (`GOOS=android GOARCH=arm64 CGO_ENABLED=1`): **PENDING CI (`.github/workflows/butler-arm64-poc.yml`)**
- Actual Android `arm64-v8a` app-sandbox runtime verification: **NOT YET RUN**
