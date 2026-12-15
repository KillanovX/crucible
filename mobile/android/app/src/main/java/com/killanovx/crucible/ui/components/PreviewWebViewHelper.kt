package com.killanovx.crucible.ui.components

import android.content.Context
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.FrameLayout
import com.killanovx.crucible.data.CrucibleRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import java.io.ByteArrayInputStream
import java.net.URLEncoder
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Estado thread-safe compartilhado entre a UI thread do Compose (`update`) e a IO thread
 * do Chromium (`shouldInterceptRequest`), evitando ler propriedades da View fora da UI thread.
 */
class PreviewWebViewState(
    initialRunId: String,
    initialInstId: String,
    initialDesktopViewport: Boolean,
) {
    @Volatile var runId: String = initialRunId
    @Volatile var instId: String = initialInstId
    @Volatile var desktopViewport: Boolean = initialDesktopViewport
    @Volatile var viewWidthPx: Int = 0
    @Volatile var density: Float = 1f
    @Volatile var loadedKey: String = ""
    @Volatile var mainFrameFailed: Boolean = false
    @Volatile var destroyed: Boolean = false
    var pendingLayoutListener: View.OnLayoutChangeListener? = null
    var pendingResizeRunnable: Runnable? = null
}

/**
 * Utilitário compartilhado entre miniaturas (RunDetailScreen), tela cheia (PreviewScreen)
 * e comparação (CompareSwipeScreen) para servir previews HTML/CSS/JS/imagens pela origem
 * sintética `https://preview.crucible.local` com isolamento e renderização consistente.
 */
object PreviewWebViewHelper {
    const val PREVIEW_HOST = "preview.crucible.local"
    const val PREVIEW_ORIGIN = "https://$PREVIEW_HOST"
    const val DEFAULT_DESKTOP_WIDTH_PX = 1280
    const val DEFAULT_MOBILE_VIEWPORT = "width=device-width, initial-scale=1.0"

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

    private fun encodeSegment(seg: String): String =
        URLEncoder.encode(seg, "UTF-8").replace("+", "%20")

