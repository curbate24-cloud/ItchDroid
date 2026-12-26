package io.itch.unofficial.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.nio.file.Files
import java.util.ArrayDeque
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Phase 3A Native Android Bridge Foundation.
 *
 * Implements only low-risk, non-sensitive capabilities using standard Android
 * APIs (no extra permissions, no shell execution, no unrestricted filesystem
 * access, no fake Butler or OAuth responses). All deferred or desktop-only
 * capabilities reject with a consistent serialized error payload:
 *   { code, capability, message }
 */
@CapacitorPlugin(name = "ItchNativeBridge")
class ItchNativeBridgePlugin : Plugin() {

    private companion object {
        const val CODE_NOT_IMPLEMENTED = "NOT_IMPLEMENTED"
        const val CODE_UNSUPPORTED = "UNSUPPORTED_ON_PLATFORM"
        const val CODE_BUTLER_UNAVAILABLE = "BUTLER_UNAVAILABLE"
        const val CODE_INVALID_URL = "INVALID_URL"
        const val CODE_NO_HANDLER = "NO_ACTIVITY_HANDLER"
        const val CODE_IO_ERROR = "IO_ERROR"

        const val MAX_URL_LENGTH = 2048
    }

    private val executor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "itch-native-bridge").apply {
            isDaemon = true
        }
    }

    @Volatile
    private var destroyed = false

    override fun handleOnDestroy() {
        destroyed = true
        executor.shutdownNow()
        super.handleOnDestroy()
    }

    private fun rejectTyped(
        call: PluginCall,
        code: String,
        capability: String,
        message: String
    ) {
        val data = JSObject().apply {
            put("code", code)
            put("capability", capability)
            put("message", message)
        }
        call.reject(message, code, data)
    }

    private fun runInBackground(call: PluginCall, capability: String, block: () -> Unit) {
        if (destroyed) {
            rejectTyped(
                call,
                CODE_IO_ERROR,
                capability,
                "Bridge plugin is shutting down."
            )
            return
        }
        try {
            executor.execute {
                if (destroyed) {
                    return@execute
                }
                try {
                    block()
                } catch (ex: Exception) {
                    rejectTyped(
                        call,
                        CODE_IO_ERROR,
                        capability,
                        ex.message ?: "Unexpected native error in $capability."
                    )
                }
            }
        } catch (_: RejectedExecutionException) {
            rejectTyped(
                call,
                CODE_IO_ERROR,
                capability,
                "Bridge plugin executor is unavailable."
            )
        }
    }

    private fun readAppVersionInfo(): Pair<String, Long> {
        val pm = context.packageManager
        val pkgName = context.packageName
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(pkgName, PackageManager.PackageInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(pkgName, 0)
        }
        val versionName = info.versionName ?: "0.0.0"
        val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toLong()
        }
        return versionName to versionCode
    }

    private fun primaryAbi(): String {
        val abis = Build.SUPPORTED_ABIS
        return if (abis != null && abis.isNotEmpty()) abis[0] else "unknown"
    }

    // -------------------------------------------------------------------------
    // IMPLEMENTED SAFE CAPABILITIES (No extra permissions, no PII)
    // -------------------------------------------------------------------------

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        val capabilities = JSObject().apply {
            put("getPlatformInfo", "implemented")
            put("sysinfoReport", "implemented")
            put("getUserCacheSize", "implemented")
            put("openExternalUrl", "implemented")
            put("readAppLog", "deferred")
            put("showOpenDialog", "deferred")
            put("pathKind", "deferred")
            put("butlerdCall", "deferred")
            put("getPathForFile", "unsupported")
            put("getGPUFeatureStatus", "unsupported")
            put("legacyMarketPath", "unsupported")
        }
        call.resolve(JSObject().put("capabilities", capabilities))
    }

    @PluginMethod
    fun getPlatformInfo(call: PluginCall) {
        runInBackground(call, "platform.getInfo") {
            val (versionName, versionCode) = readAppVersionInfo()
            val result = JSObject().apply {
                put("platform", "android")
                put("appVersion", versionName)
                put("versionCode", versionCode)
                put("sdkInt", Build.VERSION.SDK_INT)
                put("release", Build.VERSION.RELEASE ?: "")
                put("primaryAbi", primaryAbi())
            }
            call.resolve(result)
        }
    }

    @PluginMethod
    fun sysinfoReport(call: PluginCall) {
        runInBackground(call, "sysinfo.report") {
            // Minimal, non-sensitive hardware/OS fields only.
            // Intentionally omits serial numbers, Android ID, IMEI, and build fingerprint.
            val cpu = JSObject().apply {
                put("manufacturer", Build.MANUFACTURER ?: "unknown")
                put("brand", Build.MODEL ?: "unknown")
                put("vendor", Build.HARDWARE ?: "unknown")
                put("speed", 0)
                put("cores", Runtime.getRuntime().availableProcessors())
            }

            val osInfo = JSObject().apply {
                put("platform", "android")
                put("arch", primaryAbi())
                put("distro", "Android")
                put("release", Build.VERSION.RELEASE ?: "unknown")
                put("codename", Build.VERSION.CODENAME ?: "")
                put("logofile", "android")
            }

            val report = JSObject().apply {
                put("cpu", cpu)
                put(
                    "graphics",
                    "Graphics controller probing is not supported in the Android shell yet."
                )
                put("osInfo", osInfo)
            }

            call.resolve(report)
        }
    }

    @PluginMethod
    fun getUserCacheSize(call: PluginCall) {
        runInBackground(call, "electron.getUserCacheSize") {
            val cacheDir = context.cacheDir
            if (cacheDir == null || !cacheDir.exists()) {
                call.resolve(JSObject().put("bytes", 0L))
                return@runInBackground
            }

            val rootCanonical = cacheDir.canonicalFile
            var totalBytes = 0L
            val stack = ArrayDeque<File>()
            stack.push(rootCanonical)

            while (stack.isNotEmpty()) {
                if (Thread.currentThread().isInterrupted || destroyed) {
                    return@runInBackground
                }
                val current = stack.pop()
                val children = current.listFiles() ?: continue
                for (child in children) {
                    // Never traverse symlinks outside app-private cacheDir.
                    val isSymlink = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        Files.isSymbolicLink(child.toPath())
                    } else {
                        val parentCanonical = child.parentFile?.canonicalFile
                        child.canonicalFile.parentFile != parentCanonical
                    }
                    if (isSymlink) {
                        continue
                    }

                    val canonicalChild = child.canonicalFile
                    if (!canonicalChild.path.startsWith(rootCanonical.path + File.separator)) {
                        continue
                    }

                    if (canonicalChild.isDirectory) {
                        stack.push(canonicalChild)
                    } else if (canonicalChild.isFile) {
                        totalBytes += canonicalChild.length().coerceAtLeast(0L)
                    }
                }
            }

            call.resolve(JSObject().put("bytes", totalBytes))
        }
    }

    @PluginMethod
    fun openExternalUrl(call: PluginCall) {
        val rawUrl = call.getString("url")?.trim() ?: ""
        if (rawUrl.isEmpty() || rawUrl.length > MAX_URL_LENGTH) {
            rejectTyped(
                call,
                CODE_INVALID_URL,
                "actions.openInExternalBrowser",
                "Invalid external URL: URL is empty or exceeds maximum length."
            )
            return
        }

        if (rawUrl.any { it == '\r' || it == '\n' || it == '\u0000' }) {
            rejectTyped(
                call,
                CODE_INVALID_URL,
                "actions.openInExternalBrowser",
                "Invalid external URL: control characters are not allowed."
            )
            return
        }

        val uri = try {
            Uri.parse(rawUrl)
        } catch (_: Exception) {
            null
        }

        val scheme = uri?.scheme?.lowercase()
        val host = uri?.host
        if (uri == null || (scheme != "https" && scheme != "http") || host.isNullOrBlank()) {
            rejectTyped(
                call,
                CODE_INVALID_URL,
                "actions.openInExternalBrowser",
                "Rejected external URL: only absolute http:// and https:// URLs are allowed."
            )
            return
        }

        val currentActivity = activity
        if (currentActivity == null || currentActivity.isFinishing || currentActivity.isDestroyed) {
            rejectTyped(
                call,
                CODE_NO_HANDLER,
                "actions.openInExternalBrowser",
                "No active Android activity available to open external URL."
            )
            return
        }

        val normalizedUrl = uri.toString()
        currentActivity.runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                currentActivity.startActivity(intent)
                call.resolve(
                    JSObject()
                        .put("opened", true)
                        .put("url", normalizedUrl)
                )
            } catch (_: ActivityNotFoundException) {
                rejectTyped(
                    call,
                    CODE_NO_HANDLER,
                    "actions.openInExternalBrowser",
                    "No browser application is installed to open this URL."
                )
            } catch (ex: SecurityException) {
                rejectTyped(
                    call,
                    CODE_NO_HANDLER,
                    "actions.openInExternalBrowser",
                    ex.message ?: "Android denied launching external URL."
                )
            }
        }
    }

    // -------------------------------------------------------------------------
    // DEFERRED CAPABILITIES (Explicit typed rejections; no fake data)
    // -------------------------------------------------------------------------

    @PluginMethod
    fun readAppLog(call: PluginCall) {
        rejectTyped(
            call,
            CODE_NOT_IMPLEMENTED,
            "files.readAppLog",
            "App log reading is not implemented yet; awaiting rotating app-private logger with redaction."
        )
    }

    @PluginMethod
    fun showOpenDialog(call: PluginCall) {
        rejectTyped(
            call,
            CODE_NOT_IMPLEMENTED,
            "electron.showOpenDialog",
            "SAF file picker is deferred to a later Android phase."
        )
    }

    @PluginMethod
    fun pathKind(call: PluginCall) {
        rejectTyped(
            call,
            CODE_NOT_IMPLEMENTED,
            "files.pathKind",
            "Filesystem path inspection is deferred; unrestricted filesystem access is not exposed."
        )
    }

    @PluginMethod
    fun butlerdCall(call: PluginCall) {
        val method = call.getString("method")?.trim().orEmpty().ifEmpty { "unknown" }
        rejectTyped(
            call,
            CODE_BUTLER_UNAVAILABLE,
            "butlerd.$method",
            "Butler daemon is not connected; cannot call \"$method\" on Android yet (deferred past Phase 3A)."
        )
    }

    // -------------------------------------------------------------------------
    // DESKTOP / UNSUPPORTED PLATFORM CAPABILITIES
    // -------------------------------------------------------------------------

    @PluginMethod
    fun getPathForFile(call: PluginCall) {
        rejectTyped(
            call,
            CODE_UNSUPPORTED,
            "electron.getPathForFile",
            "Android WebView does not expose arbitrary filesystem paths for dropped files."
        )
    }

    @PluginMethod
    fun getGPUFeatureStatus(call: PluginCall) {
        rejectTyped(
            call,
            CODE_UNSUPPORTED,
            "electron.getGPUFeatureStatus",
            "Electron GPU feature probing is desktop-only and unavailable on Android."
        )
    }

    @PluginMethod
    fun legacyMarketPath(call: PluginCall) {
        rejectTyped(
            call,
            CODE_UNSUPPORTED,
            "paths.legacyMarketPath",
            "No desktop legacy market database exists on Android."
        )
    }
}
