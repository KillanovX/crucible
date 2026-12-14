package com.killanovx.crucible.util

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.TextPaint
import android.text.TextUtils
import androidx.annotation.DrawableRes
import androidx.compose.ui.graphics.toArgb
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.content.res.ResourcesCompat
import com.killanovx.crucible.R
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.ui.theme.DarkCrucibleColors
import com.killanovx.crucible.ui.theme.LightCrucibleColors
import java.io.File
import java.io.FileOutputStream
import java.util.Locale

enum class CardAspect(val width: Int, val height: Int, val label: String) {
    LANDSCAPE(1200, 675, "16:9"),
    PORTRAIT(1080, 1350, "4:5"),
}

enum class CardTheme(val label: String) {
    DARK("Escuro"),
    LIGHT("Claro"),
}

data class ReportCardOptions(
    val aspect: CardAspect = CardAspect.LANDSCAPE,
    val theme: CardTheme = CardTheme.DARK,
    val blind: Boolean = false,
)

data class ReportCardRowSpec(
    val title: String,
    val subtitle: String,
    val provider: String?,
    val scoreText: String,
    val testsText: String,
    val durText: String,
    val costText: String?,
    val barFraction: Float,
    val isWinner: Boolean,
)

data class ReportCardLayout(
    val width: Int,
    val height: Int,
    val headerTitle: String,
    val promptSnippet: String,
    val rows: List<ReportCardRowSpec>,
    val hiddenCount: Int,
    val hasEstimatedCost: Boolean,
    val footerDate: String,
)

object ReportCardRenderer {
    fun computeReportCardLayout(run: RunDetail, options: ReportCardOptions): ReportCardLayout {
        val indexed = run.instances.withIndex().toList()
        val ordered = if (options.blind) {
            indexed.sortedBy { it.value.blindOrder ?: it.index }
        } else {
            indexed.sortedWith(
                compareByDescending<IndexedValue<com.killanovx.crucible.data.model.RunInstance>> { it.value.score ?: -1.0 }
                    .thenByDescending { v ->
                        val ver = v.value.verify
                        if (ver != null && ver.total > 0) ver.passed.toDouble() / ver.total.toDouble() else -1.0
                    }
                    .thenBy { it.value.durationMs ?: Long.MAX_VALUE }
            )
        }

        val maxRows = if (options.aspect == CardAspect.LANDSCAPE) 6 else 10
        val visible = ordered.take(maxRows)
        val hiddenCount = (ordered.size - visible.size).coerceAtLeast(0)

        val winnerId = if (options.blind) {
            null
        } else {
            visible.firstOrNull { (_, inst) ->
                inst.status == "done" && (inst.score != null || (inst.verify?.total ?: 0) > 0)
            }?.value?.id
        }

        var hasEstimatedCost = false
        val rows = visible.mapIndexed { displayIdx, (origIdx, inst) ->
            val blindName = inst.blindLabel?.takeIf { it.isNotBlank() }
                ?: Formatters.blindLetter(inst.blindOrder ?: origIdx)
            val title = if (options.blind) blindName else inst.effectiveModelLabel()
            val subtitle = if (options.blind) {
                ""
            } else {
                buildList {
                    inst.effectiveProviderLabel().takeIf { it.isNotBlank() }?.let(::add)
                    if (inst.effort.isNotBlank()) add(inst.effort)
                    add(Formatters.modeLabel(inst.mode))
                    inst.variantLabel?.takeIf { it.isNotBlank() }?.let(::add)
                    if (inst.repTotal > 1) add("Rep ${inst.rep}/${inst.repTotal}")
                }.joinToString(" · ")
            }
            val scoreText = if (inst.score != null) "Nota ${Formatters.fmtScore(inst.score)}" else "Nota —"
            val testsText = inst.verify?.takeIf { it.total > 0 }?.let { "${it.passed}/${it.total} testes" }
                ?: Formatters.statusLabel(inst.status)
            val durText = Formatters.fmtDur(inst.durationMs)
            val costText = if (options.blind) {
                null
            } else {
                val est = inst.isCostEstimated()
                if (est && inst.effectiveCost() != null) hasEstimatedCost = true
                inst.effectiveCost()?.let { c -> (if (est) "~" else "") + Formatters.fmtUsd(c) }
            }
            val barFraction = when {
                inst.score != null -> (inst.score / 10.0).toFloat().coerceIn(0.08f, 1f)
                (inst.verify?.total ?: 0) > 0 -> (inst.verify!!.passed.toFloat() / inst.verify.total.toFloat()).coerceIn(0.08f, 1f)
                inst.status == "done" -> 0.30f
                else -> 0.08f
            }
            ReportCardRowSpec(
                title = title,
                subtitle = subtitle,
                provider = if (options.blind) null else inst.provider,
                scoreText = scoreText,
                testsText = testsText,
                durText = durText,
                costText = costText,
                barFraction = barFraction,
                isWinner = winnerId != null && inst.id == winnerId,
            )
        }

        val snippetRaw = run.prompt.replace(Regex("\\s+"), " ").trim()
        val snippet = if (snippetRaw.length > 160) snippetRaw.take(157) + "…" else snippetRaw

        return ReportCardLayout(
            width = options.aspect.width,
            height = options.aspect.height,
            headerTitle = run.displayName(),
            promptSnippet = snippet,
            rows = rows,
            hiddenCount = hiddenCount,
            hasEstimatedCost = hasEstimatedCost && !options.blind,
            footerDate = Formatters.fmtDate(run.createdAt),
        )
    }

