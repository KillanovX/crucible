package com.killanovx.crucible

import com.killanovx.crucible.ui.components.PreviewWebViewHelper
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

        val rewritten = PreviewWebViewHelper.rewriteHtmlViewport(html, "width=1280")
        assertTrue(rewritten.contains("""<meta name="viewport" content="width=1280">"""))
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
    fun buildKeyEventJsDispatchesOnceWithExpectedFields() {
        val js = PreviewWebViewHelper.buildKeyEventJs("keydown", " ", "Space", 32)
        assertTrue(js.contains("new KeyboardEvent('keydown'"))
        assertTrue(js.contains("key: ' '"))
        assertTrue(js.contains("code: 'Space'"))
        assertTrue(js.contains("keyCode: 32"))
        // Deve despachar em um único alvo com bubbles=true (evita disparo duplo em window)
        assertFalse(js.contains("fire(document);\n"))
    }
}
