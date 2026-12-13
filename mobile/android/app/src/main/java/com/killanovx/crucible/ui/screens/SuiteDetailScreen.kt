package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch

@Composable
fun SuiteDetailScreen(
    repo: CrucibleRepository,
    suiteId: String,
    onBack: () -> Unit,
    onOpenRun: (String) -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val suiteMap by repo.suiteDetails.collectAsState()
    val suite = suiteMap[suiteId]
    var loading by remember { mutableStateOf(suite == null) }
    var confirmDelete by remember { mutableStateOf(false) }

    LaunchedEffect(suiteId) {
        loading = suite == null
        runCatching { repo.loadSuiteDetail(suiteId) }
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
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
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
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(CrucibleDimens.rPill))
                    .background(c.surface)
                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                    .clickable { scope.launch { runCatching { repo.loadSuiteDetail(suiteId) } } },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Refresh, contentDescription = "Atualizar", tint = c.textSecondary, modifier = Modifier.size(18.dp))
            }
        }

        if (loading && suite == null) {
            Text("Carregando suíte…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }
        if (suite == null) {
            Text("Suíte não encontrada.", style = CrucibleType.body, color = c.danger, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }

        val isRunning = suite.runs.any { it.isRunning }
        val finishedRuns = suite.runs.count { !it.isRunning && !it.held && it.finishedAt != null }
        val totalCost = suite.runs.flatMap { it.instances }.mapNotNull { it.effectiveCost() }.sum()
        val board = remember(suite) { suite.effectiveBoard() }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(CrucibleDimens.s4),
            verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
        ) {
            item {
                Column(modifier = Modifier.padding(horizontal = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(suite.name.ifBlank { suite.id }, style = CrucibleType.h1, color = c.text)
                    Text(Formatters.fmtDateTime(suite.createdAt), style = CrucibleType.small, color = c.textMuted)
                }
            }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    DnaMetric("Prompts", "$finishedRuns/${suite.runs.size}", if (isRunning) "Rodando" else "Concluída", Modifier.weight(1f))
                    DnaMetric("Custo total", Formatters.fmtUsd(totalCost), "${board.size} configurações", Modifier.weight(1f))
                }
            }

            item {
                Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                    if (isRunning) {
                        DnaSecondaryButton("Cancelar suíte", onClick = {
                            scope.launch { runCatching { repo.cancelSuite(suite.id) } }
                        })
                    } else if (suite.cancelledAt != null || suite.runs.any { it.held }) {
                        DnaSecondaryButton("Retomar suíte", onClick = {
                            scope.launch { runCatching { repo.resumeSuite(suite.id) } }
                        })
                    }
                    if (!isRunning) {
                        DnaTextButton(
                            text = if (confirmDelete) "Confirmar exclusão?" else "Excluir suíte",
                            danger = true,
                            onClick = {
                                if (confirmDelete) {
                                    scope.launch {
                                        runCatching { repo.deleteSuite(suite.id) }.onSuccess { onBack() }
                                    }
                                } else confirmDelete = true
                            },
                        )
                    }
                }
            }

            if (board.isNotEmpty()) {
                item {
                    DnaPanel {
                        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                            Text("Placar por configuração", style = CrucibleType.h2, color = c.text)
                            board.forEachIndexed { idx, row ->
                                if (idx > 0) HorizontalDivider(color = c.border)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2),
                                    ) {
                                        if (row.provider.isNotBlank()) {
                                            ProviderIcon(row.provider, size = 16.dp)
                                        }
                                        Column {
                                            Text(row.modelLabel.ifBlank { row.key }, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("${row.providerLabel} · ${row.done}/${row.runs} ok", style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                                        }
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(Formatters.fmtUsd(row.totalCostUsd), style = CrucibleType.numBody, color = c.text)
                                        val sub = buildList {
                                            row.avgScore?.let { add("Nota ${Formatters.fmtScore(it)}") }
                                            row.verifyTotal?.takeIf { it > 0 }?.let { add("${row.verifyPassed ?: 0}/$it") }
                                            row.avgDurationMs?.let { add(Formatters.fmtDur(it)) }
                                        }.joinToString(" · ")
                                        if (sub.isNotBlank()) {
                                            Text(sub, style = CrucibleType.numCaption, color = c.textMuted)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            item {
                Text("Benchmarks da suíte", style = CrucibleType.h2, color = c.text, modifier = Modifier.padding(horizontal = 4.dp))
            }

            items(suite.runs, key = { it.id }) { run ->
                val done = run.instances.count { it.status == "done" }
                val st = when {
                    run.isRunning -> "running"
                    run.held -> "queued"
                    else -> "done"
                }
                val stLabel = when {
                    run.isRunning -> "Rodando · $done/${run.instances.size}"
                    run.held -> "Na fila"
                    else -> "$done/${run.instances.size} concluídas"
                }
                DnaPanel(onClick = { onOpenRun(run.id) }, padding = 16.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = run.displayName(),
                            style = CrucibleType.h3,
                            color = c.text,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2),
                        )
                        DnaStatusText(st, stLabel)
                    }
                }
            }

            item { Spacer(Modifier.height(CrucibleDimens.s6)) }
        }
    }
}
