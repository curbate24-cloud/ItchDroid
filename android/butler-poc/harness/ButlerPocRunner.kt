package io.itch.unofficial.butlerpoc

import android.content.Context
import android.os.Process
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Isolated Phase 3B POC runner — NOT wired into MainActivity or the React renderer.
 *
 * Launches official itchio/butler packaged at:
 *   applicationInfo.nativeLibraryDir + "/libbutler.so"
 * (requires android:extractNativeLibs="true" on Android 10+ so the binary lives
 * in an executable app-private native library directory rather than filesDir).
 *
 * Communicates over Butler's stdio JSON-RPC 2.0 transport (newline-delimited JSON).
 */
class ButlerPocRunner(private val context: Context) {

    data class CycleResult(
        val version: String,
        val versionString: String,
        val profileCount: Int,
        val totalBytes: Long,
        val freeBytes: Long,
        val exitCode: Int,
        val stderrTail: List<String>,
    )

    private val nextId = AtomicInteger(1)

    fun binaryFile(): File = File(context.applicationInfo.nativeLibraryDir, "libbutler.so")

    fun runTwoCycles(useMemoryDb: Boolean = false): Pair<CycleResult, CycleResult> {
        val first = runSingleCycle(useMemoryDb)
        val second = runSingleCycle(useMemoryDb)
        return first to second
    }

    fun runSingleCycle(useMemoryDb: Boolean = false): CycleResult {
        val binary = binaryFile()
        require(binary.isFile && binary.canExecute()) {
            "Expected executable libbutler.so at ${binary.absolutePath} " +
                "(verify extractNativeLibs=\"true\" and arm64-v8a ABI packaging)."
        }

        val butlerRoot = File(context.filesDir, "butler-poc").apply { mkdirs() }
        val configDir = File(butlerRoot, ".config/itch").apply { mkdirs() }
        val tmpDir = File(context.cacheDir, "butler-poc-tmp").apply { mkdirs() }
        val dbDir = File(butlerRoot, "db").apply { mkdirs() }
        val dbPath = if (useMemoryDb) {
            "file::memory:?cache=shared"
        } else {
            File(dbDir, "butler.db").absolutePath
        }

        val args = listOf(
            binary.absolutePath,
            "daemon",
            "--json",
            "--transport", "stdio",
            "--low-power",
            "--dbpath", dbPath,
            "--destiny-pid", Process.myPid().toString(),
        )

        val pb = ProcessBuilder(args).apply {
            directory(butlerRoot)
            environment()["HOME"] = butlerRoot.absolutePath
            environment()["XDG_CONFIG_HOME"] = File(butlerRoot, ".config").absolutePath
            environment()["XDG_CONFIG_PATH"] = configDir.absolutePath
            environment()["TMPDIR"] = tmpDir.absolutePath
        }

        val process = pb.start()
        val stderrLines = mutableListOf<String>()
        val stderrThread = Thread {
            BufferedReader(InputStreamReader(process.errorStream, Charsets.UTF_8)).useLines { lines ->
                lines.forEach { line ->
                    synchronized(stderrLines) {
                        if (stderrLines.size >= 50) stderrLines.removeAt(0)
                        stderrLines.add(line)
                    }
                }
            }
        }.apply {
            isDaemon = true
            name = "butler-poc-stderr"
            start()
        }

        try {
            val writer = BufferedWriter(OutputStreamWriter(process.outputStream, Charsets.UTF_8))
            val reader = BufferedReader(InputStreamReader(process.inputStream, Charsets.UTF_8))

            val versionRes = call(writer, reader, "Version.Get", JSONObject())
            val version = versionRes.optString("version")
            val versionString = versionRes.optString("versionString")
            check(version.isNotEmpty()) { "Version.Get returned empty version" }

            val profileRes = call(writer, reader, "Profile.List", JSONObject())
            val profiles = profileRes.optJSONArray("profiles")
            val profileCount = profiles?.length() ?: 0

            val statfsRes = call(
                writer,
                reader,
                "System.StatFS",
                JSONObject().put("path", butlerRoot.absolutePath),
            )
            val totalBytes = statfsRes.optLong("totalSize", 0L)
            val freeBytes = statfsRes.optLong("freeSize", 0L)
            check(totalBytes > 0L) { "System.StatFS returned non-positive totalSize: $totalBytes" }

            call(writer, reader, "Meta.Shutdown", JSONObject())
            val exited = process.waitFor(10, TimeUnit.SECONDS)
            if (!exited) {
                process.destroyForcibly()
                error("Timed out waiting for Butler daemon to exit after Meta.Shutdown")
            }
            stderrThread.join(2000)

            val exitCode = process.exitValue()
            check(exitCode == 0) {
                "Butler exited with non-zero code $exitCode. stderr=$stderrLines"
            }

            return CycleResult(
                version = version,
                versionString = versionString,
                profileCount = profileCount,
                totalBytes = totalBytes,
                freeBytes = freeBytes,
                exitCode = exitCode,
                stderrTail = synchronized(stderrLines) { stderrLines.toList() },
            )
        } finally {
            if (process.isAlive) {
                process.destroyForcibly()
            }
        }
    }

    private fun call(
        writer: BufferedWriter,
        reader: BufferedReader,
        method: String,
        params: JSONObject,
    ): JSONObject {
        val id = nextId.getAndIncrement()
        val request = JSONObject()
            .put("jsonrpc", "2.0")
            .put("id", id)
            .put("method", method)
            .put("params", params)

        writer.write(request.toString())
        writer.write("\n")
        writer.flush()

        while (true) {
            val line = reader.readLine()
                ?: error("Unexpected EOF from Butler stdout waiting for $method")
            val msg = JSONObject(line)
            if (msg.optInt("id", -1) == id && (msg.has("result") || msg.has("error"))) {
                if (msg.has("error")) {
                    error("JSON-RPC error from $method: ${msg.getJSONObject("error")}")
                }
                return msg.getJSONObject("result")
            }
        }
    }
}
