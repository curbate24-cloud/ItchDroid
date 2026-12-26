#!/usr/bin/env bash
set -euo pipefail

# Isolated Phase 3B POC: cross-compile official itchio/butler for Android arm64-v8a.
# Output is packaged as libbutler.so so Android extracts it to nativeLibraryDir
# when android:extractNativeLibs="true" (required for Android 10+ W^X / SELinux).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUTLER_REPO="${BUTLER_REPO:-https://github.com/itchio/butler.git}"
BUTLER_REF="${BUTLER_REF:-92d7dd6}"
API_LEVEL="${ANDROID_API_LEVEL:-24}"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/build/jniLibs/arm64-v8a}"
WORK_DIR="${WORK_DIR:-${SCRIPT_DIR}/build/src-butler}"
APPLY_PATCH=0

for arg in "$@"; do
  case "$arg" in
    --apply-android-patch)
      APPLY_PATCH=1
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      echo "Usage: $0 [--apply-android-patch]" >&2
      exit 2
      ;;
  esac
done

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "ERROR: Missing required tool: $1" >&2
    exit 1
  fi
}

require_cmd go
require_cmd git

NDK_HOME="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
if [[ -z "$NDK_HOME" ]]; then
  if [[ -n "${ANDROID_HOME:-}" && -d "${ANDROID_HOME}/ndk" ]]; then
    NDK_HOME="$(find "${ANDROID_HOME}/ndk" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
  elif [[ -n "${ANDROID_SDK_ROOT:-}" && -d "${ANDROID_SDK_ROOT}/ndk" ]]; then
    NDK_HOME="$(find "${ANDROID_SDK_ROOT}/ndk" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
  fi
fi

if [[ -z "$NDK_HOME" || ! -d "$NDK_HOME" ]]; then
  echo "ERROR: Android NDK not found. Set ANDROID_NDK_HOME or ANDROID_NDK_ROOT." >&2
  exit 1
fi

HOST_OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
HOST_ARCH="$(uname -m)"
case "${HOST_OS}-${HOST_ARCH}" in
  linux-x86_64)  NDK_HOST="linux-x86_64" ;;
  darwin-x86_64|darwin-arm64) NDK_HOST="darwin-x86_64" ;;
  *)
    echo "ERROR: Unsupported host platform for NDK prebuilt detection: ${HOST_OS}-${HOST_ARCH}" >&2
    exit 1
    ;;
esac

TOOLCHAIN_BIN="${NDK_HOME}/toolchains/llvm/prebuilt/${NDK_HOST}/bin"
CC_BIN="${TOOLCHAIN_BIN}/aarch64-linux-android${API_LEVEL}-clang"
CXX_BIN="${TOOLCHAIN_BIN}/aarch64-linux-android${API_LEVEL}-clang++"

if [[ ! -x "$CC_BIN" ]]; then
  echo "ERROR: NDK compiler not found or not executable: $CC_BIN" >&2
  exit 1
fi

echo "==> Go toolchain: $(go version)"
echo "==> Android NDK:  ${NDK_HOME}"
echo "==> API level:    ${API_LEVEL}"
echo "==> Compiler:     ${CC_BIN}"
echo "==> Butler ref:   ${BUTLER_REF}"

if [[ ! -d "${WORK_DIR}/.git" ]]; then
  mkdir -p "$(dirname "$WORK_DIR")"
  git clone --depth 1 "$BUTLER_REPO" "$WORK_DIR"
fi

pushd "$WORK_DIR" >/dev/null
CURRENT_HEAD="$(git rev-parse --short HEAD)"
if [[ "$CURRENT_HEAD" != "${BUTLER_REF:0:7}" ]]; then
  git fetch --depth 1 origin "$BUTLER_REF"
  git checkout --detach "$BUTLER_REF"
fi
FULL_COMMIT="$(git rev-parse HEAD)"

if [[ "$APPLY_PATCH" -eq 1 ]]; then
  PATCH_FILE="${SCRIPT_DIR}/patches/0001-android-getapppath.patch"
  echo "==> Applying minimal Android patch: ${PATCH_FILE}"
  if git apply --check "$PATCH_FILE" 2>/dev/null; then
    git apply "$PATCH_FILE"
  else
    echo "NOTE: Patch already applied or does not apply cleanly; checking reverse..."
    git apply --reverse --check "$PATCH_FILE"
  fi
fi

mkdir -p "$OUT_DIR"
OUT_BIN="${OUT_DIR}/libbutler.so"

BUILT_AT="$(date -u +%s)"
VERSION_TAG="poc-android-${FULL_COMMIT:0:7}"
BI_PKG="github.com/itchio/butler/buildinfo"
GO_LDFLAGS="-X ${BI_PKG}.Version=${VERSION_TAG} -X ${BI_PKG}.BuiltAt=${BUILT_AT} -X ${BI_PKG}.Commit=${FULL_COMMIT} -w -s"

# -z,max-page-size=16384 ensures 16 KB ELF LOAD segment alignment required on Android 15+.
# -extldflags also passes the flag when Go invokes the external NDK linker.
echo "==> Building ${OUT_BIN} (GOOS=android GOARCH=arm64 CGO_ENABLED=1)"
GOOS=android \
GOARCH=arm64 \
CGO_ENABLED=1 \
CC="$CC_BIN" \
CXX="$CXX_BIN" \
CGO_LDFLAGS="-Wl,-z,max-page-size=16384" \
go build -trimpath -v \
  -ldflags "${GO_LDFLAGS} -extldflags=-Wl,-z,max-page-size=16384" \
  -o "$OUT_BIN" \
  .

popd >/dev/null

echo "==> Build succeeded: ${OUT_BIN}"
ls -lh "$OUT_BIN"

if command -v file >/dev/null 2>&1; then
  echo "==> file:"
  file "$OUT_BIN"
fi

READELF_BIN=""
if [[ -x "${TOOLCHAIN_BIN}/llvm-readelf" ]]; then
  READELF_BIN="${TOOLCHAIN_BIN}/llvm-readelf"
elif command -v readelf >/dev/null 2>&1; then
  READELF_BIN="readelf"
fi

if [[ -n "$READELF_BIN" ]]; then
  echo "==> ELF dynamic NEEDED libraries:"
  "$READELF_BIN" -d "$OUT_BIN" | grep -E "NEEDED|SONAME|FLAGS" || true
  echo "==> ELF LOAD segment alignments:"
  "$READELF_BIN" -lW "$OUT_BIN" | grep -E "Type|LOAD" || true
  echo "==> Checking for accidental glibc linkage:"
  if "$READELF_BIN" -d "$OUT_BIN" | grep -qE "libc\.so\.6|ld-linux"; then
    echo "ERROR: Binary unexpectedly links against glibc!" >&2
    exit 1
  fi
  echo "OK: No glibc linkage detected."
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$OUT_BIN" > "${OUT_BIN}.sha256"
  cat "${OUT_BIN}.sha256"
fi
