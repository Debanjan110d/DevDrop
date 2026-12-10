package com.devdrop.android.server

import android.content.Context
import android.media.MediaScannerConnection
import android.os.Environment
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.*
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

interface ServerEventListener {
    fun onFileReceived(fileName: String, filePath: String, fileSize: Long, senderName: String)
    fun onTextReceived(text: String, senderName: String)
    fun onTransferProgress(bytesRead: Long, totalBytes: Long, percentage: Int)
    fun onServerError(error: String)
}

class DevDropEmbeddedServer(
    private val context: Context,
    var deviceName: String,
    private val listener: ServerEventListener
) {
    private val tag = "DevDropServer"
    private var serverSocket: ServerSocket? = null
    private var executor: ExecutorService? = null
    private val isRunning = AtomicBoolean(false)
    var listeningPort: Int = 4545
        private set

    fun getDevDropDirectory(): File {
        val publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val devDropFolder = File(publicDownloads, "DevDrop")
        if (devDropFolder.exists() || devDropFolder.mkdirs()) {
            return devDropFolder
        }
        val externalFiles = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
        val fallbackFolder = File(externalFiles, "DevDrop")
        if (!fallbackFolder.exists()) {
            fallbackFolder.mkdirs()
        }
        return fallbackFolder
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

    fun start(preferredPort: Int = 4545): Int {
        if (isRunning.get()) {
            return listeningPort
        }

        val candidatePorts = intArrayOf(preferredPort, 4546, 4547, 8080, 0)
        var bound = false

        for (p in candidatePorts) {
            try {
                serverSocket = ServerSocket()
                serverSocket?.reuseAddress = true
                serverSocket?.bind(InetSocketAddress(p))
                listeningPort = serverSocket?.localPort ?: p
                bound = true
                Log.i(tag, "DevDrop Embedded Server started on port $listeningPort")
                break
            } catch (e: Exception) {
                Log.w(tag, "Port $p not available, trying next...", e)
                try { serverSocket?.close() } catch (_: Exception) {}
            }
        }

        if (!bound || serverSocket == null) {
            listener.onServerError("Failed to bind embedded server to any port")
            return -1
        }

        isRunning.set(true)
        executor = Executors.newCachedThreadPool()

        Thread {
            while (isRunning.get()) {
                try {
                    val clientSocket = serverSocket?.accept() ?: break
                    executor?.submit { handleClient(clientSocket) }
                } catch (e: Exception) {
                    if (isRunning.get()) {
                        Log.e(tag, "Error accepting connection", e)
                    }
                }
            }
        }.start()

        return listeningPort
    }

    fun stop() {
        if (!isRunning.getAndSet(false)) return
        try {
            serverSocket?.close()
        } catch (e: Exception) {
            Log.e(tag, "Error closing server socket", e)
        }
        executor?.shutdownNow()
        executor = null
        serverSocket = null
        Log.i(tag, "DevDrop Embedded Server stopped")
    }

    fun isServerRunning(): Boolean = isRunning.get()

    /**
     * Reads one CRLF-terminated ASCII/UTF-8 header line directly from the raw byte stream
     * without buffering ahead into a separate character reader (preserves exact binary body boundaries).
     */
    private fun readHeaderLine(input: BufferedInputStream): String? {
        val baos = ByteArrayOutputStream(128)
        var b = input.read()
        if (b == -1) return null
        while (b != -1) {
            if (b == '\n'.code) break
            if (b != '\r'.code) {
                baos.write(b)
            }
            b = input.read()
        }
        return baos.toString(StandardCharsets.UTF_8.name())
    }

    private fun readFixedBytes(input: BufferedInputStream, length: Int): ByteArray {
        val data = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val read = input.read(data, offset, length - offset)
            if (read == -1) break
            offset += read
        }
        return if (offset == length) data else data.copyOf(offset)
    }

    private fun handleClient(socket: Socket) {
        try {
            socket.soTimeout = 60000
            socket.receiveBufferSize = 262144
            val bufferedInput = BufferedInputStream(socket.getInputStream(), 262144)
            val rawOutput = BufferedOutputStream(socket.getOutputStream(), 262144)

            val requestLine = readHeaderLine(bufferedInput) ?: return
            val requestParts = requestLine.split(" ")
            if (requestParts.size < 2) return

            val method = requestParts[0].uppercase()
            val fullPath = requestParts[1]
            val path = if (fullPath.contains("?")) fullPath.substringBefore("?") else fullPath
            val query = if (fullPath.contains("?")) fullPath.substringAfter("?") else ""

            val headers = mutableMapOf<String, String>()
            var line = readHeaderLine(bufferedInput)
            while (!line.isNullOrEmpty()) {
                val colonIdx = line.indexOf(':')
                if (colonIdx > 0) {
                    val key = line.substring(0, colonIdx).trim().lowercase()
                    val value = line.substring(colonIdx + 1).trim()
                    headers[key] = value
                }
                line = readHeaderLine(bufferedInput)
            }

            if (method == "OPTIONS") {
                sendResponse(rawOutput, 204, "No Content", "application/json", ByteArray(0))
                return
            }

            when {
                path == "/health" || path == "/api/health" -> {
                    val res = JSONObject().apply {
                        put("success", true)
                        put("ok", true)
                        put("nodeType", "android-peer")
                        put("deviceName", deviceName)
                        put("port", listeningPort)
                        put("version", "1.2.0")
                    }
                    sendJsonResponse(rawOutput, 200, res.toString())
                }

                path == "/api/devices" -> {
                    val selfObj = JSONObject().apply {
                        put("id", "self-peer")
                        put("name", deviceName)
                        put("platform", "android")
                        put("status", "online")
                        put("isSelf", true)
                    }
                    val res = JSONObject().apply {
                        put("success", true)
                        put("data", JSONArray().put(selfObj))
                    }
                    sendJsonResponse(rawOutput, 200, res.toString())
                }

                path == "/api/files" && method == "GET" -> {
                    val dir = getDevDropDirectory()
                    val arr = JSONArray()
                    val files = dir.listFiles()?.filter { it.isFile }?.sortedByDescending { it.lastModified() } ?: emptyList()
                    for (f in files) {
                        arr.put(JSONObject().apply {
                            put("name", f.name)
                            put("size", f.length())
                            put("modifiedAt", f.lastModified())
                        })
                    }
                    val res = JSONObject().apply {
                        put("success", true)
                        put("data", arr)
                    }
                    sendJsonResponse(rawOutput, 200, res.toString())
                }

                path == "/api/files/download" && method == "GET" -> {
                    val rawName = query.split("&")
                        .firstOrNull { it.startsWith("name=") }
                        ?.substringAfter("name=")
                        ?.let { URLDecoder.decode(it, "UTF-8") } ?: ""
                    val safeFileName = File(rawName).name
                    val dir = getDevDropDirectory()
                    val targetFile = File(dir, safeFileName)
                    if (safeFileName.isEmpty() || !targetFile.exists() || !targetFile.isFile || !targetFile.canonicalPath.startsWith(dir.canonicalPath)) {
                        val err = JSONObject().apply {
                            put("success", false)
                            put("error", "File not found")
                        }
                        sendJsonResponse(rawOutput, 404, err.toString())
                        return
                    }
                    val totalSize = targetFile.length()
                    val header = StringBuilder().apply {
                        append("HTTP/1.1 200 OK\r\n")
                        append("Server: DevDrop-Android-Peer/1.2\r\n")
                        append("Content-Type: application/octet-stream\r\n")
                        append("Content-Disposition: attachment; filename=\"${targetFile.name}\"\r\n")
                        append("Content-Length: $totalSize\r\n")
                        append("Access-Control-Allow-Origin: *\r\n")
                        append("Connection: close\r\n")
                        append("\r\n")
                    }.toString()
                    rawOutput.write(header.toByteArray(StandardCharsets.UTF_8))
                    FileInputStream(targetFile).use { fis ->
                        val buffer = ByteArray(262144)
                        var n: Int
                        while (fis.read(buffer).also { n = it } != -1) {
                            rawOutput.write(buffer, 0, n)
                        }
                    }
                    rawOutput.flush()
                }

                path == "/api/text/direct-drop" && method == "POST" -> {
                    val contentLength = (headers["content-length"]?.toIntOrNull() ?: 0).coerceIn(0, 4 * 1024 * 1024)
                    val bodyBytes = if (contentLength > 0) readFixedBytes(bufferedInput, contentLength) else ByteArray(0)
                    val body = String(bodyBytes, StandardCharsets.UTF_8)
                    var textContent = body
                    var sender = headers["x-sender-name"] ?: "Nearby Device"

                    try {
                        val json = JSONObject(body)
                        if (json.has("text")) textContent = json.getString("text")
                        if (json.has("senderName")) sender = json.getString("senderName")
                    } catch (_: Exception) {}

                    listener.onTextReceived(textContent, sender)

                    val res = JSONObject().apply {
                        put("success", true)
                        put("message", "Text received")
                    }
                    sendJsonResponse(rawOutput, 200, res.toString())
                }

                (path == "/api/transfers/direct-drop" || path.startsWith("/api/transfers/upload")) && method == "POST" -> {
                    val contentLength = headers["content-length"]?.toLongOrNull() ?: 0L
                    var rawFileName = headers["x-file-name"] ?: "devdrop_file_${System.currentTimeMillis()}.bin"
                    try {
                        rawFileName = URLDecoder.decode(rawFileName, "UTF-8")
                    } catch (_: Exception) {}
                    val sanitizedName = rawFileName.replace(Regex("[/\\\\?%*:|\"<>]"), "_").ifBlank { "file_${System.currentTimeMillis()}.bin" }
                    val senderName = headers["x-sender-name"] ?: "Nearby Device"

                    val baseDir = getDevDropDirectory()
                    val destFile = resolveUniqueFile(baseDir, sanitizedName)
                    var bytesReceived = 0L

                    BufferedOutputStream(FileOutputStream(destFile), 262144).use { bos ->
                        val buffer = ByteArray(262144)
                        var lastProgressTime = System.currentTimeMillis()
                        while (contentLength == 0L || bytesReceived < contentLength) {
                            val toRead = if (contentLength > 0L) {
                                Math.min(buffer.size.toLong(), contentLength - bytesReceived).toInt()
                            } else {
                                buffer.size
                            }
                            val r = bufferedInput.read(buffer, 0, toRead)
                            if (r == -1) break
                            bos.write(buffer, 0, r)
                            bytesReceived += r

                            val now = System.currentTimeMillis()
                            if (now - lastProgressTime > 120 || (contentLength > 0L && bytesReceived == contentLength)) {
                                lastProgressTime = now
                                val pct = if (contentLength > 0) ((bytesReceived * 100) / contentLength).toInt() else 0
                                listener.onTransferProgress(bytesReceived, contentLength, pct)
                            }
                            if (contentLength == 0L) break
                        }
                        bos.flush()
                    }

                    try {
                        MediaScannerConnection.scanFile(
                            context,
                            arrayOf(destFile.absolutePath),
                            null
                        ) { pathScanned, uri ->
                            Log.i(tag, "Scanned file into media store: $pathScanned -> $uri")
                        }
                    } catch (scanErr: Exception) {
                        Log.w(tag, "MediaScanner note: ${scanErr.message}")
                    }

                    listener.onFileReceived(
                        destFile.name,
                        destFile.absolutePath,
                        destFile.length(),
                        senderName
                    )

                    val res = JSONObject().apply {
                        put("success", true)
                        put("fileName", destFile.name)
                        put("bytes", bytesReceived)
                        put("path", destFile.absolutePath)
                    }
                    sendJsonResponse(rawOutput, 200, res.toString())
                }

                path == "/" -> {
                    val html = """
                        <!DOCTYPE html>
                        <html>
                        <head><title>DevDrop Peer</title><meta name="viewport" content="width=device-width,initial-scale=1"></head>
                        <body style="background:#0f172a;color:#f8fafc;font-family:sans-serif;padding:24px;text-align:center;">
                          <h2 style="color:#818cf8;">DevDrop Mobile Peer</h2>
                          <p><strong>Device:</strong> $deviceName</p>
                          <p>Storage: Downloads/DevDrop</p>
                          <p>Status: Ready to receive files & text over local Wi-Fi.</p>
                        </body>
                        </html>
                    """.trimIndent()
                    sendResponse(rawOutput, 200, "OK", "text/html; charset=utf-8", html.toByteArray(StandardCharsets.UTF_8))
                }

                else -> {
                    val notFound = JSONObject().apply {
                        put("success", false)
                        put("error", "Route not found")
                    }
                    sendJsonResponse(rawOutput, 404, notFound.toString())
                }
            }
        } catch (e: Exception) {
            Log.e(tag, "Client handler exception", e)
        } finally {
            try { socket.close() } catch (_: Exception) {}
        }
    }

    private fun sendJsonResponse(out: OutputStream, code: Int, json: String) {
        val bytes = json.toByteArray(StandardCharsets.UTF_8)
        sendResponse(out, code, if (code == 200) "OK" else "Error", "application/json", bytes)
    }

    private fun sendResponse(
        out: OutputStream,
        statusCode: Int,
        statusText: String,
        contentType: String,
        body: ByteArray
    ) {
        val header = StringBuilder().apply {
            append("HTTP/1.1 $statusCode $statusText\r\n")
            append("Server: DevDrop-Android-Peer/1.2\r\n")
            append("Content-Type: $contentType\r\n")
            append("Content-Length: ${body.size}\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: *\r\n")
            append("Connection: close\r\n")
            append("\r\n")
        }.toString()

        out.write(header.toByteArray(StandardCharsets.UTF_8))
        if (body.isNotEmpty()) {
            out.write(body)
        }
        out.flush()
    }
}
