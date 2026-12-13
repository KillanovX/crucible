package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.TimelineEvent
import com.killanovx.crucible.data.model.TimelineResponse
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters

private data class TimelineDisplayRow(
    val title: String,
    val category: String,
    val detail: String,
    val offsetMs: Long,
    val durationMs: Long?,
    val isError: Boolean,
)

private fun buildTimelineDisplayRows(events: List<TimelineEvent>): List<TimelineDisplayRow> {
    if (events.isEmpty()) return emptyList()
    val baseT = events.minOf { it.t }
    val endById = events.filter { it.ev == "end" && !it.id.isNullOrBlank() }.associateBy { it.id!! }
    val out = mutableListOf<TimelineDisplayRow>()
    for (ev in events) {
        val offset = (ev.t - baseT).coerceAtLeast(0L)
        when (ev.ev) {
            "end" -> continue
            "turn-start" -> out.add(
                TimelineDisplayRow(
                    title = "Início do turno ${ev.turn + 1}",
                    category = "turno",
                    detail = "",
                    offsetMs = offset,
                    durationMs = null,
                    isError = false,
                )
            )
            "turn-end" -> out.add(
                TimelineDisplayRow(
                    title = "Fim do turno ${ev.turn + 1}",
                    category = if (ev.isError()) "erro" else "turno",
                    detail = ev.code?.let { "Código de saída $it" }.orEmpty(),
                    offsetMs = offset,
                    durationMs = null,
                    isError = ev.isError(),
                )
            )
            "start" -> {
                val end = ev.id?.let { endById[it] }
                val dur = end?.let { (it.t - ev.t).coerceAtLeast(0L) } ?: ev.dur.takeIf { it > 0 }
                out.add(
                    TimelineDisplayRow(
                        title = ev.name.ifBlank { "Ferramenta" },
                        category = ev.cat,
                        detail = ev.detail,
                        offsetMs = offset,
                        durationMs = dur,
                        isError = ev.isError() || (end?.isError() == true),
                    )
                )
            }
            "text" -> {
                if (ev.detail.isNotBlank()) {
                    out.add(
                        TimelineDisplayRow(
                            title = "Resposta do modelo",
                            category = "texto",
                            detail = ev.detail,
                            offsetMs = offset,
                            durationMs = null,
                            isError = false,
                        )
                    )
                }
            }
            else -> {
                out.add(
                    TimelineDisplayRow(
                        title = ev.name.ifBlank { ev.kind.ifBlank { ev.ev.ifBlank { "Evento" } } },
                        category = ev.cat,
                        detail = ev.detail,
                        offsetMs = offset,
                        durationMs = ev.dur.takeIf { it > 0 },
                        isError = ev.isError(),
                    )
                )
            }
        }
    }
    return out
}

@Composable
fun TimelineScreen(
    repo: CrucibleRepository,
    runId: String,
    instId: String,
    title: String,
    onBack: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    var data by remember { mutableStateOf<TimelineResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(runId, instId) {
        loading = true
        runCatching { repo.loadTimeline(runId, instId) }
            .onSuccess { data = it }
            .onFailure { error = it.message }
        loading = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.bg)
                .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(CrucibleDimens.rPill))
                    .background(c.surface)
                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                    .clickable(onClick = onBack),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Voltar", tint = c.text, modifier = Modifier.size(18.dp))
            }
            Text(
                text = "Linha do tempo · $title",
                style = CrucibleType.h2,
                color = c.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }

        if (loading) {
            Text("Carregando linha do tempo…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }
        if (error != null) {
            Text(error!!, style = CrucibleType.small, color = c.danger, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }

        val rows = remember(data) { buildTimelineDisplayRows(data?.events.orEmpty()) }
        val summary = data?.summary

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(CrucibleDimens.s4),
            verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
        ) {
            if (summary != null) {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        DnaMetric("Tempo total", Formatters.fmtDur(summary.totalMs), "${summary.calls} chamadas · ${summary.errors} erros", Modifier.weight(1f))
                        DnaMetric("Modelo", Formatters.fmtDur(summary.effectiveModelMs()), "Ferramentas: ${Formatters.fmtDur(summary.toolMs)}", Modifier.weight(1f))
                    }
                }
            }

            if (rows.isEmpty()) {
                item {
                    DnaPanel {
                        Text("Nenhuma chamada de ferramenta registrada nesta execução.", style = CrucibleType.small, color = c.textMuted)
                    }
                }
            } else {
                itemsIndexed(rows) { _, row ->
                    DnaPanel(padding = 16.dp) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text(
                                        text = row.title,
                                        style = CrucibleType.h3,
                                        color = if (row.isError) c.danger else c.text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    if (row.category.isNotBlank()) {
                                        Text(
                                            text = row.category,
                                            style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                            color = c.textMuted,
                                        )
                                    }
                                }
                                Text(
                                    text = buildString {
                                        append(Formatters.fmtClock(row.offsetMs))
                                        row.durationMs?.let { append(" · ${Formatters.fmtDur(it)}") }
                                    },
                                    style = CrucibleType.numCaption,
                                    color = c.textMuted,
                                )
                            }
                            if (row.detail.isNotBlank()) {
                                Text(row.detail, style = CrucibleType.code, color = c.textSecondary, maxLines = 4, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
    }
}
