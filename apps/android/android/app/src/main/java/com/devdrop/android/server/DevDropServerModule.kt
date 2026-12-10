package com.devdrop.android.server

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.Executors

class DevDropServerModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ServerEventListener {

    private val tag = "DevDropServerModule"
    private var server: DevDropEmbeddedServer? = null
    private val ioExecutor = Executors.newCachedThreadPool()

    override fun getName(): String = "DevDropServerModule"

    private fun getDevDropDir(): File {
        return try {
            val publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            File(publicDownloads, "DevDrop").apply {
                if (!exists()) mkdirs()
            }
        } catch (_: Exception) {
            File(reactContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "DevDrop").apply {
                if (!exists()) mkdirs()
            }
        }
    }

    private fun resolveUniqueFile(dir: File, safeName: String): File {
        var candidate = File(dir, safeName)
        if (!candidate.exists()) return candidate
        val dotIdx = safeName.lastIndexOf('.')
        val base = if (dotIdx > 0) safeName.substring(0, dotIdx) else safeName
        val ext = if (dotIdx > 0) safeName.substring(dotIdx) else ""
        var counter = 1
        while (candidate.exists()) {
            candidate = File(dir, "$base ($counter)$ext")
            counter++
        }
        return candidate
    }

    @ReactMethod
    fun startServer(port: Int, deviceName: String, promise: Promise) {
        try {
            if (server == null) {
                server = DevDropEmbeddedServer(reactContext.applicationContext, deviceName, this)
            } else {
                server?.deviceName = deviceName
            }

            val actualPort = server?.start(if (port > 0) port else 4545) ?: -1
            if (actualPort > 0) {
                val map = Arguments.createMap().apply {
                    putBoolean("success", true)
                    putInt("port", actualPort)
                    putBoolean("isRunning", true)
                }
                promise.resolve(map)
            } else {
                promise.reject("SERVER_START_FAILED", "Could not start server on any port")
            }
        } catch (e: Exception) {
            Log.e(tag, "Failed to start embedded server", e)
            promise.reject("SERVER_EXCEPTION", e.message, e)
        }
    }

