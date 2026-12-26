#!/usr/bin/env python3
"""
Isolated Phase 3B smoke test for the official itch.io Butler daemon over stdio JSON-RPC 2.0.

Uses Butler's exact rwctransport framing (newline-delimited JSON on stdin/stdout,
with Butler redirecting Go logs and os.Stdout to stderr when --transport stdio is used).

Runs two consecutive full daemon lifecycles to verify clean startup, real RPCs,
graceful Meta.Shutdown, exit code 0, and clean restart:
  1. Version.Get       -> verifies real buildinfo version / versionString
  2. Profile.List      -> verifies real SQLite/CGO query on an empty DB (no fake data)
  3. System.StatFS     -> verifies real Android/Unix statfs syscall on target directory
  4. Meta.Shutdown     -> verifies graceful shutdown and exit code 0
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
import threading
import time


class ButlerStdioClient:
    def __init__(self, binary: str, db_path: str, home_dir: str, extra_env: dict[str, str]):
        self.binary = binary
        self.db_path = db_path
        self.home_dir = home_dir
        self.extra_env = extra_env
        self.proc: subprocess.Popen[str] | None = None
        self.stderr_lines: list[str] = []
        self._stderr_thread: threading.Thread | None = None
        self._next_id = 1

    def start(self) -> None:
        env = os.environ.copy()
        env["HOME"] = self.home_dir
        env["XDG_CONFIG_HOME"] = os.path.join(self.home_dir, ".config")
        env["XDG_CONFIG_PATH"] = os.path.join(self.home_dir, ".config", "itch")
        env["TMPDIR"] = os.path.join(self.home_dir, "tmp")
        env.update(self.extra_env)

        os.makedirs(env["XDG_CONFIG_PATH"], exist_ok=True)
        os.makedirs(env["TMPDIR"], exist_ok=True)

        cmd = [
            self.binary,
            "daemon",
            "--json",
            "--transport", "stdio",
            "--low-power",
            "--dbpath", self.db_path,
            "--destiny-pid", str(os.getpid()),
        ]
        self.proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
            env=env,
        )

        def drain_stderr() -> None:
            assert self.proc is not None and self.proc.stderr is not None
            for line in self.proc.stderr:
                line = line.rstrip("\n")
                self.stderr_lines.append(line)
                print(f"[butler stderr] {line}", file=sys.stderr)

        self._stderr_thread = threading.Thread(target=drain_stderr, daemon=True)
        self._stderr_thread.start()

    def call(self, method: str, params: dict | None = None, timeout_sec: float = 15.0) -> dict:
        if self.proc is None or self.proc.stdin is None or self.proc.stdout is None:
            raise RuntimeError("Butler process is not running")

        req_id = self._next_id
        self._next_id += 1
        payload = {
            "jsonrpc": "2.0",
            "id": req_id,
            "method": method,
            "params": params if params is not None else {},
        }
        line = json.dumps(payload, separators=(",", ":"))
        self.proc.stdin.write(line + "\n")
        self.proc.stdin.flush()

        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(
                    f"Butler exited prematurely with code {self.proc.returncode} while waiting for {method}"
                )
            resp_line = self.proc.stdout.readline()
            if not resp_line:
                raise RuntimeError(f"EOF from Butler stdout while waiting for {method}")
            msg = json.loads(resp_line)
            if msg.get("id") == req_id and ("result" in msg or "error" in msg):
                if "error" in msg:
                    raise RuntimeError(f"JSON-RPC error from {method}: {msg['error']}")
                return msg["result"]
            # Log server notifications (e.g. Log) without confusing them with responses.
            if "method" in msg:
                print(f"[butler notify] {msg['method']}: {msg.get('params')}", file=sys.stderr)

        raise TimeoutError(f"Timed out waiting for response to {method}")

    def wait_exit(self, timeout_sec: float = 10.0) -> int:
        if self.proc is None:
            raise RuntimeError("Butler process was never started")
        try:
            code = self.proc.wait(timeout=timeout_sec)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait(timeout=5.0)
            raise
        if self._stderr_thread is not None:
            self._stderr_thread.join(timeout=2.0)
        return code


def run_cycle(cycle_name: str, binary: str, db_path: str, home_dir: str, statfs_path: str) -> dict:
    print(f"\n=== Cycle: {cycle_name} ===")
    client = ButlerStdioClient(binary, db_path, home_dir, {})
    client.start()

    version = client.call("Version.Get", {})
    if not version.get("version"):
        raise AssertionError(f"Version.Get returned empty version: {version}")
    print(f"Version.Get => {version}")

    profiles = client.call("Profile.List", {})
    if profiles.get("profiles") not in (None, []):
        raise AssertionError(f"Expected empty profiles on fresh DB, got: {profiles}")
    print(f"Profile.List => {profiles}")

    statfs = client.call("System.StatFS", {"path": statfs_path})
    if statfs.get("totalSize", 0) <= 0:
        raise AssertionError(f"Expected positive totalSize from System.StatFS, got: {statfs}")
    print(f"System.StatFS => {statfs}")

    client.call("Meta.Shutdown", {})
    exit_code = client.wait_exit(timeout_sec=10.0)
    if exit_code != 0:
        raise AssertionError(f"Expected clean exit code 0 after Meta.Shutdown, got {exit_code}")
    print(f"Meta.Shutdown => exit code {exit_code}")

    return {
        "cycle": cycle_name,
        "version": version,
        "profiles": profiles,
        "statfs": statfs,
        "exitCode": exit_code,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Smoke-test official Butler stdio daemon")
    parser.add_argument("--binary", required=True, help="Path to libbutler.so / butler executable")
    parser.add_argument("--workdir", default="", help="App-private writable directory for DB & HOME")
    parser.add_argument("--memory-db", action="store_true", help="Use file::memory:?cache=shared instead of a file DB")
    args = parser.parse_args()

    binary = os.path.abspath(args.binary)
    if not os.path.isfile(binary):
        print(f"ERROR: Binary not found: {binary}", file=sys.stderr)
        return 1

    if args.workdir:
        os.makedirs(args.workdir, exist_ok=True)
        workdir = os.path.abspath(args.workdir)
        cleanup = None
    else:
        cleanup = tempfile.TemporaryDirectory(prefix="butler-poc-")
        workdir = cleanup.name

    try:
        db_path = "file::memory:?cache=shared" if args.memory_db else os.path.join(workdir, "db", "butler.db")
        if not args.memory_db:
            os.makedirs(os.path.dirname(db_path), exist_ok=True)

        results = [
            run_cycle("first-boot", binary, db_path, workdir, workdir),
            run_cycle("restart", binary, db_path, workdir, workdir),
        ]
        print("\n=== PASS: Both daemon lifecycles succeeded ===")
        print(json.dumps(results, indent=2))
        return 0
    finally:
        if cleanup is not None:
            cleanup.cleanup()


if __name__ == "__main__":
    raise SystemExit(main())
