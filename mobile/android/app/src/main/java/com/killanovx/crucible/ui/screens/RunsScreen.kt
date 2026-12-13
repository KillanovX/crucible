package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import com.killanovx.crucible.data.model.QuotaParser
import com.killanovx.crucible.data.model.RunSummary
import com.killanovx.crucible.data.model.SuiteSummary
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaProgressBar
import com.killanovx.crucible.ui.components.DnaSearchPill
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.components.QuotaRingsSection
import com.killanovx.crucible.ui.components.RunningPixelGrid
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch

@Composable
fun RunsScreen(
    repo: CrucibleRepository,
    onOpenRun: (String) -> Unit,
    onOpenSuite: (String) -> Unit,
    onNewBenchmark: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val runs by repo.runs.collectAsState()
    val suites by repo.suites.collectAsState()
    val folders by repo.folders.collectAsState()
    val quota by repo.quota.collectAsState()
    val config by repo.config.collectAsState()
    val refreshing by repo.isRefreshing.collectAsState()

    var tab by remember { mutableStateOf("runs") } // runs | suites
    var query by remember { mutableStateOf("") }
    var selectedFolderId by remember { mutableStateOf<String?>(null) }

    val quotaCards = remember(quota, config) {
        QuotaParser.parseProviderCards(
            quota = quota,
            config = config,
            formatReset = { Formatters.fmtReset(it) },
            formatCodexWindow = { Formatters.codexWindowLabel(it) },
        )
    }

    val folderItemIds = remember(folders, selectedFolderId, tab) {
        val f = folders.firstOrNull { it.id == selectedFolderId } ?: return@remember null
        val targetType = if (tab == "runs") "run" else "suite"
        f.items.filter { it.type == targetType }.map { it.id }.toSet()
    }

    val filteredRuns = remember(runs, query, folderItemIds) {
        val q = query.trim().lowercase()
        runs.filter { r ->
            (folderItemIds == null || r.id in folderItemIds) &&
                (q.isEmpty() || r.displayName().lowercase().contains(q) || r.prompt.lowercase().contains(q))
        }
    }

    val filteredSuites = remember(suites, query, folderItemIds) {
        val q = query.trim().lowercase()
        suites.filter { s ->
            (folderItemIds == null || s.id in folderItemIds) &&
                (q.isEmpty() || s.name.lowercase().contains(q))
        }
    }

    val activeRuns = remember(runs) { runs.filter { it.isRunning } }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
        contentPadding = PaddingValues(CrucibleDimens.s4),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
    ) {
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Benchmarks", style = CrucibleType.h1, color = c.text)
                    val totalRunning = activeRuns.size
                    val subtitle = if (totalRunning > 0) {
                        "$totalRunning em andamento · ${runs.size} no total"
                    } else {
                        "${runs.size} benchmarks · ${suites.size} suítes"
                    }
                    Text(subtitle, style = CrucibleType.small, color = c.textMuted)
                }
                DnaSecondaryButton(
                    text = if (refreshing) "Atualizando…" else "Atualizar",
                    enabled = !refreshing,
                    onClick = { scope.launch { repo.refreshAll() } },
                )
            }
        }

        // Anéis de cota estilo barra lateral do Desktop
        if (quotaCards.isNotEmpty()) {
            item {
                QuotaRingsSection(cards = quotaCards)
            }
        }

        if (activeRuns.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                    Text("Em andamento no PC", style = CrucibleType.h3, color = c.text, modifier = Modifier.padding(horizontal = 4.dp))
                    activeRuns.forEach { run ->
                        RunCard(run = run, onClick = { onOpenRun(run.id) })
                    }
                }
            }
        }

        item {
            DnaSegmentedControl(
                options = listOf("runs" to "Benchmarks (${runs.size})", "suites" to "Suítes (${suites.size})"),
                selectedKey = tab,
                onSelect = { tab = it },
                surfaceContainer = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        item {
            DnaSearchPill(
                value = query,
                onValueChange = { query = it },
                placeholder = if (tab == "runs") "Buscar benchmark ou prompt" else "Buscar suíte",
            )
        }

        if (folders.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                ) {
                    FolderChip(
                        label = "Todos",
                        selected = selectedFolderId == null,
                        onClick = { selectedFolderId = null },
                    )
                    folders.forEach { f ->
                        FolderChip(
                            label = f.name,
                            selected = selectedFolderId == f.id,
                            onClick = { selectedFolderId = if (selectedFolderId == f.id) null else f.id },
                        )
                    }
                }
            }
        }

        if (tab == "runs") {
            if (filteredRuns.isEmpty()) {
                item {
                    DnaPanel {
                        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                            Text("Nenhum benchmark encontrado.", style = CrucibleType.body, color = c.textSecondary)
                            MetallicPillButton("Novo benchmark", onClick = onNewBenchmark)
                        }
                    }
                }
            } else {
                items(filteredRuns, key = { it.id }) { run ->
                    RunCard(run = run, onClick = { onOpenRun(run.id) })
                }
            }
        } else {
            if (filteredSuites.isEmpty()) {
                item {
                    DnaPanel {
                        Text("Nenhuma suíte encontrada. Crie uma na aba Novo.", style = CrucibleType.body, color = c.textSecondary)
                    }
                }
            } else {
                items(filteredSuites, key = { it.id }) { suite ->
                    SuiteCard(suite = suite, onClick = { onOpenSuite(suite.id) })
                }
            }
        }

        item { Spacer(Modifier.height(CrucibleDimens.s4)) }
    }
}

