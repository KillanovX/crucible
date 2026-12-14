package com.killanovx.crucible

import com.killanovx.crucible.data.crypto.E2eCrypto
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.util.CardAspect
import com.killanovx.crucible.util.CardTheme
import com.killanovx.crucible.util.ReportCardOptions
import com.killanovx.crucible.util.ReportCardRenderer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportCardLayoutTest {
    private val json = E2eCrypto.json

    private fun sampleRun(instanceCount: Int = 3): RunDetail {
        val insts = (0 until instanceCount).map { idx ->
            val score = (9.0 - idx * 0.5)
            val est = idx == 1
            """
                {
                  "id": "inst-$idx",
                  "provider": "${if (idx % 2 == 0) "claude" else "codex"}",
                  "providerLabel": "${if (idx % 2 == 0) "Claude Code" else "Codex CLI"}",
                  "model": "model-$idx",
                  "modelLabel": "Model $idx",
                  "effort": "high",
                  "mode": "pure",
                  "status": "done",
                  "blindLabel": "Modelo ${('A'.code + idx).toChar()}",
                  "blindOrder": ${instanceCount - 1 - idx},
                  "score": $score,
                  "durationMs": ${45_000 + idx * 10_000},
                  "costUsd": ${if (est) "null" else "0.${12 + idx}"},
                  "costEstimate": ${if (est) "0.08" else "null"},
                  "verify": { "status": "done", "passed": 4, "total": 5 }
                }
            """.trimIndent()
        }.joinToString(",")
        return json.decodeFromString(
            """
            {
              "id": "run-card-1",
              "name": "Comparativo Pricing Card",
              "prompt": "Crie uma pagina moderna com contraste alto.",
              "createdAt": "2026-12-14T10:00:00.000Z",
              "instances": [$insts]
            }
            """.trimIndent()
        )
    }

    @Test
    fun landscapeAndPortraitRespectDimensionsAndRowCap() {
        val run = sampleRun(8)
        val landscape = ReportCardRenderer.computeReportCardLayout(
            run,
            ReportCardOptions(aspect = CardAspect.LANDSCAPE, theme = CardTheme.DARK, blind = false),
        )
        assertEquals(1200, landscape.width)
        assertEquals(675, landscape.height)
        assertEquals(6, landscape.rows.size)
        assertEquals(2, landscape.hiddenCount)

        val portrait = ReportCardRenderer.computeReportCardLayout(
            run,
            ReportCardOptions(aspect = CardAspect.PORTRAIT, theme = CardTheme.LIGHT, blind = false),
        )
        assertEquals(1080, portrait.width)
        assertEquals(1350, portrait.height)
        assertEquals(8, portrait.rows.size)
        assertEquals(0, portrait.hiddenCount)
    }

    @Test
    fun blindModeMasksIdentitiesAndHidesCostAndWinner() {
        val run = sampleRun(3)
        val layout = ReportCardRenderer.computeReportCardLayout(
            run,
            ReportCardOptions(aspect = CardAspect.LANDSCAPE, theme = CardTheme.DARK, blind = true),
        )
        assertEquals(3, layout.rows.size)
        assertFalse(layout.hasEstimatedCost)
        // Em ordem cega (blindOrder invertido 0,1,2 -> inst-2, inst-1, inst-0)
        assertEquals("Modelo C", layout.rows[0].title)
        layout.rows.forEach { row ->
            assertNull(row.provider)
            assertNull(row.costText)
            assertEquals("", row.subtitle)
            assertFalse(row.isWinner)
            assertFalse(row.scoreText.contains(".")) // PT-BR vírgula decimal
        }
    }

    @Test
    fun identifiedModeOrdersWinnerFirstAndUsesDecimalComma() {
        val run = sampleRun(3)
        val layout = ReportCardRenderer.computeReportCardLayout(
            run,
            ReportCardOptions(aspect = CardAspect.LANDSCAPE, theme = CardTheme.DARK, blind = false),
        )
        assertEquals("Model 0", layout.rows[0].title)
        assertTrue(layout.rows[0].isWinner)
        assertEquals("Nota 9,0", layout.rows[0].scoreText)
        assertEquals("claude", layout.rows[0].provider)
        assertTrue(layout.hasEstimatedCost)
        assertTrue(layout.rows[1].costText?.startsWith("~") == true)
        assertTrue(layout.rows[1].costText?.contains(",") == true)
    }
}
