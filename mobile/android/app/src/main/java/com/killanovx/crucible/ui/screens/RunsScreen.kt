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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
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
import com.killanovx.crucible.data.model.PresetInfo
import com.killanovx.crucible.data.model.QuickRunPresetRequest
import com.killanovx.crucible.data.model.QuotaParser
import com.killanovx.crucible.data.model.RunSummary
import com.killanovx.crucible.data.model.SuiteSummary
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaProgressBar
import com.killanovx.crucible.ui.components.DnaSearchPill
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.components.QuotaRingsSection
import com.killanovx.crucible.ui.components.RunningPixelGrid
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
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
    val tags by repo.tags.collectAsState()
    val quota by repo.quota.collectAsState()
    val config by repo.config.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()
    val schedules by repo.schedules.collectAsState()
    val presets by repo.presets.collectAsState()
    val prompts by repo.prompts.collectAsState()
    val refreshing by repo.isRefreshing.collectAsState()

    var tab by remember { mutableStateOf("runs") } // runs | suites
    var query by remember { mutableStateOf("") }
    var selectedFolderId by remember { mutableStateOf<String?>(null) }
    var selectedTag by remember { mutableStateOf<String?>(null) }
    var onlyErrors by remember { mutableStateOf(false) }
    var quickPreset by remember { mutableStateOf<PresetInfo?>(null) }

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

    val filteredRuns = remember(runs, query, folderItemIds, selectedTag, onlyErrors) {
        val q = query.trim().lowercase()
        runs.filter { r ->
            (folderItemIds == null || r.id in folderItemIds) &&
                (selectedTag == null || r.tags.any { it.equals(selectedTag, ignoreCase = true) }) &&
                (!onlyErrors || r.hasAnyError) &&
                (q.isEmpty() || r.displayName().lowercase().contains(q) || r.prompt.lowercase().contains(q) ||
                    r.tags.any { it.lowercase().contains(q) } ||
                    (r.winner?.modelLabel?.lowercase()?.contains(q) == true))
        }
    }

    val filteredSuites = remember(suites, query, folderItemIds, selectedTag, onlyErrors) {
        val q = query.trim().lowercase()
        suites.filter { s ->
            (folderItemIds == null || s.id in folderItemIds) &&
                (selectedTag == null || s.tags.any { it.equals(selectedTag, ignoreCase = true) }) &&
                (!onlyErrors || s.hasErrors) &&
                (q.isEmpty() || s.name.lowercase().contains(q) || s.tags.any { it.lowercase().contains(q) })
        }
    }

    val activeRuns = remember(runs) { runs.filter { it.isRunning } }
    val pendingSchedules = remember(schedules) {
        schedules.filter { it.status in setOf("pending", "waiting_quota", "waiting_window", "running", "paused") }
    }

    Box(modifier = Modifier.fillMaxSize().background(c.bg)) {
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
                    val subtitle = when {
                        totalRunning > 0 -> "$totalRunning em andamento · ${runs.size} no total"
                        pendingSchedules.isNotEmpty() -> "${pendingSchedules.size} na fila agendada"
                        else -> "${runs.size} benchmarks · ${suites.size} suítes"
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
                QuotaRingsSection(cards = quotaCards, quotaDisplayMode = uiPrefs.quotaDisplayMode)
            }
        }

        if (presets.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                    Text("Bancadas rápidas", style = CrucibleType.h3, color = c.text, modifier = Modifier.padding(horizontal = 4.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                        items(presets, key = { it.id }) { preset ->
                            val distinctProviders = preset.instances.map { it.provider }.distinct().take(3)
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(CrucibleDimens.rMd))
                                    .background(c.surface)
                                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd))
                                    .clickable { quickPreset = preset }
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                if (distinctProviders.isNotEmpty()) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                        distinctProviders.forEach { p -> ProviderIcon(p, size = 14.dp) }
                                    }
                                }
                                Column {
                                    Text(
                                        text = preset.name.ifBlank { "Bancada" },
                                        style = CrucibleType.h3,
                                        color = c.text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = "${preset.instances.size} instâncias",
                                        style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (pendingSchedules.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                    Text("Fila agendada", style = CrucibleType.h3, color = c.text, modifier = Modifier.padding(horizontal = 4.dp))
                    pendingSchedules.forEach { job ->
                        DnaPanel(
                            onClick = {
                                when {
                                    !job.resultSuiteId.isNullOrBlank() -> onOpenSuite(job.resultSuiteId)
                                    !job.resultRunId.isNullOrBlank() -> onOpenRun(job.resultRunId)
                                }
                            }
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = job.title.ifBlank { "Agendamento" },
                                        style = CrucibleType.h3,
                                        color = c.text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    val stText = when (job.status) {
                                        "waiting_quota" -> "Aguardando reset 5h"
                                        "waiting_window" -> "Janela ${job.windowStart ?: ""}"
                                        "running" -> "Rodando"
                                        "paused" -> "Pausado"
                                        else -> "Agendado"
                                    }
                                    Text(stText, style = CrucibleType.caption, color = c.textMuted)
                                }
                                if (job.lastError.isNotBlank()) {
                                    Text(job.lastError, style = CrucibleType.small, color = c.textSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                                    if (job.status != "running") {
                                        DnaSecondaryButton("Rodar agora", onClick = { scope.launch { runCatching { repo.runScheduleNow(job.id) } } })
                                    }
                                    if (job.status == "paused") {
                                        DnaSecondaryButton("Retomar", onClick = { scope.launch { runCatching { repo.resumeSchedule(job.id) } } })
                                    } else if (job.status in setOf("pending", "waiting_quota", "waiting_window")) {
                                        DnaSecondaryButton("Pausar", onClick = { scope.launch { runCatching { repo.pauseSchedule(job.id) } } })
                                    }
                                    DnaSecondaryButton("Cancelar", onClick = { scope.launch { runCatching { repo.cancelSchedule(job.id) } } })
                                }
                            }
                        }
                    }
                }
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
                placeholder = if (tab == "runs") "Buscar benchmark, prompt ou etiqueta" else "Buscar suíte ou etiqueta",
            )
        }

        if (folders.isNotEmpty() || tags.isNotEmpty() || runs.any { it.hasAnyError }) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                ) {
                    if (folders.isNotEmpty()) {
                        FolderChip(
                            label = "Todos",
                            selected = selectedFolderId == null && selectedTag == null && !onlyErrors,
                            onClick = {
                                selectedFolderId = null
                                selectedTag = null
                                onlyErrors = false
                            },
                        )
                        folders.forEach { f ->
                            FolderChip(
                                label = f.name,
                                selected = selectedFolderId == f.id,
                                onClick = { selectedFolderId = if (selectedFolderId == f.id) null else f.id },
                            )
                        }
                    }
                    FolderChip(
                        label = "Só erros",
                        selected = onlyErrors,
                        onClick = { onlyErrors = !onlyErrors },
                    )
                    tags.forEach { tg ->
                        FolderChip(
                            label = "#${tg.name}",
                            selected = selectedTag == tg.name,
                            onClick = { selectedTag = if (selectedTag == tg.name) null else tg.name },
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

    quickPreset?.let { preset ->
        var promptSearch by remember(preset.id) { mutableStateOf("") }
        var selectedPromptId by remember(preset.id) { mutableStateOf("") }
        var customPrompt by remember(preset.id) { mutableStateOf("") }
        var dispatching by remember(preset.id) { mutableStateOf(false) }
        var dispatchErr by remember(preset.id) { mutableStateOf<String?>(null) }
        val filteredPrompts = remember(prompts, promptSearch) {
            val pq = promptSearch.trim().lowercase()
            if (pq.isEmpty()) prompts.take(8)
            else prompts.filter {
                it.title.lowercase().contains(pq) ||
                    it.category.lowercase().contains(pq) ||
                    it.effectivePrompt().lowercase().contains(pq)
            }.take(8)
        }
        ModalBottomSheet(
            onDismissRequest = { if (!dispatching) quickPreset = null },
            containerColor = c.surface,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = CrucibleDimens.s4)
                    .padding(bottom = CrucibleDimens.s6),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
            ) {
                Text(preset.name.ifBlank { "Bancada" }, style = CrucibleType.h2, color = c.text)
                Text(
                    text = "${preset.instances.size} instâncias · selecione um prompt para disparar",
                    style = CrucibleType.small,
                    color = c.textMuted,
                )
                if (prompts.isNotEmpty()) {
                    DnaSearchPill(
                        value = promptSearch,
                        onValueChange = { promptSearch = it },
                        placeholder = "Buscar prompt salvo",
                    )
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(CrucibleDimens.rMd))
                            .background(c.field)
                            .border(1.dp, c.border, RoundedCornerShape(CrucibleDimens.rMd)),
                    ) {
                        filteredPrompts.forEachIndexed { idx, pItem ->
                            if (idx > 0) HorizontalDivider(color = c.border)
                            val active = selectedPromptId == pItem.id
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(if (active) c.fieldHover else c.field)
                                    .clickable {
                                        selectedPromptId = pItem.id
                                        customPrompt = ""
                                    }
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = pItem.title.ifBlank { pItem.id },
                                    style = if (active) CrucibleType.h3 else CrucibleType.small,
                                    color = c.text,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                if (active) {
                                    Text("Selecionado", style = CrucibleType.caption, color = c.success)
                                }
                            }
                        }
                    }
                }
                DnaTextField(
                    value = customPrompt,
                    onValueChange = {
                        customPrompt = it
                        if (it.isNotBlank()) selectedPromptId = ""
                    },
                    label = "Ou escreva um prompt",
                    placeholder = "Descreva a tarefa para rodar agora",
                    singleLine = false,
                    minLines = 2,
                )
                if (!dispatchErr.isNullOrBlank()) {
                    Text(dispatchErr!!, style = CrucibleType.small, color = c.danger)
                }
                MetallicPillButton(
                    text = if (dispatching) "Disparando…" else "Disparar",
                    enabled = !dispatching && (selectedPromptId.isNotBlank() || customPrompt.isNotBlank()),
                    onClick = {
                        dispatching = true
                        dispatchErr = null
                        scope.launch {
                            runCatching {
                                repo.quickRunPreset(
                                    preset.id,
                                    QuickRunPresetRequest(
                                        promptId = selectedPromptId.ifBlank { null },
                                        prompt = customPrompt.trim().ifBlank { null },
                                    ),
                                )
                            }.onSuccess { res ->
                                dispatching = false
                                quickPreset = null
                                res.run?.let { onOpenRun(it.id) } ?: res.suite?.let { onOpenSuite(it.id) }
                            }.onFailure { err ->
                                dispatching = false
                                dispatchErr = err.message ?: "Não foi possível disparar a bancada."
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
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
            if (run.tags.isNotEmpty()) {
                Text(
                    text = run.tags.joinToString(" · ") { "#$it" },
                    style = CrucibleType.caption,
                    color = c.textMuted,
                    maxLines = 1,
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
            if (suite.tags.isNotEmpty()) {
                Text(
                    text = suite.tags.joinToString(" · ") { "#$it" },
                    style = CrucibleType.caption,
                    color = c.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (suite.count > 0) {
                DnaProgressBar(fraction = suite.finished.toFloat() / suite.count.toFloat())
            }
            Text(Formatters.fmtDateTime(suite.createdAt), style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
        }
    }
}
