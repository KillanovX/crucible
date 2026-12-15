package com.killanovx.crucible

import com.killanovx.crucible.ui.components.PreviewWebViewHelper
import com.killanovx.crucible.util.Formatters
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PreviewWebViewHelperTest {

    @Test
    fun resolveMimeFallsBackFromOctetStream() {
        assertEquals("text/html", PreviewWebViewHelper.resolveMime("application/octet-stream", "index.html"))
        assertEquals("text/javascript", PreviewWebViewHelper.resolveMime("", "src/game.js"))
        assertEquals("text/css", PreviewWebViewHelper.resolveMime("text/css; charset=utf-8", "styles.css"))
        assertEquals("image/svg+xml", PreviewWebViewHelper.resolveMime("application/octet-stream", "logo.svg"))
    }

    @Test
    fun buildPreviewUrlEncodesSpecialCharactersPerSegment() {
        val url = PreviewWebViewHelper.buildPreviewUrl("run 1", "inst#a", "sub dir/meu jogo.html")
        assertEquals(
            "https://preview.crucible.local/runs/run%201/inst%23a/sub%20dir/meu%20jogo.html",
            url,
        )
    }

    @Test
    fun buildDesktopViewportContentComputesExactScale() {
        // 960px a density 3.0 = 320dp -> 320 / 1280 = 0.2500
        assertEquals(
            "width=1280, initial-scale=0.2500",
            PreviewWebViewHelper.buildDesktopViewportContent(viewWidthPx = 960, density = 3.0f),
        )
        // Fallback quando largura ainda não está disponível
        assertEquals(
            "width=1280",
            PreviewWebViewHelper.buildDesktopViewportContent(viewWidthPx = 0, density = 3.0f),
        )
    }

    @Test
    fun rewriteHtmlViewportReplacesExistingMetaTag() {
        val html = """
            <!doctype html>
            <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <title>Neon Breaker</title>
            </head>
            <body><canvas id="c"></canvas></body>
            </html>
        """.trimIndent()

        val rewritten = PreviewWebViewHelper.rewriteHtmlViewport(html, "width=1280, initial-scale=0.2781")
        assertTrue(rewritten.contains("""<meta name="viewport" content="width=1280, initial-scale=0.2781">"""))
        assertFalse(rewritten.contains("device-width"))
    }

    @Test
    fun rewriteHtmlViewportInjectsInsideHeadWhenMissing() {
        val html = "<html><head><title>Game</title></head><body>Hi</body></html>"
        val rewritten = PreviewWebViewHelper.rewriteHtmlViewport(html, "width=1280")
        assertTrue(rewritten.contains("<head>\n<meta name=\"viewport\" content=\"width=1280\">\n<title>Game</title>"))
    }

    @Test
    fun rewriteHtmlViewportHandlesFragmentWithoutHead() {
        val html = "<canvas id='game'></canvas><script>start()</script>"
        val rewritten = PreviewWebViewHelper.rewriteHtmlViewport(html, "width=1280")
        assertTrue(rewritten.startsWith("""<meta name="viewport" content="width=1280">"""))
    }

    @Test
    fun ensureHtmlViewportInjectsMobileDefaultOnlyWhenMissing() {
        val withoutMeta = "<html><head><title>Breaker</title></head><body><canvas></canvas></body></html>"
        val injected = PreviewWebViewHelper.ensureHtmlViewport(withoutMeta)
        assertTrue(injected.contains("""<meta name="viewport" content="width=device-width, initial-scale=1.0">"""))

        val withMeta = """<html><head><meta name="viewport" content="width=640"></head><body></body></html>"""
        assertEquals(withMeta, PreviewWebViewHelper.ensureHtmlViewport(withMeta))
    }

    @Test
    fun buildKeyEventJsDispatchesOnceWithExpectedFields() {
        val js = PreviewWebViewHelper.buildKeyEventJs("keydown", " ", "Space", 32)
        assertTrue(js.contains("new KeyboardEvent('keydown'"))
        assertTrue(js.contains("key: ' '"))
        assertTrue(js.contains("code: 'Space'"))
        assertTrue(js.contains("keyCode: 32"))
        // Deve despachar em um único alvo com bubbles=true (evita disparo duplo em window)
        assertFalse(js.contains("fire(document);\n"))
    }

    @Test
    fun formatModelDisplayLabelNormalizesOpenCodeIdsAndPreservesReadableNames() {
        assertEquals(
            "DeepSeek V4.1 Flash Free",
            Formatters.formatModelDisplayLabel("opencode/deepseek-v4.1-flash-free", "opencode/deepseek-v4.1-flash-free"),
        )
        assertEquals(
            "Claude Opus 5.5",
            Formatters.formatModelDisplayLabel("", "anthropic/claude-opus-5-5"),
        )
        assertEquals(
            "GPT-6 Luna",
            Formatters.formatModelDisplayLabel("openai/gpt-6-luna", "openai/gpt-6-luna"),
        )
        assertEquals(
            "DeepSeek V4.1 Flash Free",
            Formatters.formatModelDisplayLabel("openrouter/deepseek/deepseek-v4.1-flash:free", "openrouter/deepseek/deepseek-v4.1-flash:free"),
        )
        assertEquals(
            "Gemini 3.1 Pro",
            Formatters.formatModelDisplayLabel("google/gemini-3.1-pro#high", "google/gemini-3.1-pro#high"),
        )
        assertEquals(
            "Gemini 4 Hydrogen",
            Formatters.formatModelDisplayLabel("Gemini 4 Hydrogen", "gemini-4-hydrogen"),
        )
        assertEquals(
            "GPT-6-Luna",
            Formatters.formatModelDisplayLabel("GPT-6-Luna", "gpt-6-luna"),
        )
    }
}
