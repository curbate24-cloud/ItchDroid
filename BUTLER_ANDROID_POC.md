# Phase 3B — Official Butler Android ARM64 Feasibility Report

- **Upstream source inspected:** `https://github.com/itchio/butler` at commit `92d7dd6` (`go 1.26.0`, `toolchain go1.26.12`)
- **Scope:** Read-only upstream feasibility audit + isolated POC in `android/butler-poc/` + CI workflow `.github/workflows/butler-arm64-poc.yml`.
- **Main app impact:** Zero changes to `src/renderer/`, `src/web/`, `src/main/`, `src/common/`, `android/app/`, or Electron. No fake Butler responses or mock daemon were added.

---

## 1. Execution Approach Comparison

| Approach | How It Works | Pros | Cons / Risks | Verdict |
|---|---|---|---|---|
| **A. Packaged executable (`jniLibs/arm64-v8a/libbutler.so`) + `stdio` (recommended)** | Cross-compile `GOOS=android GOARCH=arm64 CGO_ENABLED=1` ELF binary named `libbutler.so`, ship with `android:extractNativeLibs="true"`, launch from `applicationInfo.nativeLibraryDir/libbutler.so` via `ProcessBuilder` with `--transport stdio --low-power`. | Process isolation (Go panics, SQLite state, and `os.Exit` calls cannot kill the Android JVM/WebView). Reuses Butler's real upstream `daemon --transport stdio` protocol with no auth token exposure over localhost TCP. Clean stop (`Meta.Shutdown`) and restart. No APK runtime W^X violation because `nativeLibraryDir` is executable by `untrusted_app`. | Must ship updated `libbutler.so` via APK updates (cannot self-update via Broth). Must enforce `16 KB` ELF `LOAD` alignment for Android 15+. Slightly larger APK size. Requires Android `ForegroundService` for long-running downloads when backgrounded. | **Recommended POC & primary path** |
| **A2. Packaged executable + loopback TCP (`127.0.0.1:0`)** | Same binary packaging as A, using `--transport tcp` + `butlerd/listen-notification` secret + `Meta.Authenticate`. | Matches desktop Electron flow closely; supports `--keep-alive` multi-connection reconnects after Activity recreation. | Localhost port is reachable by other local apps if secret leaks (mitigated by `Meta.Authenticate`, but adds attack surface). More moving parts than `stdio` pipes. | **Viable fallback** if multi-client reconnects are needed later |
| **B. Go shared library (`-buildmode=c-shared`) + JNI** | Compile Butler as a JNI-loaded `.so` inside the app process and call exported C functions from Kotlin. | Avoids `ProcessBuilder` child process spawn. | **Critical hazard:** Butler calls `os.Exit` directly in production paths (`cmd/daemon/daemon.go:52`, `cmd/daemon/tiedestiny_others.go:18,23,30`, `butlerd/tls.go:118`, `comm.Dief`), which terminates the entire Android host process. Go runtime signal handlers and `crawshaw.io/sqlite` share address space with ART/WebView. Requires significant upstream refactoring. | **Not recommended** |
| **C. `gomobile bind` Android AAR** | Generate Java/Kotlin bindings from a Go library package. | Ergonomic Kotlin API if the Go codebase is designed as a library. | Butler is a CLI/daemon (`package main`) built around `kingpin.v2`, `os.Exit`, `import "C"` (`main.go:34`), and `crawshaw.io/sqlite` CGO. `gomobile` restricts exported types, still shares the JVM process address space, and does not avoid the `os.Exit`/signal hazards of Approach B. | **Not recommended** |
| **D. Companion / remote server or pure-Kotlin rewrite** | Run Butler off-device or reimplement download/wharf/install/SQLite logic in Kotlin. | Avoids bundling Go/CGO on Android. | Remote server breaks offline/local-first expectations and adds hosting/auth security burden. Rewriting `wharf`, `boar`, `savior`, `hades`, `dash`, and `butlerd` abandons official Butler fidelity. | **Out of scope / rejected** |

---

## 2. Recommended Architecture

**Approach A: Packaged `jniLibs/arm64-v8a/libbutler.so` launched from `nativeLibraryDir` over `--transport stdio`.**

1. **Packaging:** Build official `itchio/butler` as an Android `arm64-v8a` bionic ELF (`GOOS=android GOARCH=arm64 CGO_ENABLED=1`, NDK `aarch64-linux-android24-clang`, `-Wl,-z,max-page-size=16384`). Package as `jniLibs/arm64-v8a/libbutler.so` with `android:extractNativeLibs="true"`. **Never** copy or download an executable into `filesDir` and `exec` it — Android 10+ (API 29+) enforces W^X / SELinux denying `app_data_file:execute`.
2. **Process Launch & Env:** Launch via `ProcessBuilder` with explicit:
   - `daemon --json --transport stdio --low-power --dbpath <filesDir>/butler/db/butler.db --destiny-pid <appPid>`
   - `HOME=<filesDir>/butler`
   - `XDG_CONFIG_HOME=<filesDir>/butler/.config`
   - `XDG_CONFIG_PATH=<filesDir>/butler/.config/itch`
   - `TMPDIR=<cacheDir>/butler-tmp`
   - Note: Butler already includes `--low-power` (`cmd/daemon/daemon.go:45`) for battery-powered devices.