    @DrawableRes
    private fun providerDrawable(providerKey: String?): Int? = when (providerKey?.lowercase(Locale.ROOT)) {
        "claude", "anthropic" -> R.drawable.ic_provider_claude
        "antigravity", "agy" -> R.drawable.ic_provider_antigravity
        "codex", "openai" -> R.drawable.ic_provider_openai
        "opencode" -> R.drawable.ic_provider_opencode
        "gemini", "google" -> R.drawable.ic_provider_gemini
        else -> null
    }

    fun renderBitmap(context: Context, run: RunDetail, options: ReportCardOptions): Bitmap {
        val layout = computeReportCardLayout(run, options)
        val palette = if (options.theme == CardTheme.DARK) DarkCrucibleColors else LightCrucibleColors
        val bmp = Bitmap.createBitmap(layout.width, layout.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)

        val bgColor = palette.bg.toArgb()
        val surfaceColor = palette.surface.toArgb()
        val fieldColor = palette.field.toArgb()
        val borderColor = palette.border.toArgb()
        val strongColor = palette.borderStrong.toArgb()
        val textColor = palette.text.toArgb()
        val secondaryColor = palette.textSecondary.toArgb()
        val mutedColor = palette.textMuted.toArgb()
        val barFillColor = palette.primary.toArgb()

        val soraSemi = ResourcesCompat.getFont(context, R.font.sora_semibold) ?: Typeface.DEFAULT_BOLD
        val soraReg = ResourcesCompat.getFont(context, R.font.sora_regular) ?: Typeface.DEFAULT
        val monoMed = ResourcesCompat.getFont(context, R.font.geist_mono_medium) ?: Typeface.MONOSPACE

        canvas.drawColor(bgColor)

        val pad = if (options.aspect == CardAspect.LANDSCAPE) 52f else 56f
        val innerRect = RectF(pad, pad, layout.width - pad, layout.height - pad)
        val cardRadius = 28f
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = surfaceColor }
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = borderColor
            style = Paint.Style.STROKE
            strokeWidth = 2f
        }
        canvas.drawRoundRect(innerRect, cardRadius, cardRadius, fillPaint)
        canvas.drawRoundRect(innerRect, cardRadius, cardRadius, strokePaint)

        val contentLeft = innerRect.left + 44f
        val contentRight = innerRect.right - 44f
        val contentWidth = contentRight - contentLeft

        // Cabeçalho com símbolo Par + Crucible + badge modo cego
        var cursorY = innerRect.top + 42f
        drawParLogo(canvas, contentLeft, cursorY, 26f, textColor)

        val brandPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = soraSemi
            textSize = 24f
            color = textColor
        }
        canvas.drawText("Crucible", contentLeft + 38f, cursorY + 20f, brandPaint)

        val modeText = if (options.blind) "Avaliação às cegas" else "${run.instances.size} instâncias"
        val badgePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = monoMed
            textSize = 18f
            color = mutedColor
            textAlign = Paint.Align.RIGHT
        }
        canvas.drawText(modeText, contentRight, cursorY + 19f, badgePaint)

        cursorY += 56f

        // Título truncado com segurança
        val titlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = soraSemi
            textSize = if (options.aspect == CardAspect.LANDSCAPE) 32f else 36f
            color = textColor
        }
        val ellipsizedTitle = TextUtils.ellipsize(layout.headerTitle, titlePaint, contentWidth, TextUtils.TruncateAt.END).toString()
        canvas.drawText(ellipsizedTitle, contentLeft, cursorY + titlePaint.textSize * 0.85f, titlePaint)
        cursorY += titlePaint.textSize + 14f

        // Snippet do prompt
        if (layout.promptSnippet.isNotBlank()) {
            val snipPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                typeface = soraReg
                textSize = 20f
                color = secondaryColor
            }
            val ellipsizedSnip = TextUtils.ellipsize(layout.promptSnippet, snipPaint, contentWidth, TextUtils.TruncateAt.END).toString()
            canvas.drawText(ellipsizedSnip, contentLeft, cursorY + snipPaint.textSize * 0.85f, snipPaint)
            cursorY += snipPaint.textSize + 24f
        } else {
            cursorY += 16f
        }

        // Linhas comparativas
        val footerAreaH = 54f
        val availableListH = (innerRect.bottom - footerAreaH - cursorY - 12f).coerceAtLeast(120f)
        val rowCount = layout.rows.size.coerceAtLeast(1)
        val rowGap = 12f
        val maxRowH = if (options.aspect == CardAspect.LANDSCAPE) 62f else 82f
        val rowH = ((availableListH - rowGap * (rowCount - 1)) / rowCount).coerceIn(48f, maxRowH)

        val rowTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = soraSemi
            textSize = if (rowH >= 64f) 22f else 19f
            color = textColor
        }
        val rowSubPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = soraReg
            textSize = if (rowH >= 64f) 16f else 14f
            color = mutedColor
        }
        val monoPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = monoMed
            textSize = if (rowH >= 64f) 18f else 16f
            color = textColor
            textAlign = Paint.Align.RIGHT
        }
        val monoSubPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = monoMed
            textSize = if (rowH >= 64f) 16f else 14f
            color = secondaryColor
            textAlign = Paint.Align.RIGHT
        }

        layout.rows.forEachIndexed { idx, row ->
            val top = cursorY + idx * (rowH + rowGap)
            val rect = RectF(contentLeft, top, contentRight, top + rowH)
            val rowFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fieldColor }
            canvas.drawRoundRect(rect, 16f, 16f, rowFill)
            if (row.isWinner) {
                val winBorder = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = strongColor
                    style = Paint.Style.STROKE
                    strokeWidth = 2f
                }
                canvas.drawRoundRect(rect, 16f, 16f, winBorder)
            }

            // Barra de progresso sutil na borda inferior da linha
            val barLeft = rect.left + 16f
            val barRight = rect.right - 16f
            val barTop = rect.bottom - 7f
            val trackRect = RectF(barLeft, barTop, barRight, barTop + 3f)
            val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = borderColor }
            canvas.drawRoundRect(trackRect, 1.5f, 1.5f, trackPaint)
            val fillRect = RectF(barLeft, barTop, barLeft + (barRight - barLeft) * row.barFraction, barTop + 3f)
            val meterPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = barFillColor }
            canvas.drawRoundRect(fillRect, 1.5f, 1.5f, meterPaint)

            var labelX = rect.left + 18f
            val iconRes = providerDrawable(row.provider)
            if (iconRes != null) {
                ContextCompat.getDrawable(context, iconRes)?.mutate()?.let { drawable ->
                    val iconSize = 24
                    val iy = (rect.centerY() - iconSize / 2f - 2f).toInt()
                    val ix = labelX.toInt()
                    drawable.setTint(textColor)
                    drawable.setBounds(ix, iy, ix + iconSize, iy + iconSize)
                    drawable.draw(canvas)
                    labelX += iconSize + 14f
                }
            }

            val metricsWidth = 340f
            val labelMaxW = (rect.right - metricsWidth - labelX - 16f).coerceAtLeast(120f)
            val displayTitle = if (row.isWinner) "${row.title} · Líder" else row.title
            val titleOut = TextUtils.ellipsize(displayTitle, rowTitlePaint, labelMaxW, TextUtils.TruncateAt.END).toString()

            if (row.subtitle.isNotBlank() && rowH >= 56f) {
                val titleBaseline = rect.top + rowH * 0.44f
                val subBaseline = rect.top + rowH * 0.74f
                canvas.drawText(titleOut, labelX, titleBaseline, rowTitlePaint)
                val subOut = TextUtils.ellipsize(row.subtitle, rowSubPaint, labelMaxW, TextUtils.TruncateAt.END).toString()
                canvas.drawText(subOut, labelX, subBaseline, rowSubPaint)
            } else {
                val centerBaseline = rect.centerY() + rowTitlePaint.textSize * 0.28f - 2f
                canvas.drawText(titleOut, labelX, centerBaseline, rowTitlePaint)
            }

            val rightX = rect.right - 20f
            val topMetric = listOfNotNull(row.scoreText, row.testsText).joinToString(" · ")
            val bottomMetric = listOfNotNull(row.durText, row.costText).joinToString(" · ")
            val topMetricY = rect.top + rowH * 0.44f
            val botMetricY = rect.top + rowH * 0.74f
            canvas.drawText(topMetric, rightX, topMetricY, monoPaint)
            canvas.drawText(bottomMetric, rightX, botMetricY, monoSubPaint)
        }

        // Rodapé
        val footerY = innerRect.bottom - 24f
        val footerPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = soraReg
            textSize = 17f
            color = mutedColor
        }
        val leftParts = buildList {
            if (layout.hiddenCount > 0) add("+${layout.hiddenCount} outras")
            if (layout.hasEstimatedCost) add("~ custo estimado por tokens")
            add(layout.footerDate)
        }
        canvas.drawText(leftParts.joinToString(" · "), contentLeft, footerY, footerPaint)

        val rightFooter = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = monoMed
            textSize = 16f
            color = mutedColor
            textAlign = Paint.Align.RIGHT
        }
        canvas.drawText("crucible", contentRight, footerY, rightFooter)

        return bmp
    }

    private fun drawParLogo(canvas: Canvas, left: Float, top: Float, size: Float, color: Int) {
        val sx = size / 29f
        val sy = size / 24f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.FILL
        }
        val p1 = Path().apply {
            moveTo(left + 6.5f * sx, top)
            lineTo(left + 17f * sx, top)
            lineTo(left + 10.5f * sx, top + 24f * sy)
            lineTo(left, top + 24f * sy)
            close()
        }
        val p2 = Path().apply {
            moveTo(left + 19f * sx, top + 8f * sy)
            lineTo(left + 29f * sx, top + 8f * sy)
            lineTo(left + 24.7f * sx, top + 24f * sy)
            lineTo(left + 14.7f * sx, top + 24f * sy)
            close()
        }
        canvas.drawPath(p1, paint)
        canvas.drawPath(p2, paint)
    }

    fun writePngToCache(context: Context, bitmap: Bitmap, runId: String): Uri {
        val reportsDir = File(context.cacheDir, "reports").apply { mkdirs() }
        val cutoffMs = System.currentTimeMillis() - 24L * 60L * 60L * 1000L
        reportsDir.listFiles()?.forEach { f ->
            if (f.isFile && f.lastModified() < cutoffMs) {
                runCatching { f.delete() }
            }
        }
        val safeId = runId.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "card" }
        val outFile = File(reportsDir, "crucible-$safeId.png")
        FileOutputStream(outFile).use { fos ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, fos)
        }
        return FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", outFile)
    }

    fun saveCardToGallery(context: Context, bitmap: Bitmap, filename: String): Boolean {
        val safeName = filename.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "crucible-card.png" }
        val finalName = if (safeName.endsWith(".png", ignoreCase = true)) safeName else "$safeName.png"
        val resolver = context.contentResolver
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, finalName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Crucible")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
                val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return false
                resolver.openOutputStream(uri)?.use { out ->
                    if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)) return false
                } ?: return false
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                true
            } else {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, finalName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                }
                val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return false
                resolver.openOutputStream(uri)?.use { out ->
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                } ?: false
            }
        } catch (_: Exception) {
            false
        }
    }
}
