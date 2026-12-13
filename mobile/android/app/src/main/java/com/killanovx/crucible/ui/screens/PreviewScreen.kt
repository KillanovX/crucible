package com.killanovx.crucible.ui.screens

import android.annotation.SuppressLint
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.viewinterop.AndroidView
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlinx.coroutines.runBlocking
import java.io.ByteArrayInputStream

/**
 * Preview isolado de saídas geradas por LLMs (HTML, CSS, JS, imagens, SVG).
 * Usa origem sintética `https://preview.crucible.local` interceptada via shouldInterceptRequest,
 * buscando cada arquivo pelo CrucibleTransport — funciona tanto no Wi-Fi local quanto no 5G pelo Relay E2E,
 * mantendo a barreira de isolamento CR-01 sem expor tokens ou APIs do app!
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PreviewScreen(
    repo: CrucibleRepository,
    runId: String,
    instId: String,
    entryPath: String,
    title: String,
    onBack: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val cleanEntry = entryPath.trimStart('/')
    val baseOrigin = "https://preview.crucible.local"
    val startUrl = "$baseOrigin/runs/$runId/$instId/$cleanEntry"
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.surface)
                .padding(horizontal = CrucibleDimens.s3, vertical = CrucibleDimens.s2),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DnaTextButton("Voltar", onClick = onBack)
            Text(
                text = "Preview · $title",
                style = CrucibleType.h3,
                color = c.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(horizontal = CrucibleDimens.s2),
            )
            DnaTextButton("Recarregar", onClick = { webViewRef?.reload() })
        }
        HorizontalDivider(color = c.border)

        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.useWideViewPort = true
                    settings.loadWithOverviewMode = true
                    settings.builtInZoomControls = true
                    settings.displayZoomControls = false

                    webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                            val uri = request?.url ?: return super.shouldInterceptRequest(view, request)
                            if (uri.host != "preview.crucible.local") return super.shouldInterceptRequest(view, request)
                            val path = uri.path ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                            val prefix = "/runs/$runId/$instId/"
                            val rel = if (path.startsWith(prefix)) path.removePrefix(prefix) else path.trimStart('/')
                            return try {
                                val resp = runBlocking { repo.fetchPreviewAsset(runId, instId, rel) }
                                val rawCt = resp.contentType()
                                val mime = rawCt.substringBefore(';').trim().ifBlank { guessMime(rel) }
                                val charset = rawCt.substringAfter("charset=", "").trim().ifBlank { "utf-8" }
                                WebResourceResponse(
                                    mime,
                                    charset,
                                    resp.status,
                                    if (resp.status in 200..299) "OK" else "Error",
                                    mapOf("Cache-Control" to "no-store"),
                                    ByteArrayInputStream(resp.body),
                                )
                            } catch (e: Exception) {
                                val msg = "Erro ao carregar preview: ${e.message}".toByteArray(Charsets.UTF_8)
                                WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", emptyMap(), ByteArrayInputStream(msg))
                            }
                        }
                    }

                    webViewRef = this
                    loadUrl(startUrl)
                }
            },
        )
    }
}

private fun guessMime(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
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
    else -> "text/plain"
}
