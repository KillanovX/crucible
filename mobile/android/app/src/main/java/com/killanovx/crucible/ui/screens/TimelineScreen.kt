package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.TimelineResponse
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters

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
                .background(c.surface)
                .padding(horizontal = CrucibleDimens.s3, vertical = CrucibleDimens.s2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DnaTextButton("Voltar", onClick = onBack)
            Text(
                text = "Linha do tempo · $title",
                style = CrucibleType.h3,
                color = c.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(horizontal = CrucibleDimens.s2),
            )
        }
        HorizontalDivider(color = c.border)

        if (loading) {
            Text("Carregando linha do tempo…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }
        if (error != null) {
            Text(error!!, style = CrucibleType.small, color = c.danger, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }

        val events = data?.events.orEmpty()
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
                        horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
                    ) {
                        DnaMetric("Tempo total", Formatters.fmtDur(summary.totalMs), "${summary.calls} chamadas", Modifier.weight(1f))
                        DnaMetric("Modelo", Formatters.fmtDur(summary.modelMs), "Ferramentas: ${Formatters.fmtDur(summary.toolMs)}", Modifier.weight(1f))
                    }
                }
            }

            if (events.isEmpty()) {
                item {
                    Text("Nenhuma chamada de ferramenta registrada nesta execução.", style = CrucibleType.small, color = c.textMuted)
                }
            } else {
                itemsIndexed(events) { _, ev ->
                    DnaPanel {
                        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    text = ev.name.ifBlank { ev.kind },
                                    style = CrucibleType.h3,
                                    color = if (ev.err) c.danger else c.text,
                                )
                                Text(
                                    text = "${Formatters.fmtClock(ev.t)} · ${Formatters.fmtDur(ev.dur)}",
                                    style = CrucibleType.numCaption,
                                    color = c.textMuted,
                                )
                            }
                            if (ev.detail.isNotBlank()) {
                                Text(ev.detail, style = CrucibleType.code, color = c.textSecondary, maxLines = 4, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
    }
}
