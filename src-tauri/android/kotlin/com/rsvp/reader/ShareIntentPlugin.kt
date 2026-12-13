// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
package com.rsvp.reader

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.util.ArrayDeque
import java.util.Locale
import java.util.UUID

@TauriPlugin
class ShareIntentPlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        private const val EVENT_NAME = "shared-intent"
        private const val MAX_IMPORT_BYTES = 150L * 1024L * 1024L
        private const val CACHE_TTL_MS = 24L * 60L * 60L * 1000L
        private const val SHARED_IMPORTS_DIR = "shared-imports"
    }

    private val pendingLock = Any()
    private val pendingIntents = ArrayDeque<JSObject>()
    private var initialIntentHandled = false

    override fun load(webView: WebView) {
        captureInitialIntentIfNeeded()
    }

    override fun onNewIntent(intent: Intent) {
        activity.intent = intent
        synchronized(pendingLock) {
            initialIntentHandled = true
        }
        val payload = parseIntent(intent) ?: return
        if (hasListener(EVENT_NAME)) {
            trigger(EVENT_NAME, payload)
        } else {
            synchronized(pendingLock) {
                pendingIntents.addLast(payload)
            }
        }
    }

    @Command
    fun getPendingIntent(invoke: Invoke) {
        captureInitialIntentIfNeeded()
        val pending = synchronized(pendingLock) {
            pendingIntents.pollFirst()
        }
        val result = JSObject()
        if (pending != null) {
            result.put("intent", pending)
        }
        invoke.resolve(result)
    }

    private fun captureInitialIntentIfNeeded() {
        synchronized(pendingLock) {
            if (initialIntentHandled) {
                return
            }
            initialIntentHandled = true
        }
        val payload = parseIntent(activity.intent) ?: return
        synchronized(pendingLock) {
            pendingIntents.addLast(payload)
        }
    }

    private fun parseIntent(intent: Intent?): JSObject? {
        if (intent == null) {
            return null
        }
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            return null
        }

        return when (intent.action) {
            Intent.ACTION_SEND -> {
                val extraText = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
                val extraSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim()
                if (!extraText.isNullOrEmpty()) {
                    JSObject().apply {
                        put("kind", "text")
                        put("text", extraText)
                        if (!extraSubject.isNullOrEmpty()) {
                            put("subject", extraSubject)
                        }
                    }
                } else {
                    val streamUri = getStreamUriExtra(intent) ?: return null
                    stageUriToCache(streamUri, intent.type)
                }
            }
            Intent.ACTION_VIEW -> {
                val dataUri = intent.data ?: return null
                when (dataUri.scheme?.lowercase(Locale.ROOT)) {
                    "http", "https" -> JSObject().apply {
                        put("kind", "text")
                        put("text", dataUri.toString())
                    }
                    "content", "file" -> stageUriToCache(dataUri, intent.type)
                    else -> null
                }
            }
            else -> null
        }
    }

    @Suppress("DEPRECATION")
    private fun getStreamUriExtra(intent: Intent): Uri? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }
    }

    private fun stageUriToCache(uri: Uri, intentMime: String?): JSObject? {
        val importsDir = File(activity.cacheDir, SHARED_IMPORTS_DIR)
        if (!importsDir.exists()) {
            importsDir.mkdirs()
        }
        cleanupExpiredImports(importsDir)

        val rawName = resolveDisplayName(uri)
        val resolvedMime = resolveMimeType(uri, intentMime, rawName) ?: return null
        val displayName = normalizeDisplayName(rawName, resolvedMime)
        val safeName = sanitizeFilename(displayName, resolvedMime)
        val target = File(importsDir, "${UUID.randomUUID()}_$safeName")

        val importsCanonical = importsDir.canonicalPath
        val targetCanonical = target.canonicalPath
        if (!targetCanonical.startsWith("$importsCanonical${File.separator}")) {
            return null
        }

        val input: InputStream = when (uri.scheme?.lowercase(Locale.ROOT)) {
            "content" -> activity.contentResolver.openInputStream(uri) ?: return null
            "file" -> {
                val sourcePath = uri.path ?: return null
                FileInputStream(File(sourcePath))
            }
            else -> return null
        }

        var exceededLimit = false
        try {
            input.use { stream ->
                FileOutputStream(target).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val read = stream.read(buffer)
                        if (read <= 0) {
                            break
                        }
                        total += read
                        if (total > MAX_IMPORT_BYTES) {
                            exceededLimit = true
                            break
                        }
                        output.write(buffer, 0, read)
                    }
                }
            }
        } catch (_: Exception) {
            target.delete()
            return null
        }

        if (exceededLimit || !target.isFile || target.length() == 0L) {
            target.delete()
            return null
        }

        return JSObject().apply {
            put("kind", "file")
            put("path", target.absolutePath)
            put("filename", displayName)
            put("mime", resolvedMime)
            put("uri", uri.toString())
        }
    }

    private fun cleanupExpiredImports(importsDir: File) {
        val cutoff = System.currentTimeMillis() - CACHE_TTL_MS
        importsDir.listFiles()?.forEach { entry ->
            if (entry.isFile && entry.lastModified() < cutoff) {
                entry.delete()
            }
        }
    }

    private fun resolveDisplayName(uri: Uri): String {
        if ("content".equals(uri.scheme, ignoreCase = true)) {
            try {
                activity.contentResolver.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0 && cursor.moveToFirst()) {
                        val value = cursor.getString(nameIdx)?.trim()
                        if (!value.isNullOrEmpty()) {
                            return value
                        }
                    }
                }
            } catch (_: Exception) {
                // Fall back to URI segment
            }
        }
        val segment = uri.lastPathSegment?.substringAfterLast('/')?.trim()
        return if (!segment.isNullOrEmpty()) segment else "shared-document"
    }

    private fun resolveMimeType(uri: Uri, intentMime: String?, filename: String): String? {
        val candidates = mutableListOf<String>()
        if (!intentMime.isNullOrBlank()) {
            candidates.add(intentMime.trim().lowercase(Locale.ROOT))
        }
        val resolverType = try {
            activity.contentResolver.getType(uri)?.trim()?.lowercase(Locale.ROOT)
        } catch (_: Exception) {
            null
        }
        if (!resolverType.isNullOrBlank()) {
            candidates.add(resolverType)
        }

        for (candidate in candidates) {
            when {
                candidate == "application/epub+zip" -> return "application/epub+zip"
                candidate == "application/pdf" -> return "application/pdf"
                candidate.startsWith("text/plain") -> return "text/plain"
            }
        }

        val lowerName = filename.lowercase(Locale.ROOT)
        return when {
            lowerName.endsWith(".epub") -> "application/epub+zip"
            lowerName.endsWith(".pdf") -> "application/pdf"
            lowerName.endsWith(".txt") -> "text/plain"
            else -> null
        }
    }

    private fun defaultExtensionForMime(mime: String): String {
        return when (mime) {
            "application/epub+zip" -> ".epub"
            "application/pdf" -> ".pdf"
            "text/plain" -> ".txt"
            else -> ""
        }
    }

    private fun normalizeDisplayName(rawName: String, mime: String): String {
        val baseOnly = rawName.substringAfterLast('/').substringAfterLast('\\').trim()
        val ext = defaultExtensionForMime(mime)
        val cleanBase = if (baseOnly.isEmpty() || baseOnly == "." || baseOnly == "..") {
            "shared-document"
        } else {
            baseOnly
        }
        return if (ext.isNotEmpty() && !cleanBase.lowercase(Locale.ROOT).endsWith(ext)) {
            "$cleanBase$ext"
        } else {
            cleanBase
        }
    }

    private fun sanitizeFilename(name: String, mime: String): String {
        val replaced = name.replace(Regex("[^A-Za-z0-9._-]"), "_").trim('.')
        val fallback = "shared-document${defaultExtensionForMime(mime)}"
        return if (replaced.isEmpty() || replaced == "." || replaced == "..") {
            fallback
        } else {
            replaced.take(96)
        }
    }
}
