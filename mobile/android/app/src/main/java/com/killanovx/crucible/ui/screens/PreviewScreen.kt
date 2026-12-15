package com.killanovx.crucible.ui.screens

import android.annotation.SuppressLint
import android.view.MotionEvent
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.DesktopWindows
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Smartphone
import androidx.compose.material.icons.outlined.SportsEsports
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.ui.components.PreviewWebViewHelper
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors

/**
 * Preview isolado e interativo de saídas geradas por LLMs (HTML, CSS, JS, jogos Canvas/WebGL, imagens, SVG).
 * Usa origem sintética `https://preview.crucible.local` interceptada via shouldInterceptRequest,
 * buscando cada arquivo pelo CrucibleTransport (LAN ou Relay E2E).
 * Inclui alternância de viewport Mobile/Desktop (para layouts/jogos pensados para tela larga)
 * e barra opcional de controles de teclado virtuais (setas + Espaço + Enter) com suporte a segurar.
 */
@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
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
    val connState by repo.connectionState.collectAsState()
    val isConnected = connState.isConnected
    val startUrl = PreviewWebViewHelper.buildPreviewUrl(runId, instId, entryPath)
    val bgArgb = c.bg.toArgb()

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var desktopViewport by remember { mutableStateOf(false) }
    var showControls by remember { mutableStateOf(false) }
    var hadError by remember(runId, instId, entryPath) { mutableStateOf(false) }

    fun sendKey(eventType: String, key: String, code: String, keyCode: Int) {
        val js = PreviewWebViewHelper.buildKeyEventJs(eventType, key, code, keyCode)
        webViewRef?.evaluateJavascript(js, null)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
            .navigationBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.bg)
                .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f).padding(end = 8.dp),
            ) {
                PreviewHeaderIconButton(
                    icon = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = "Voltar",
                    active = false,
                    onClick = onBack,
                )
                Text(
                    text = "Preview · $title",
                    style = CrucibleType.h2,
                    color = c.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                PreviewHeaderIconButton(
                    icon = if (desktopViewport) Icons.Outlined.DesktopWindows else Icons.Outlined.Smartphone,
                    contentDescription = if (desktopViewport) "Modo Desktop (1280px)" else "Modo Mobile",
                    active = desktopViewport,
                    onClick = { desktopViewport = !desktopViewport },
                )
                PreviewHeaderIconButton(
                    icon = Icons.Outlined.SportsEsports,
                    contentDescription = if (showControls) "Ocultar controles" else "Mostrar controles de teclado",
                    active = showControls,
                    onClick = { showControls = !showControls },
                )
                PreviewHeaderIconButton(
                    icon = Icons.Outlined.Refresh,
                    contentDescription = "Recarregar",
                    active = false,
                    onClick = { webViewRef?.reload() },
                )
            }
        }

        AndroidView(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(horizontal = CrucibleDimens.s3)
                .padding(bottom = if (showControls) CrucibleDimens.s2 else CrucibleDimens.s3)
                .clip(RoundedCornerShape(CrucibleDimens.rLg))
                .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rLg)),
            factory = { ctx ->
                WebView(ctx).apply {
                    setBackgroundColor(bgArgb)
                    PreviewWebViewHelper.configureSettings(
                        this,
                        interactive = true,
                        overviewScale = desktopViewport,
                    )
                    webChromeClient = WebChromeClient()

                    // Garante que gestos de toque/arraste (ex.: mover raquete ou clicar em canvas)
                    // cheguem diretamente ao jogo sem serem interceptados pelo contêiner Compose.
                    setOnTouchListener { v, event ->
                        v.parent?.requestDisallowInterceptTouchEvent(true)
                        if (event.action == MotionEvent.ACTION_DOWN && !v.hasFocus()) {
                            v.requestFocus()
                        }
                        false
                    }

                    webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                            val isDesktop = view?.tag?.toString()?.split('|')?.getOrNull(1) == "true"
                            return PreviewWebViewHelper.interceptRequest(
                                repo = repo,
                                runId = runId,
                                instId = instId,
                                request = request,
                                forcedViewportContent = if (isDesktop) "width=1280" else null,
                                onLoadError = { hadError = true },
                            ) ?: super.shouldInterceptRequest(view, request)
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            super.onPageFinished(view, url)
                            view?.requestFocus()
                        }
                    }

                    tag = "$startUrl|$desktopViewport|$isConnected"
                    webViewRef = this
                    onResume()
                    loadUrl(startUrl)
                }
            },
            update = { webView ->
                webView.setBackgroundColor(bgArgb)
                val desiredTag = "$startUrl|$desktopViewport|$isConnected"
                val prevTag = webView.tag?.toString()
                if (prevTag != desiredTag) {
                    val prevParts = prevTag?.split('|').orEmpty()
                    val prevUrl = prevParts.getOrNull(0)
                    val prevDesktop = prevParts.getOrNull(1) == "true"
                    webView.tag = desiredTag
                    webView.settings.loadWithOverviewMode = desktopViewport
                    if (prevUrl != startUrl || prevDesktop != desktopViewport || (isConnected && hadError)) {
                        hadError = false
                        webView.onResume()
                        webView.loadUrl(startUrl)
                    }
                }
            },
            onRelease = { webView ->
                if (webViewRef === webView) webViewRef = null
                webView.stopLoading()
                webView.onPause()
                webView.loadUrl("about:blank")
                webView.destroy()
            },
        )

        if (showControls) {
            VirtualGameControlsBar(
                onKeyDown = { key, code, keyCode -> sendKey("keydown", key, code, keyCode) },
                onKeyUp = { key, code, keyCode -> sendKey("keyup", key, code, keyCode) },
            )
        }
    }
}

