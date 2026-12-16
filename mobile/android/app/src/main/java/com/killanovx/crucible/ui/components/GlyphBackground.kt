package com.killanovx.crucible.ui.components

import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.sin
import kotlin.random.Random

private const val GLYPH_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
private const val DRIFT_X = -30f
private const val DRIFT_Y = 12f

private data class GlyphSeedState(
    val timeOffset: Float,
    val driftOffsetX: Float,
    val driftOffsetY: Float,
    val seedOffsetX: Float,
    val seedOffsetY: Float,
    val speedFactor: Float,
)

private fun glyphFract(x: Float): Float = x - floor(x)

private fun glyphHash(px: Float, py: Float): Float {
    val dot = px * 127.1f + py * 311.7f
    return glyphFract(sin(dot) * 43758.5453f)
}

private fun glyphSmoothNoise(px: Float, py: Float): Float {
    val ix = floor(px)
    val iy = floor(py)
    val fx = px - ix
    val fy = py - iy
    val ux = fx * fx * (3f - 2f * fx)
    val uy = fy * fy * (3f - 2f * fy)
    val a = glyphHash(ix, iy)
    val b = glyphHash(ix + 1f, iy)
    val c = glyphHash(ix, iy + 1f)
    val d = glyphHash(ix + 1f, iy + 1f)
    val ab = a + (b - a) * ux
    val cd = c + (d - c) * ux
    return ab + (cd - ab) * uy
}

private fun glyphSmoothstep(edge0: Float, edge1: Float, x: Float): Float {
    val t = ((x - edge0) / (edge1 - edge0)).coerceIn(0f, 1f)
    return t * t * (3f - 2f * t)
}

/**
 * Nuvem animada de glifos monoespaçados para thumbnails de instâncias em execução.
 * Port fiel de public/glyph-background.js (nuvem orgânica com ruído suave, deriva diagonal e
 * ciclos de caracteres independentes por card), renderizado sem alocações por frame.
 */
@Composable
fun GlyphCloudBackground(
    modifier: Modifier = Modifier,
    seed: Any? = null,
    fontSize: Dp = 10.dp,
    rest: Float = 0.08f,
    haze: Float = 0.36f,
    color: Color = LocalCrucibleColors.current.text,
) {
    val density = LocalDensity.current
    val fontSizePx = with(density) { fontSize.toPx() }
    val densityScale = density.density.coerceAtLeast(1f)

    val seedState = remember(seed) {
        val rng = if (seed != null) {
            Random(seed.hashCode().toLong() xor System.nanoTime())
        } else {
            Random.Default
        }
        GlyphSeedState(
            timeOffset = rng.nextFloat() * 600f,
            driftOffsetX = (rng.nextFloat() - 0.5f) * 4000f,
            driftOffsetY = (rng.nextFloat() - 0.5f) * 4000f,
            seedOffsetX = rng.nextFloat() * 1000f,
            seedOffsetY = rng.nextFloat() * 1000f,
            speedFactor = 0.88f + rng.nextFloat() * 0.24f,
        )
    }

    var elapsedSec by remember(seed) { mutableFloatStateOf(0f) }

    LaunchedEffect(seed) {
        var lastNanos = 0L
        var accumNanos = 0L
        val frameStepNanos = 33_333_333L // ~30fps: fluido e econômico em bateria
        while (true) {
            withFrameNanos { frameNanos ->
                if (lastNanos != 0L) {
                    val delta = (frameNanos - lastNanos).coerceIn(0L, 64_000_000L)
                    accumNanos += delta
                    if (accumNanos >= frameStepNanos) {
                        elapsedSec += accumNanos / 1_000_000_000f
                        accumNanos = 0L
                    }
                }
                lastNanos = frameNanos
            }
        }
    }

    val paint = remember {
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = Typeface.MONOSPACE
            textAlign = Paint.Align.CENTER
        }
    }
    val charBuf = remember { CharArray(1) }
    val baseRgb = color.toArgb() and 0x00FFFFFF

    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        if (w <= 0f || h <= 0f) return@Canvas

        paint.textSize = fontSizePx
        val cellW = (paint.measureText("0")).coerceAtLeast(fontSizePx * 0.62f)
        val cellH = (fontSizePx * 1.25f).coerceAtLeast(1f)
        val cols = (w / cellW).toInt() + 1
        val rows = (h / cellH).toInt() + 1
        val fm = paint.fontMetrics
        val baselineOffset = cellH * 0.5f - (fm.ascent + fm.descent) * 0.5f

        val animSec = elapsedSec * seedState.speedFactor
        val t = animSec + seedState.timeOffset
        val driftX = seedState.driftOffsetX + DRIFT_X * animSec
        val driftY = seedState.driftOffsetY + DRIFT_Y * animSec
        val charCount = GLYPH_CHARS.length.toFloat()

        drawIntoCanvas { canvas ->
            val native = canvas.nativeCanvas
            for (row in 0 until rows) {
                val pyDp = (row + 0.5f) * cellH / densityScale
                val dy = pyDp - driftY
                val drawY = row * cellH + baselineOffset
                val seededY = row.toFloat() + seedState.seedOffsetY

                for (col in 0 until cols) {
                    val pxDp = (col + 0.5f) * cellW / densityScale
                    val dx = pxDp - driftX

                    val qx = 0.82f * dx - 0.57f * dy
                    val qy = 0.57f * dx + 0.82f * dy

                    val blob = glyphSmoothNoise(qx / 140f + t * 0.04f, qy / 80f) * 0.62f +
                        glyphSmoothNoise(qx / 62f + 3.7f, qy / 36f + t * 0.06f) * 0.38f
                    val grain = glyphSmoothNoise(qx / 30f + t * 0.2f, qy / 14f + 7.3f)
                    val cloud = blob * (0.82f + 0.24f * grain)
                    val mask = glyphSmoothstep(0.47f, 0.84f, cloud).pow(2.6f)

                    val alphaFrac = (rest + haze * mask).coerceIn(0f, 1f)
                    if (alphaFrac < 0.02f) continue

                    val seededX = col.toFloat() + seedState.seedOffsetX
                    val cellSeed = glyphHash(seededX, seededY)
                    val epoch = floor(t * 0.08f * (0.4f + cellSeed) + cellSeed * 97f)
                    val charIdx = floor(
                        glyphHash(seededX + epoch * 0.137f, seededY + epoch * 0.137f) * charCount
                    ).toInt().coerceIn(0, GLYPH_CHARS.length - 1)

                    charBuf[0] = GLYPH_CHARS[charIdx]
                    val aInt = (alphaFrac * 255f).toInt().coerceIn(0, 255)
                    paint.color = (aInt shl 24) or baseRgb
                    native.drawText(charBuf, 0, 1, (col + 0.5f) * cellW, drawY, paint)
                }
            }
        }
    }
}