3. **IPC Framing:** Newline-delimited JSON-RPC 2.0 on `stdin`/`stdout` (`butlerd/jsonrpc2/rwctransport.go`). Butler redirects `os.Stdout` and Go's logger to `os.Stderr` when `--transport stdio` is enabled (`cmd/daemon/daemon.go:68-70`), preventing log corruption of JSON-RPC messages.
4. **Lifecycle Management (for a future phase, not built here):** Host the child process in a dedicated Android `Service` (promoting to a `ForegroundService` with `dataSync` type only while active downloads/installs run), drain `stderr` continuously to avoid pipe deadlock, and handle `Meta.Shutdown` + crash-backoff restarts cleanly.
5. **Minimal Upstream Fix (later):** Add `"android"` to `butlerd/getapppath_others.go:19` (`case "linux", "android":`) so `GuessDBPath` cannot panic even if called without `--dbpath` (see optional patch in `android/butler-poc/patches/0001-android-getapppath.patch`).

---

## 3. Exact Files Added or Changed

### Added (isolated POC only)
- `android/butler-poc/build-butler-arm64.sh`
- `android/butler-poc/patches/0001-android-getapppath.patch`
- `android/butler-poc/smoke-test-stdio.py`
- `android/butler-poc/harness/ButlerPocRunner.kt`
- `android/butler-poc/harness/AndroidManifest.snippet.xml`
- `android/butler-poc/README.md`
- `.github/workflows/butler-arm64-poc.yml`
- `BUTLER_ANDROID_POC.md`

### Modified
- **None.** Existing React renderer (`src/renderer/`, `src/web/`), Electron (`src/main/`, `src/common/`), `android/app/`, `package.json`, `bun.lock`, and `.github/workflows/android-debug.yml` are untouched.

---

## 4. Build & Verification Commands

### Cross-compile in CI (recommended)
Trigger `.github/workflows/butler-arm64-poc.yml` via GitHub Actions `workflow_dispatch` (defaults to unmodified upstream commit `92d7dd6`).

### Cross-compile locally (requires Go `1.26.x` + Android NDK r27+)
```bash
export ANDROID_NDK_HOME=/path/to/android/ndk/27.2.12479018
bash android/butler-poc/build-butler-arm64.sh
```

With the optional `getapppath_others.go` patch:
```bash
bash android/butler-poc/build-butler-arm64.sh --apply-android-patch
```

### Smoke-test stdio protocol
```bash
python3 android/butler-poc/smoke-test-stdio.py --binary /path/to/libbutler.so
```

On an actual Android `arm64-v8a` device, run `ButlerPocRunner(context).runTwoCycles()` inside a disposable test app (`untrusted_app` SELinux domain) with `android:extractNativeLibs="true"` and check `adb logcat | grep -iE "avc|butler"`.

---

## 5. Test Results (Strictly Categorized)

| Stage | Status | Details |
|---|---|---|
| **Static upstream source audit (`itchio/butler` `92d7dd6`)** | **Completed** | Verified `go.mod` (`go 1.26.0` / `toolchain go1.26.12`), `import "C"` (`main.go:34`), `CGO_ENABLED=1` (`release/build.js:215`), `crawshaw.io/sqlite v0.3.2`, zero Android-specific code, `getapppath_others.go` panic on `GOOS=android`, fail-open `runlock/process_linux.go`, `stdio` JSON-RPC 2.0 transport (`rwctransport.go`, `daemon.go`), `Version.Get`, `Profile.List`, `System.StatFS`, and `Meta.Shutdown` contracts. |
| **POC script syntax validation** | **PASS (YAML skipped)** | `bash -n`, `python3 -m py_compile`, `smoke-test-stdio.py --help`, and `git apply --check` on `patches/0001-android-getapppath.patch` against `itchio/butler` `92d7dd6` all passed. Workflow YAML parsing was skipped because PyYAML is not installed in this container. |
| **Android ARM64 cross-compilation (`GOOS=android GOARCH=arm64 CGO_ENABLED=1`)** | **NOT RUN (blocked in container)** | Container lacks `go` (`1.26.x`), JDK `21`, Android SDK, Android NDK, and Gradle. Must be run via `.github/workflows/butler-arm64-poc.yml` or a local NDK workstation. Whether all transitive dependencies (`sevenzip-go`, `dmcunrar-go`, `crawshaw.io/sqlite`, `gofrs/flock`, `gops`, etc.) compile cleanly for `android/arm64` is **unverified until CI runs**. |
| **Android `arm64-v8a` runtime execution (`untrusted_app` sandbox)** | **NOT RUN** | Requires a physical `arm64-v8a` device or ARM64 emulator. `Version.Get`, `Profile.List`, `System.StatFS`, `Meta.Shutdown`, restart behavior, SQLite locking, and SELinux behavior have **not** been proven on Android yet. |