    @ReactMethod
    fun stopServer(promise: Promise) {
        try {
            server?.stop()
            val map = Arguments.createMap().apply {
                putBoolean("success", true)
                putBoolean("isRunning", false)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            Log.e(tag, "Failed to stop embedded server", e)
            promise.reject("SERVER_STOP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun updateDeviceName(deviceName: String, promise: Promise) {
        try {
            server?.deviceName = deviceName
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NAME_UPDATE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        val isRunning = server?.isServerRunning() ?: false
        val port = server?.listeningPort ?: 0
        val map = Arguments.createMap().apply {
            putBoolean("isRunning", isRunning)
            putInt("port", port)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun getAppVersionInfo(promise: Promise) {
        try {
            val pm = reactContext.packageManager
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(reactContext.packageName, android.content.pm.PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(reactContext.packageName, 0)
            }
            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkgInfo.longVersionCode.toInt()
            } else {
                @Suppress("DEPRECATION")
                pkgInfo.versionCode
            }
            val map = Arguments.createMap().apply {
                putString("versionName", pkgInfo.versionName ?: "1.2.0")
                putInt("versionCode", versionCode)
                putString("packageName", reactContext.packageName)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("VERSION_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun canRequestPackageInstalls(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                promise.resolve(reactContext.packageManager.canRequestPackageInstalls())
            } else {
                promise.resolve(true)
            }
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openInstallPermissionSettings(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${reactContext.packageName}")
                ).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                reactContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SETTINGS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun copyToClipboard(text: String, promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                val clipboard = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = ClipData.newPlainText("DevDrop", text)
                clipboard.setPrimaryClip(clip)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CLIPBOARD_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getClipboardText(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                val clipboard = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val item = clipboard.primaryClip?.getItemAt(0)
                val text = item?.coerceToText(reactContext)?.toString() ?: ""
                promise.resolve(text)
            } catch (e: Exception) {
                promise.resolve("")
            }
        }
    }

    @ReactMethod
    fun getPublicDevDropPath(promise: Promise) {
        try {
            promise.resolve(getDevDropDir().absolutePath)
        } catch (err: Exception) {
            promise.reject("FOLDER_ERROR", err.message, err)
        }
    }

    @ReactMethod
    fun listLocalFiles(promise: Promise) {
        ioExecutor.execute {
            try {
                val dir = getDevDropDir()
                val files = dir.listFiles()
                    ?.filter { it.isFile }
                    ?.sortedByDescending { it.lastModified() }
                    ?: emptyList()

                val array = Arguments.createArray()
                var totalBytes = 0L
                for (f in files) {
                    totalBytes += f.length()
                    val ext = f.extension.lowercase()
                    val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
                    val item = Arguments.createMap().apply {
                        putString("name", f.name)
                        putString("path", f.absolutePath)
                        putDouble("size", f.length().toDouble())
                        putDouble("modifiedAt", f.lastModified().toDouble())
                        putString("mimeType", mime)
                    }
                    array.pushMap(item)
                }

                val res = Arguments.createMap().apply {
                    putString("directory", dir.absolutePath)
                    putInt("count", files.size)
                    putDouble("totalBytes", totalBytes.toDouble())
                    putArray("files", array)
                }
                promise.resolve(res)
            } catch (e: Exception) {
                promise.reject("LIST_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun openLocalFile(filePath: String, mimeType: String?, promise: Promise) {
        try {
            val cleanPath = if (filePath.startsWith("file://")) filePath.substring(7) else filePath
            val file = File(cleanPath)
            if (!file.exists()) {
                promise.reject("FILE_NOT_FOUND", "File does not exist at $cleanPath")
                return
            }

            val ext = file.extension.lowercase()
            val resolvedMime = if (!mimeType.isNullOrBlank() && mimeType != "application/octet-stream") {
                mimeType
            } else {
                MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "*/*"
            }

            val uri = FileProvider.getUriForFile(
                reactContext,
                "${reactContext.packageName}.provider",
                file
            )

            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, resolvedMime)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
            }

            reactContext.startActivity(Intent.createChooser(intent, "Open ${file.name}").apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            })
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(tag, "Failed to open local file", e)
            promise.reject("OPEN_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun deleteLocalFile(filePath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val cleanPath = if (filePath.startsWith("file://")) filePath.substring(7) else filePath
                val file = File(cleanPath)
                if (!file.exists()) {
                    promise.resolve(false)
                    return@execute
                }
                val deleted = file.delete()
                promise.resolve(deleted)
            } catch (e: Exception) {
                promise.reject("DELETE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun saveDownloadedFile(tempUri: String, fileName: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val cleanPath = if (tempUri.startsWith("file://")) tempUri.substring(7) else tempUri
                val sourceFile = File(cleanPath)
                if (!sourceFile.exists()) {
                    promise.reject("FILE_NOT_FOUND", "Source file does not exist at $cleanPath")
                    return@execute
                }

                val devDropDir = getDevDropDir()
                val sanitizedName = fileName.replace(Regex("[/\\\\?%*:|\"<>]"), "_").ifBlank { "file_${System.currentTimeMillis()}" }
                val destFile = resolveUniqueFile(devDropDir, sanitizedName)

                BufferedInputStream(FileInputStream(sourceFile), 262144).use { input ->
                    BufferedOutputStream(FileOutputStream(destFile), 262144).use { output ->
                        val buf = ByteArray(262144)
                        var len: Int
                        while (input.read(buf).also { len = it } > 0) {
                            output.write(buf, 0, len)
                        }
                        output.flush()
                    }
                }

                sourceFile.delete()

                MediaScannerConnection.scanFile(
                    reactContext,
                    arrayOf(destFile.absolutePath),
                    null
                ) { path, uri ->
                    Log.i(tag, "MediaScanner indexed: $path -> $uri")
                }

                val map = Arguments.createMap().apply {
                    putBoolean("success", true)
                    putString("path", destFile.absolutePath)
                    putString("fileName", destFile.name)
                    putDouble("size", destFile.length().toDouble())
                }
                promise.resolve(map)
            } catch (e: Exception) {
                Log.e(tag, "Error saving file to public downloads", e)
                promise.reject("SAVE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun scanMediaFile(path: String, promise: Promise) {
        try {
            MediaScannerConnection.scanFile(
                reactContext,
                arrayOf(path),
                null
            ) { scannedPath, uri ->
                val map = Arguments.createMap().apply {
                    putString("path", scannedPath)
                    putString("uri", uri?.toString() ?: "")
                }
                promise.resolve(map)
            }
        } catch (e: Exception) {
            promise.reject("SCAN_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun installApk(apkPath: String, promise: Promise) {
        try {
            val cleanPath = if (apkPath.startsWith("file://")) apkPath.substring(7) else apkPath
            val apkFile = File(cleanPath)
            if (!apkFile.exists()) {
                promise.reject("FILE_NOT_FOUND", "APK file not found at $cleanPath")
                return
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !reactContext.packageManager.canRequestPackageInstalls()) {
                val permIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${reactContext.packageName}")
                ).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                reactContext.startActivity(permIntent)
                promise.reject(
                    "INSTALL_PERMISSION_REQUIRED",
                    "Please allow 'Install unknown apps' for DevDrop, then tap Install again."
                )
                return
            }

            val uri = FileProvider.getUriForFile(
                reactContext,
                "${reactContext.packageName}.provider",
                apkFile
            )

            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
            }

            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(tag, "Failed to launch package installer for APK", e)
            promise.reject("INSTALL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onFileReceived(fileName: String, filePath: String, fileSize: Long, senderName: String) {
        val params = Arguments.createMap().apply {
            putString("fileName", fileName)
            putString("filePath", filePath)
            putDouble("fileSize", fileSize.toDouble())
            putString("senderName", senderName)
            putDouble("timestamp", System.currentTimeMillis().toDouble())
        }
        sendEvent("onDirectFileReceived", params)
    }

    override fun onTextReceived(text: String, senderName: String) {
        val params = Arguments.createMap().apply {
            putString("text", text)
            putString("senderName", senderName)
            putDouble("timestamp", System.currentTimeMillis().toDouble())
        }
        sendEvent("onDirectTextReceived", params)
    }

    override fun onTransferProgress(bytesRead: Long, totalBytes: Long, percentage: Int) {
        val params = Arguments.createMap().apply {
            putDouble("bytesRead", bytesRead.toDouble())
            putDouble("totalBytes", totalBytes.toDouble())
            putInt("percentage", percentage)
        }
        sendEvent("onDirectTransferProgress", params)
    }

    override fun onServerError(error: String) {
        val params = Arguments.createMap().apply {
            putString("error", error)
        }
        sendEvent("onDirectServerError", params)
    }

    private fun sendEvent(eventName: String, params: WritableMap) {
        try {
            if (reactContext.hasActiveReactInstance()) {
                reactContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit(eventName, params)
            }
        } catch (e: Exception) {
            Log.e(tag, "Failed to emit event $eventName", e)
        }
    }
}
