package com.killanovx.crucible.ui.components

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import com.killanovx.crucible.data.CrucibleRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import java.io.ByteArrayInputStream

/**
 * Utilitário compartilhado entre miniaturas (RunDetailScreen), tela cheia (PreviewScreen)
 * e comparação (CompareSwipeScreen) para servir previews HTML/CSS/JS/imagens pela origem
 * sintética `https://preview.crucible.local` com isolamento e renderização consistente.
 */
object PreviewWebViewHelper {
    const val PREVIEW_HOST = "preview.crucible.local"
    const val PREVIEW_ORIGIN = "https://$PREVIEW_HOST"

    private val META_VIEWPORT_REGEX = Regex(
        pattern = """<meta\b[^>]*\bname\s*=\s*["']?viewport["']?[^>]*>""",
        options = setOf(RegexOption.IGNORE_CASE),
    )
    private val HEAD_OPEN_REGEX = Regex(
        pattern = """<head\b[^>]*>""",
        options = setOf(RegexOption.IGNORE_CASE),
    )
    private val HTML_OPEN_REGEX = Regex(
        pattern = """<html\b[^>]*>""",
        options = setOf(RegexOption.IGNORE_CASE),
    )

    fun buildPreviewUrl(runId: String, instId: String, entryPath: String): String {
        val cleanEntry = entryPath.trimStart('/')
        return "$PREVIEW_ORIGIN/runs/${Uri.encode(runId)}/${Uri.encode(instId)}/$cleanEntry"
    }

    fun resolveRelativePath(uri: Uri, runId: String, instId: String): String? {
        val path = uri.path ?: return null
        val prefix = "/runs/$runId/$instId/"
        return if (path.startsWith(prefix)) path.removePrefix(prefix) else path.trimStart('/')
    }

    fun resolveMime(rawContentType: String, relativePath: String): String {
        val cleaned = rawContentType.substringBefore(';').trim()
        if (cleaned.isNotBlank() && !cleaned.equals("application/octet-stream", ignoreCase = true)) {
            return cleaned
        }
        return guessMime(relativePath)
    }

    fun guessMime(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "mp4" -> "video/mp4"
        "webm" -> "video/webm"
        "woff" -> "font/woff"
        "woff2" -> "font/woff2"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        else -> "text/plain"
    }

    /**
     * Reescreve ou injeta `<meta name="viewport">` ANTES do WebView interpretar o HTML,
     * garantindo que jogos Canvas/WebGL que leem `window.innerWidth/innerHeight` no carregamento
     * inicializem já na resolução desejada (ex.: 1280px em miniaturas ou modo Desktop).
     */
    fun rewriteHtmlViewport(html: String, viewportContent: String): String {
        val tag = """<meta name="viewport" content="$viewportContent">"""
        if (META_VIEWPORT_REGEX.containsMatchIn(html)) {
            return META_VIEWPORT_REGEX.replaceFirst(html, Regex.escapeReplacement(tag))
        }
        val headMatch = HEAD_OPEN_REGEX.find(html)
        if (headMatch != null) {
            val insertAt = headMatch.range.last + 1
            return html.substring(0, insertAt) + "\n$tag\n" + html.substring(insertAt)
        }
        val htmlMatch = HTML_OPEN_REGEX.find(html)
        if (htmlMatch != null) {
            val insertAt = htmlMatch.range.last + 1
            return html.substring(0, insertAt) + "\n<head>$tag</head>\n" + html.substring(insertAt)
        }
        return "$tag\n$html"
    }

    /**
     * Configura o WebView com suporte completo a Canvas2D, WebGL, Web Audio e armazenamento local.
     */
    fun configureSettings(webView: WebView, interactive: Boolean, overviewScale: Boolean) {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            useWideViewPort = true
            loadWithOverviewMode = overviewScale
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.isVerticalScrollBarEnabled = interactive
        webView.isHorizontalScrollBarEnabled = interactive
        webView.isClickable = interactive
        webView.isFocusable = interactive
        webView.isFocusableInTouchMode = interactive
    }

    /**
     * Intercepta requisições para `preview.crucible.local` e entrega o asset via LAN ou Relay E2E.
     * Quando `forcedViewportContent` é informado, reescreve a meta viewport do documento HTML principal.
     */
    fun interceptRequest(
        repo: CrucibleRepository,
        runId: String,
        instId: String,
        request: WebResourceRequest?,
        forcedViewportContent: String? = null,
        onLoadError: ((String) -> Unit)? = null,
    ): WebResourceResponse? {
        val uri = request?.url ?: return null
        if (uri.host != PREVIEW_HOST) return null
        val rel = resolveRelativePath(uri, runId, instId)
            ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        return try {
            val resp = runBlocking(Dispatchers.IO) { repo.fetchPreviewAsset(runId, instId, rel) }
            val rawCt = resp.contentType()
            val mime = resolveMime(rawCt, rel)
            val charset = rawCt.substringAfter("charset=", "").substringBefore(';').trim().ifBlank { "utf-8" }
            val bodyBytes = if (
                forcedViewportContent != null &&
                resp.status in 200..299 &&
                mime.equals("text/html", ignoreCase = true)
            ) {
                val html = String(resp.body, Charsets.UTF_8)
                rewriteHtmlViewport(html, forcedViewportContent).toByteArray(Charsets.UTF_8)
            } else {
                resp.body
            }
            if (resp.status !in 200..299) {
                onLoadError?.invoke("HTTP ${resp.status}")
            }
            WebResourceResponse(
                mime,
                if (mime.startsWith("text/") || mime == "application/json" || mime == "image/svg+xml") charset else null,
                resp.status,
                if (resp.status in 200..299) "OK" else "Error",
                mapOf(
                    "Cache-Control" to "no-store",
                    "Access-Control-Allow-Origin" to "*",
                ),
                ByteArrayInputStream(bodyBytes),
            )
        } catch (e: Exception) {
            onLoadError?.invoke(e.message ?: "Falha ao carregar preview")
            val msg = "Erro ao carregar preview: ${e.message}".toByteArray(Charsets.UTF_8)
            WebResourceResponse(
                "text/plain",
                "utf-8",
                502,
                "Bad Gateway",
                mapOf("Cache-Control" to "no-store"),
                ByteArrayInputStream(msg),
            )
        }
    }

    /**
     * Gera script JS que despacha `keydown` ou `keyup` sintético para jogos/apps que escutam teclado.
     */
    fun buildKeyEventJs(eventType: String, key: String, code: String, keyCode: Int): String {
        val safeType = if (eventType == "keyup") "keyup" else "keydown"
        val safeKey = key.replace("\\", "\\\\").replace("'", "\\'")
        val safeCode = code.replace("\\", "\\\\").replace("'", "\\'")
        return """
            (function(){
              var init = { key: '$safeKey', code: '$safeCode', keyCode: $keyCode, which: $keyCode, bubbles: true, cancelable: true };
              function fire(target) {
                if (!target || typeof target.dispatchEvent !== 'function') return;
                var ev = new KeyboardEvent('$safeType', init);
                try { Object.defineProperty(ev, 'keyCode', { get: function(){ return $keyCode; } }); } catch(e) {}
                try { Object.defineProperty(ev, 'which', { get: function(){ return $keyCode; } }); } catch(e) {}
                target.dispatchEvent(ev);
              }
              var target = document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement
                ? document.activeElement
                : (document.body || document);
              fire(target);
            })();
        """.trimIndent()
    }
}