@Composable
private fun PreviewHeaderIconButton(
    icon: ImageVector,
    contentDescription: String,
    active: Boolean,
    onClick: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    Box(
        modifier = Modifier
            .size(38.dp)
            .clip(RoundedCornerShape(CrucibleDimens.rPill))
            .background(if (active) c.primary else c.surface)
            .border(1.dp, if (active) c.primary else c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = if (active) c.onPrimary else c.text,
            modifier = Modifier.size(18.dp),
        )
    }
}

@Composable
private fun VirtualGameControlsBar(
    onKeyDown: (key: String, code: String, keyCode: Int) -> Unit,
    onKeyUp: (key: String, code: String, keyCode: Int) -> Unit,
) {
    val c = LocalCrucibleColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = CrucibleDimens.s3)
            .padding(bottom = CrucibleDimens.s3)
            .clip(RoundedCornerShape(CrucibleDimens.rMd))
            .background(c.surface)
            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            HoldKeyIconButton(
                icon = Icons.Outlined.KeyboardArrowLeft,
                contentDescription = "Esquerda",
                onPress = { onKeyDown("ArrowLeft", "ArrowLeft", 37) },
                onRelease = { onKeyUp("ArrowLeft", "ArrowLeft", 37) },
            )
            HoldKeyIconButton(
                icon = Icons.Outlined.KeyboardArrowUp,
                contentDescription = "Cima",
                onPress = { onKeyDown("ArrowUp", "ArrowUp", 38) },
                onRelease = { onKeyUp("ArrowUp", "ArrowUp", 38) },
            )
            HoldKeyIconButton(
                icon = Icons.Outlined.KeyboardArrowDown,
                contentDescription = "Baixo",
                onPress = { onKeyDown("ArrowDown", "ArrowDown", 40) },
                onRelease = { onKeyUp("ArrowDown", "ArrowDown", 40) },
            )
            HoldKeyIconButton(
                icon = Icons.Outlined.KeyboardArrowRight,
                contentDescription = "Direita",
                onPress = { onKeyDown("ArrowRight", "ArrowRight", 39) },
                onRelease = { onKeyUp("ArrowRight", "ArrowRight", 39) },
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            HoldKeyTextButton(
                label = "Espaço",
                onPress = { onKeyDown(" ", "Space", 32) },
                onRelease = { onKeyUp(" ", "Space", 32) },
            )
            HoldKeyTextButton(
                label = "Enter",
                onPress = { onKeyDown("Enter", "Enter", 13) },
                onRelease = { onKeyUp("Enter", "Enter", 13) },
            )
        }
    }
}

@Composable
private fun HoldKeyIconButton(
    icon: ImageVector,
    contentDescription: String,
    onPress: () -> Unit,
    onRelease: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    var pressed by remember { mutableStateOf(false) }
    Box(
        modifier = Modifier
            .size(44.dp)
            .clip(RoundedCornerShape(CrucibleDimens.rSm))
            .background(if (pressed) c.primary else c.elevated)
            .border(1.dp, if (pressed) c.primary else c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rSm))
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    pressed = true
                    onPress()
                    try {
                        waitForUpOrCancellation()
                    } finally {
                        pressed = false
                        onRelease()
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = if (pressed) c.onPrimary else c.text,
            modifier = Modifier.size(22.dp),
        )
    }
}

@Composable
private fun HoldKeyTextButton(
    label: String,
    onPress: () -> Unit,
    onRelease: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    var pressed by remember { mutableStateOf(false) }
    Box(
        modifier = Modifier
            .height(44.dp)
            .widthIn(min = 60.dp)
            .clip(RoundedCornerShape(CrucibleDimens.rSm))
            .background(if (pressed) c.primary else c.elevated)
            .border(1.dp, if (pressed) c.primary else c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rSm))
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    pressed = true
                    onPress()
                    try {
                        waitForUpOrCancellation()
                    } finally {
                        pressed = false
                        onRelease()
                    }
                }
            }
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            style = CrucibleType.caption.copy(fontWeight = FontWeight.SemiBold),
            color = if (pressed) c.onPrimary else c.text,
            maxLines = 1,
        )
    }
}