@Composable
private fun FolderChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val c = LocalCrucibleColors.current
    val shape = RoundedCornerShape(CrucibleDimens.rPill)
    Box(
        modifier = Modifier
            .clip(shape)
            .background(if (selected) c.primary else c.surface)
            .border(1.dp, if (selected) c.primary else c.surfaceBorder, shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
    ) {
        Text(
            text = label,
            style = CrucibleType.caption.copy(fontWeight = FontWeight.Medium),
            color = if (selected) c.onPrimary else c.textSecondary,
        )
    }
}

@Composable
private fun RunCard(run: RunSummary, onClick: () -> Unit) {
    val c = LocalCrucibleColors.current
    val total = run.instances.size
    val done = run.doneCount
    val runningCount = run.instances.count { it.status == "running" }
    val statusCode = when {
        runningCount > 0 -> "running"
        run.instances.any { it.status == "queued" } -> "queued"
        run.instances.any { it.status == "interrupted" } -> "interrupted"
        run.failCount > 0 && done == 0 -> "error"
        else -> "done"
    }
    val statusText = when {
        runningCount > 0 -> "$runningCount rodando · $done/$total"
        run.instances.any { it.status == "queued" } -> "Na fila · $done/$total"
        run.held -> "Aguardando suíte"
        run.failCount > 0 -> "$done/$total concluídas · ${run.failCount} erro"
        else -> "$done/$total concluídas"
    }

    DnaPanel(onClick = onClick, padding = 18.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Text(
                    text = run.displayName(),
                    style = CrucibleType.h2,
                    color = c.text,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2),
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (runningCount > 0) {
                        RunningPixelGrid(cellSize = 3.dp, gap = 1.5.dp)
                    }
                    DnaStatusText(status = statusCode, label = statusText)
                }
            }
            if (run.prompt.isNotBlank() && run.prompt.trim() != run.displayName().trim()) {
                Text(
                    text = run.prompt.replace('\n', ' ').trim(),
                    style = CrucibleType.small,
                    color = c.textSecondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (run.isRunning && total > 0) {
                DnaProgressBar(fraction = done.toFloat() / total.toFloat())
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(Formatters.fmtDateTime(run.createdAt), style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                Text(
                    text = buildString {
                        append("$total instância${if (total == 1) "" else "s"}")
                        if (run.workspacePurged) append(" · arquivos limpos")
                    },
                    style = CrucibleType.numCaption,
                    color = c.textMuted,
                )
            }
        }
    }
}

@Composable
private fun SuiteCard(suite: SuiteSummary, onClick: () -> Unit) {
    val c = LocalCrucibleColors.current
    val statusCode = when {
        suite.running -> "running"
        suite.cancelled -> "cancelled"
        else -> "done"
    }
    val statusText = when {
        suite.running -> "Rodando · ${suite.finished}/${suite.count}"
        suite.cancelled -> "Cancelada · ${suite.finished}/${suite.count}"
        else -> "${suite.finished}/${suite.count} prompts"
    }
    DnaPanel(onClick = onClick, padding = 18.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Text(
                    text = suite.name.ifBlank { suite.id },
                    style = CrucibleType.h2,
                    color = c.text,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2),
                )
                DnaStatusText(status = statusCode, label = statusText)
            }
            if (suite.count > 0) {
                DnaProgressBar(fraction = suite.finished.toFloat() / suite.count.toFloat())
            }
            Text(Formatters.fmtDateTime(suite.createdAt), style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
        }
    }
}