---

## 6. Known Limitations & Risks

1. **Zero Android support in upstream `itchio/butler`:** No `android` build tags or branches exist in upstream Go files (`grep -i android` returned 0 hits).
2. **`butlerd/getapppath_others.go` panic:** `getAppPath()` switches only on `"windows"` and `"linux"`, then calls `panic("unknown OS: android")`. Bypassed when `--dbpath` is always supplied (`butlerd/db.go:10`), fixed by the 1-line patch in `patches/0001-android-getapppath.patch`.
3. **CGO is mandatory:** `main.go:34` has `import "C"`, `release/build.js:215` sets `CGO_ENABLED=1`, and `crawshaw.io/sqlite v0.3.2` embeds C SQLite. Cross-compilation requires the Android NDK clang toolchain (pure-Go cross-compile will fail). Transitive archive libraries (`sevenzip-go`, `dmcunrar-go`) were not downloaded in this container and must be verified during the CI build.
4. **SELinux `/proc` restrictions:** `manager/runlock/process_linux.go` reads `/proc/<pid>/stat` and `/proc/sys/kernel/random/boot_id`. Android 10+ restricts `/proc/sys/kernel/random/boot_id` for untrusted apps. Currently `manager/runlock/runlock.go:96,131` **fails open** (`return err != nil || identity == rp.Identity`), so stale-PID-reuse protection degrades silently rather than crashing — still verify on real Android hardware.
5. **Direct `os.Exit` calls:** `cmd/daemon/daemon.go:52`, `cmd/daemon/tiedestiny_others.go:18,23,30`, and `butlerd/tls.go:118` call `os.Exit`. Acceptable in a child process (Approach A), fatal in-process (Approaches B/C).
6. **Android 14+ TLS root CAs (untested):** Go's `crypto/x509` behavior against Android 14+ Conscrypt APEX certs (`/apex/com.android.conscrypt/cacerts`) must be tested when HTTPS requests are exercised in a later phase (`github.com/certifi/gocertifi` is already an indirect dependency in Butler's `go.mod`, though unused by grep in `butler` root).
7. **Desktop-only helpers:** `cmd/elevate/elevate_linux.go` invokes `pkexec` (absent on Android); `mansion/versioncheck.go:15` forms channel `android-arm64` (does not exist on Broth, so Butler self-update cannot work and violates W^X anyway).
8. **`gops` diagnostic agent:** `cmd/daemon/daemon.go:88` starts `gops` on localhost; expected to be harmless if denied, but verify no fatal error or noise on Android.
9. **Android 15+ `16 KB` page size & ABI:** `build-butler-arm64.sh` sets `-Wl,-z,max-page-size=16384`; must verify actual `LOAD` segment alignment in CI via `llvm-readelf -lW`.

---

## 7. GO / NO-GO Recommendation

### **Verdict: CONDITIONAL GO — proceed to CI cross-compile & device runtime validation ONLY (NOT yet GO for full Phase 4 Butler integration).**

**Rationale:**
- **Why not NO-GO:** The upstream architecture strongly favors Approach A — `daemon --transport stdio --low-power` already exists, avoids localhost port exposure, isolates CGO/SQLite/`os.Exit` from ART, uses fail-open `runlock`, and has only one obvious `GOOS=android` panic (`getapppath_others.go`, bypassed by `--dbpath`).
- **Why not unconditional GO:** Neither `GOOS=android GOARCH=arm64 CGO_ENABLED=1` cross-compilation nor real Android `untrusted_app` execution has been run yet (Go `1.26`, Android NDK, JDK `21`, and an `arm64-v8a` runtime are absent in this container).
- **Gate to unlock full Butler integration (Phase 4):**
  1. Run `.github/workflows/butler-arm64-poc.yml` and confirm `libbutler.so` compiles cleanly, links only Android bionic libs (no glibc), and has `0x4000` (16 KB) `LOAD` alignment.
  2. Run `ButlerPocRunner.runTwoCycles()` inside an `untrusted_app` sandbox on a real `arm64-v8a` device/emulator and confirm `Version.Get`, `Profile.List`, `System.StatFS`, `Meta.Shutdown` (exit code `0`), and clean restart succeed without fatal SELinux denials.