    fun buildPreviewUrl(runId: String, instId: String, entryPath: String): String {
        val encodedEntry = entryPath
            .trimStart('/')
            .split('/')
            .joinToString("/") { encodeSegment(it) }
        return "$PREVIEW_ORIGIN/runs/${encodeSegment(runId)}/${encodeSegment(instId)}/$encodedEntry"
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
     * Calcula o conteúdo do `<meta name="viewport">` para renderizar um viewport desktop de
     * `targetWidthPx` (1280px, igual à miniatura do PC) escalado exatamente à largura real do WebView.
     */
    fun buildDesktopViewportContent(
        viewWidthPx: Int,
        density: Float,
        targetWidthPx: Int = DEFAULT_DESKTOP_WIDTH_PX,
    ): String {
        if (viewWidthPx <= 0 || density <= 0f || targetWidthPx <= 0) {
            return "width=$targetWidthPx"
        }
        val viewWidthDp = viewWidthPx / density
        val scale = (viewWidthDp / targetWidthPx.toFloat()).coerceIn(0.15f, 2.0f)
        val formattedScale = String.format(Locale.US, "%.4f", scale)
        return "width=$targetWidthPx, initial-scale=$formattedScale"
    }

    /**
     * Reescreve ou injeta `<meta name="viewport">` ANTES do WebView interpretar o HTML,
     * garantindo que jogos Canvas/WebGL que leem `window.innerWidth/innerHeight` no carregamento
     * inicializem já na resolução desejada (ex.: 1280px em miniaturas ou modo Desktop).
     */
    fun rewriteHtmlViewport(html: String, viewportContent: String): String {
        val tag = """<meta name="viewport" content="$viewportContent">"""
        if (META_VIEWPORT_REGEX.containsMatchIn(html)) {
            return META_VIEWPORT_REGEX.replace(html, Regex.escapeReplacement(tag))
        }
        return injectMetaTag(html, tag)
    }

    /**
     * Garante que páginas sem `<meta name="viewport">` recebam um viewport padrão mobile
     * em vez de cair no fallback de 980px do Chromium (que corta jogos centralizados fora da tela).
     */
    fun ensureHtmlViewport(html: String, defaultViewportContent: String = DEFAULT_MOBILE_VIEWPORT): String {
        if (META_VIEWPORT_REGEX.containsMatchIn(html)) return html
        val tag = """<meta name="viewport" content="$defaultViewportContent">"""
        return injectMetaTag(html, tag)
    }

    private fun injectMetaTag(html: String, tag: String): String {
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
     * Envolve o WebView em um FrameLayout com `MATCH_PARENT` e clipping nativo.
     * Evita o bug conhecido do `AndroidView(WebView)` direto no Jetpack Compose onde o WebView
     * recebe `WRAP_CONTENT` / bounds sem clip e deixa páginas/Canvas em branco ou sem altura.
     */
    fun createHostContainer(context: Context, webView: WebView): FrameLayout {
        val container = FrameLayout(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            clipChildren = true
            clipToPadding = true
        }
        webView.layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        container.addView(webView)
        return container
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
            textZoom = 100
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.setInitialScale(0)
        webView.isVerticalScrollBarEnabled = interactive
        webView.isHorizontalScrollBarEnabled = interactive
        webView.isClickable = interactive
        webView.isFocusable = interactive
        webView.isFocusableInTouchMode = interactive
    }

    /**
     * Adia `loadUrl` até o WebView ter largura e altura reais (> 0 px) no layout do Compose.
     * Sem isso, na LAN (resposta em ~2ms) o JS do jogo executa com `window.innerHeight === 0`
     * e dimensiona o Canvas/container para 0x0 (mostrando apenas o fundo CSS do `body`).
     */
    fun loadWhenLaidOut(webView: WebView, state: PreviewWebViewState, url: String, density: Float) {
        if (state.destroyed) return
        state.density = if (density > 0f) density else webView.resources.displayMetrics.density
        state.pendingLayoutListener?.let {
            webView.removeOnLayoutChangeListener(it)
            state.pendingLayoutListener = null
        }

        fun startLoad(widthPx: Int) {
            if (state.destroyed) return
            state.viewWidthPx = widthPx
            state.mainFrameFailed = false
            webView.setInitialScale(0)
            webView.onResume()
            webView.loadUrl(url)
        }

        if (webView.width > 0 && webView.height > 0) {
            startLoad(webView.width)
            return
        }

        val listener = object : View.OnLayoutChangeListener {
            override fun onLayoutChange(
                v: View,
                left: Int,
                top: Int,
                right: Int,
                bottom: Int,
                oldLeft: Int,
                oldTop: Int,
                oldRight: Int,
                oldBottom: Int,
            ) {
                val w = right - left
                val h = bottom - top
                if (w > 0 && h > 0) {
                    v.removeOnLayoutChangeListener(this)
                    if (state.pendingLayoutListener === this) state.pendingLayoutListener = null
                    v.post {
                        if (!state.destroyed && v.width > 0 && v.height > 0) {
                            startLoad(v.width)
                        }
                    }
                }
            }
        }
        state.pendingLayoutListener = listener
        webView.addOnLayoutChangeListener(listener)
    }

    /**
     * Dispara um evento `resize` padrão do navegador após o carregamento/redimensionamento
     * para garantir que jogos Canvas/WebGL recalculem suas dimensões reais no WebView.
     */
    fun dispatchResizeNudge(webView: WebView, state: PreviewWebViewState? = null) {
        if (state?.destroyed == true) return
        val js = """
            (function(){
              try {
                window.dispatchEvent(new Event('resize'));
                requestAnimationFrame(function(){
                  try { window.dispatchEvent(new Event('resize')); } catch(e) {}
                });
              } catch(e) {}
            })();
        """.trimIndent()
        runCatching { webView.evaluateJavascript(js, null) }
        webView.invalidate()

        state?.pendingResizeRunnable?.let { webView.removeCallbacks(it) }
        val delayed = Runnable {
            if (state?.destroyed == true) return@Runnable
            runCatching { webView.evaluateJavascript(js, null) }
            webView.invalidate()
        }
        if (state != null) state.pendingResizeRunnable = delayed
        webView.postDelayed(delayed, 180L)
    }

    /**
     * Limpa corretamente o WebView e seu FrameLayout hospedeiro para evitar vazamentos.
     */
    fun destroyHost(container: FrameLayout, webView: WebView, state: PreviewWebViewState? = null) {
        if (state != null) state.destroyed = true
        state?.pendingLayoutListener?.let {
            webView.removeOnLayoutChangeListener(it)
            state.pendingLayoutListener = null
        }
        state?.pendingResizeRunnable?.let {
            webView.removeCallbacks(it)
            state.pendingResizeRunnable = null
        }
        webView.stopLoading()
        webView.onPause()
        webView.loadUrl("about:blank")
        container.removeAllViews()
        webView.destroy()
    }

    /**
     * Intercepta requisições para `preview.crucible.local` e entrega o asset via LAN ou Relay E2E.
     * Quando `forcedViewportContent` é informado, reescreve a meta viewport do documento HTML principal;
     * caso contrário, garante ao menos um viewport mobile padrão se a página não declarar nenhum.
     */
    fun interceptRequest(
        repo: CrucibleRepository,
        runId: String,
        instId: String,
        request: WebResourceRequest?,
        forcedViewportContent: String? = null,
        onMainFrameError: ((String) -> Unit)? = null,
    ): WebResourceResponse? {
        val uri = request?.url ?: return null
        if (uri.host != PREVIEW_HOST) return null
        val isMainFrame = request.isForMainFrame
        val rel = resolveRelativePath(uri, runId, instId)
            ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        return try {
            val resp = runBlocking(Dispatchers.IO) { repo.fetchPreviewAsset(runId, instId, rel) }
            val rawCt = resp.contentType()
            val mime = resolveMime(rawCt, rel)
            val charsetMatch = Regex("""charset\s*=\s*([^;\s]+)""", RegexOption.IGNORE_CASE).find(rawCt)
            val charset = charsetMatch?.groupValues?.getOrNull(1)?.trim('"')?.ifBlank { null } ?: "utf-8"
            val bodyBytes = if (
                resp.status in 200..299 &&
                isMainFrame &&
                mime.equals("text/html", ignoreCase = true)
            ) {
                val html = String(resp.body, Charsets.UTF_8)
                val adjusted = if (forcedViewportContent != null) {
                    rewriteHtmlViewport(html, forcedViewportContent)
                } else {
                    ensureHtmlViewport(html)
                }
                adjusted.toByteArray(Charsets.UTF_8)
            } else {
                resp.body
            }
            if (isMainFrame && resp.status !in 200..299) {
                onMainFrameError?.invoke("HTTP ${resp.status}")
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
            if (isMainFrame) {
                onMainFrameError?.invoke(e.message ?: "Falha ao carregar preview")
            }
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
