package com.killanovx.crucible.ui.screens

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material.icons.outlined.Code
import androidx.compose.material.icons.outlined.CompareArrows
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.OpenInFull
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Replay
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.RateRequest
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunInstance
import com.killanovx.crucible.data.model.ShareRequest
import com.killanovx.crucible.data.model.UiPrefs
import com.killanovx.crucible.ui.components.DnaDropdown
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaSearchPill
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.components.DockAction
import com.killanovx.crucible.ui.components.FloatingActionDock
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.components.PreviewWebViewHelper
import com.killanovx.crucible.ui.components.PreviewWebViewState
import com.killanovx.crucible.ui.components.GlyphCloudBackground
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.components.RunningPixelGrid
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.CardAspect
import com.killanovx.crucible.util.CardTheme
import com.killanovx.crucible.util.Formatters
import com.killanovx.crucible.util.ReportCardOptions
import com.killanovx.crucible.util.ReportCardRenderer
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import kotlin.math.roundToInt

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RunDetailScreen(
    repo: CrucibleRepository,
    runId: String,
    onBack: () -> Unit,
    onOpenLog: (runId: String, instId: String, title: String) -> Unit,
    onOpenTimeline: (runId: String, instId: String, title: String) -> Unit,
    onOpenFiles: (runId: String, instId: String, title: String) -> Unit,
    onOpenPreview: (runId: String, instId: String, entryPath: String, title: String) -> Unit,
    onOpenCompare: (runId: String, mode: String, blind: Boolean) -> Unit = { _, _, _ -> },
    onOpenDiff: (runId: String, blind: Boolean) -> Unit = { _, _ -> },
    onReuseConfig: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val detailsMap by repo.runDetails.collectAsState()
    val liveLogs by repo.liveLogs.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()
    val allTags by repo.tags.collectAsState()
    val run = detailsMap[runId]

    var loading by remember { mutableStateOf(run == null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var statusNotice by remember { mutableStateOf<String?>(null) }
    var tab by remember { mutableStateOf("cards") } // cards | table | prompt
    var search by remember { mutableStateOf("") }
    var sortKey by remember { mutableStateOf("default") }
    var blindMode by remember { mutableStateOf(false) }

    var ratingInst by remember { mutableStateOf<RunInstance?>(null) }
    var verifyDialogInst by remember { mutableStateOf<RunInstance?>(null) }
    var showRenameDialog by remember { mutableStateOf(false) }
    var showTagsDialog by remember { mutableStateOf(false) }
    var showShareDialog by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(run?.isRunning) {
        while (run?.isRunning == true) {
            nowMs = System.currentTimeMillis()
            delay(500)
        }
    }

    LaunchedEffect(runId) {
        loading = run == null
        errorMsg = null
        runCatching { repo.loadRunDetail(runId) }
            .onFailure { errorMsg = it.message ?: "Não foi possível carregar o benchmark." }
        loading = false
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Barra superior estilo Desktop (.run-topbar)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(c.bg)
                    .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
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
                    if (run != null) {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(CrucibleDimens.rPill))
                                .background(c.surface)
                                .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                                .clickable { scope.launch { runCatching { repo.loadRunDetail(runId) } } },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.Refresh, contentDescription = "Atualizar", tint = c.textSecondary, modifier = Modifier.size(18.dp))
                        }
                    }
                }

                if (run != null && !run.isRunning && !run.workspacePurged) {
                    MetallicPillButton(
                        text = "Compartilhar",
                        onClick = { showShareDialog = true },
                    )
                }
            }

            if (loading && run == null) {
                Column(Modifier.padding(CrucibleDimens.s6)) {
                    Text("Carregando benchmark…", style = CrucibleType.body, color = c.textSecondary)
                }
                return@Column
            }

            if (run == null) {
                Column(Modifier.padding(CrucibleDimens.s6), verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text(errorMsg ?: "Benchmark não encontrado.", style = CrucibleType.body, color = c.danger)
                    DnaSecondaryButton("Tentar novamente", onClick = {
                        scope.launch {
                            loading = true
                            errorMsg = null
                            runCatching { repo.loadRunDetail(runId) }
                                .onFailure { errorMsg = it.message }
                            loading = false
                        }
                    })
                }
                return@Column
            }

            val hideTime = blindMode && uiPrefs.blindHideTime
            val hideTokens = blindMode && uiPrefs.blindHideTokens
            val hideActivity = blindMode && uiPrefs.blindHideActivity
            val hideInspect = blindMode && uiPrefs.blindHideInspect

            val totalCost = run.instances.mapNotNull { it.effectiveCost() }.sum()
            val doneCount = run.instances.count { it.status == "done" }
            val interruptedCount = run.instances.count { it.status == "interrupted" }
            val totalTokens = run.instances.sumOf { (it.tokensIn ?: 0L) + (it.tokensOut ?: 0L) }
            val durs = run.instances.mapNotNull { liveDurationMs(it, nowMs) }
            val maxDur = durs.maxOrNull()
            val avgDur = if (durs.isEmpty()) null else durs.average().toLong()

            // Cota Claude registrada no benchmark (para barra hachurada do card Bento)
            val runClaude5hEnd = remember(run.quota) {
                runCatching {
                    run.quota?.get("end")?.jsonObject?.get("windows")?.jsonObject?.get("five_hour")?.jsonObject?.get("utilization")?.jsonPrimitive?.doubleOrNull
                }.getOrNull()
            }
            val runClaude5hStart = remember(run.quota) {
                runCatching {
                    run.quota?.get("start")?.jsonObject?.get("windows")?.jsonObject?.get("five_hour")?.jsonObject?.get("utilization")?.jsonPrimitive?.doubleOrNull
                }.getOrNull()
            }

            val visibleInstances = remember(run.instances, search, sortKey, blindMode) {
                val q = search.trim().lowercase()
                val base = run.instances.mapIndexed { idx, inst -> idx to inst }
                    .let { list ->
                        if (blindMode) list.sortedBy { it.second.blindOrder ?: it.first } else list
                    }
                    .filter { (idx, inst) ->
                        if (q.isEmpty()) true
                        else if (blindMode) {
                            (inst.blindLabel ?: Formatters.blindLetter(idx)).lowercase().contains(q)
                        } else {
                            (inst.variantLabel?.lowercase()?.contains(q) == true) ||
                                inst.effectiveModelLabel().lowercase().contains(q) ||
                                inst.effectiveProviderLabel().lowercase().contains(q) ||
                                inst.mode.lowercase().contains(q) ||
                                inst.effort.lowercase().contains(q)
                        }
                    }
                when (sortKey) {
                    "time" -> base.sortedBy { it.second.durationMs ?: Long.MAX_VALUE }
                    "cost" -> base.sortedBy { it.second.effectiveCost() ?: Double.MAX_VALUE }
                    "score" -> base.sortedByDescending { it.second.score ?: -1.0 }
                    "tests" -> base.sortedByDescending { it.second.verify?.passed ?: -1 }
                    else -> base
                }
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = CrucibleDimens.s4, end = CrucibleDimens.s4, top = 4.dp, bottom = 104.dp),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
            ) {
                // Hero título + data (idêntico a .run-hero do Desktop)
                item {
                    Column(
                        modifier = Modifier.padding(horizontal = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(run.displayName(), style = CrucibleType.h1, color = c.text)
                        Text(Formatters.fmtDateTime(run.createdAt), style = CrucibleType.small, color = c.textMuted)
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            run.tags.forEach { tg ->
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                        .background(c.field)
                                        .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rSm))
                                        .clickable { showTagsDialog = true }
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                ) {
                                    Text("#$tg", style = CrucibleType.caption, color = c.textSecondary)
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                    .background(c.surface)
                                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rSm))
                                    .clickable { showTagsDialog = true }
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            ) {
                                Text(
                                    text = if (run.tags.isEmpty()) "+ Etiqueta" else "Editar etiquetas",
                                    style = CrucibleType.caption,
                                    color = c.textMuted,
                                )
                            }
                        }
                    }
                }

                // Grade Bento 2x2 de métricas (espelha .metrics da tela principal do Desktop!)
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            DnaMetric(
                                label = "Concluídas",
                                value = "$doneCount/${run.instances.size}",
                                context = if (run.isRunning) "Em andamento" else "Finalizado",
                                modifier = Modifier.weight(1f),
                            )
                            if (!hideTime) {
                                DnaMetric(
                                    label = "Tempo total",
                                    value = Formatters.fmtDur(maxDur),
                                    context = avgDur?.let { "Média ${Formatters.fmtDur(it)}" },
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                        if (!blindMode) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                DnaMetric(
                                    label = "Custo total",
                                    value = Formatters.fmtUsd(totalCost),
                                    context = if (totalTokens > 0) "${Formatters.fmtTok(totalTokens)} tokens" else null,
                                    modifier = Modifier.weight(1f),
                                )
                                if (runClaude5hEnd != null) {
                                    val deltaPp = if (runClaude5hStart != null) {
                                        ((runClaude5hEnd - runClaude5hStart) * 100.0).roundToInt()
                                    } else null
                                    DnaMetric(
                                        label = "Cota Claude 5h",
                                        value = Formatters.fmtPct(runClaude5hEnd),
                                        context = deltaPp?.let { if (it >= 0) "+${it} pp neste run" else "${it} pp" } ?: "Janela de 5h",
                                        quotaBarUsedFraction = runClaude5hEnd.toFloat(),
                                        quotaBarRemainingFraction = (1.0 - runClaude5hEnd).coerceIn(0.0, 1.0),
                                        modifier = Modifier.weight(1f),
                                    )
                                } else {
                                    val scores = run.instances.mapNotNull { it.score }
                                    val verified = run.instances.mapNotNull { it.verify?.takeIf { v -> v.total > 0 } }
                                    val qualVal = when {
                                        verified.isNotEmpty() -> "${verified.sumOf { it.passed }}/${verified.sumOf { it.total }}"
                                        scores.isNotEmpty() -> Formatters.fmtScore(scores.average())
                                        else -> "—"
                                    }
                                    val qualCtx = when {
                                        verified.isNotEmpty() -> "Testes aprovados"
                                        scores.isNotEmpty() -> "Nota média"
                                        else -> "Sem avaliação"
                                    }
                                    DnaMetric(
                                        label = "Qualidade",
                                        value = qualVal,
                                        context = qualCtx,
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                        }
                    }
                }

                // Aviso de teto de custo/cota, regressões ou instâncias interrompidas
                val budgetPaused = run.held && run.settings.holdReason == "budget_exceeded"
                val unackedRegressions = if (!blindMode) run.regressions.filter { !it.acknowledged } else emptyList()
                if (budgetPaused || unackedRegressions.isNotEmpty() || interruptedCount > 0 || !statusNotice.isNullOrBlank()) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                            if (budgetPaused) {
                                DnaPanel {
                                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                                        Text(
                                            run.settings.holdMessage?.takeIf { it.isNotBlank() } ?: "Fila pausada: teto de custo ou cota atingido.",
                                            style = CrucibleType.small,
                                            color = c.danger,
                                        )
                                        DnaPrimaryButton(
                                            text = "Retomar ignorando teto",
                                            onClick = {
                                                scope.launch {
                                                    runCatching { repo.resumeRun(run.id, ignoreBudget = true) }
                                                        .onSuccess { statusNotice = "Execução retomada ignorando teto." }
                                                        .onFailure { statusNotice = it.message }
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                    }
                                }
                            }
                            if (unackedRegressions.isNotEmpty()) {
                                DnaPanel {
                                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                                        Text("Regressões detectadas", style = CrucibleType.h3, color = c.text)
                                        unackedRegressions.forEach { reg ->
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically,
                                            ) {
                                                Text(
                                                    reg.message,
                                                    style = CrucibleType.small,
                                                    color = if (reg.severity == "danger") c.danger else c.warning,
                                                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                                                )
                                                DnaTextButton(
                                                    text = "Ignorar",
                                                    onClick = {
                                                        scope.launch {
                                                            runCatching { repo.ackAlert(run.id, reg.id) }
                                                        }
                                                    },
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                            if (interruptedCount > 0) {
                                DnaPrimaryButton(
                                    text = "Retomar $interruptedCount interrompida${if (interruptedCount > 1) "s" else ""}",
                                    onClick = {
                                        scope.launch {
                                            runCatching { repo.resumeRun(run.id) }
                                                .onSuccess { statusNotice = "Instâncias interrompidas retomadas." }
                                                .onFailure { statusNotice = it.message }
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                            if (!statusNotice.isNullOrBlank()) {
                                Text(statusNotice!!, style = CrucibleType.small, color = c.textSecondary, modifier = Modifier.padding(horizontal = 4.dp))
                            }
                        }
                    }
                }

                // Segmented pill (Cards / Tabela / Prompt / Comparar) estilo Desktop
                item {
                    DnaSegmentedControl(
                        options = listOf(
                            "cards" to "Cards",
                            "table" to "Tabela",
                            "prompt" to "Prompt",
                            "compare" to "Comparar",
                        ),
                        selectedKey = tab,
                        onSelect = { chosen ->
                            if (chosen == "compare") {
                                onOpenCompare(run.id, "swipe", blindMode)
                            } else {
                                tab = chosen
                            }
                        },
                        surfaceContainer = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                // Busca + Ordenação (igual à .search-pill do Desktop!)
                if (tab != "prompt" && run.instances.size > 1) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            DnaSearchPill(
                                value = search,
                                onValueChange = { search = it },
                                placeholder = "Buscar modelo ou modo",
                            )
                            val sortOptions = buildList {
                                add("default" to "Ordem padrão")
                                if (!hideTime) add("time" to "Menor tempo")
                                if (!blindMode) add("cost" to "Menor custo")
                                add("score" to "Maior nota")
                                add("tests" to "Mais testes")
                            }
                            DnaDropdown(
                                options = sortOptions,
                                selected = sortKey,
                                onSelect = { sortKey = it },
                            )
                        }
                    }
                }

                when (tab) {
                    "cards" -> {
                        itemsIndexed(visibleInstances, key = { _, pair -> pair.second.id }) { displayIdx, (origIdx, inst) ->
                            val title = if (blindMode) {
                                inst.blindLabel?.takeIf { it.isNotBlank() } ?: Formatters.blindLetter(displayIdx)
                            } else if (!inst.variantLabel.isNullOrBlank()) {
                                inst.variantLabel
                            } else {
                                buildString {
                                    append(inst.effectiveModelLabel())
                                    if (inst.effort.isNotBlank()) append(" · ${inst.effort}")
                                }
                            }
                            val logTail = liveLogs["${run.id}/${inst.id}"].orEmpty().takeLast(8)
                            DesktopInstanceCard(
                                repo = repo,
                                run = run,
                                inst = inst,
                                title = title,
                                blindMode = blindMode,
                                uiPrefs = uiPrefs,
                                nowMs = nowMs,
                                logTail = logTail,
                                onPreview = { entry -> onOpenPreview(run.id, inst.id, entry, title) },
                                onOpenVerify = { verifyDialogInst = inst },
                                onLog = { onOpenLog(run.id, inst.id, title) },
                                onTimeline = { onOpenTimeline(run.id, inst.id, title) },
                                onFiles = { onOpenFiles(run.id, inst.id, title) },
                                onRate = { ratingInst = inst },
                                onCancel = { scope.launch { runCatching { repo.cancelInstance(run.id, inst.id) } } },
                                onRetry = {
                                    scope.launch {
                                        runCatching { repo.retryInstance(run.id, inst.id) }
                                            .onSuccess { statusNotice = "Nova repetição adicionada à fila." }
                                            .onFailure { statusNotice = it.message }
                                    }
                                },
                                onRerun = { scope.launch { runCatching { repo.rerunInstance(run.id, inst.id) } } },
                                onVerify = {
                                    scope.launch {
                                        runCatching { repo.verifyInstance(run.id, inst.id) }
                                            .onSuccess { statusNotice = "Verificação automática iniciada." }
                                            .onFailure { statusNotice = it.message }
                                    }
                                },
                            )
                        }
                    }

                    "table" -> {
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Comparativo", style = CrucibleType.h2, color = c.text)
                                    visibleInstances.forEachIndexed { idx, (_, inst) ->
                                        if (idx > 0) HorizontalDivider(color = c.border)
                                        val label = if (blindMode) {
                                            inst.blindLabel?.takeIf { it.isNotBlank() } ?: Formatters.blindLetter(idx)
                                        } else if (!inst.variantLabel.isNullOrBlank()) {
                                            inst.variantLabel
                                        } else {
                                            inst.effectiveModelLabel()
                                        }
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                                modifier = Modifier.weight(1f).padding(end = 8.dp),
                                            ) {
                                                if (!blindMode) {
                                                    ProviderIcon(inst.provider, size = 16.dp)
                                                }
                                                Column {
                                                    Text(label, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                                    if (!blindMode) {
                                                        val subLine = listOfNotNull(
                                                            inst.variantLabel?.takeIf { it.isNotBlank() }?.let { inst.effectiveModelLabel() },
                                                            inst.effectiveProviderLabel().takeIf { it.isNotBlank() },
                                                            Formatters.modeLabel(inst.mode),
                                                        ).joinToString(" · ")
                                                        Text(
                                                            subLine,
                                                            style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                                            color = c.textMuted,
                                                        )
                                                    }
                                                }
                                            }
                                            Column(horizontalAlignment = Alignment.End) {
                                                val topLine = buildList {
                                                    if (!hideTime) add(Formatters.fmtDur(liveDurationMs(inst, nowMs)))
                                                    if (!blindMode) add(Formatters.fmtUsd(inst.effectiveCost()))
                                                }.joinToString(" · ")
                                                if (topLine.isNotBlank()) {
                                                    Text(topLine, style = CrucibleType.numBody, color = c.text)
                                                }
                                                val extra = buildList {
                                                    inst.score?.let { add("Nota ${Formatters.fmtScore(it)}") }
                                                    inst.verify?.takeIf { it.total > 0 }?.let { add("${it.passed}/${it.total} testes") }
                                                    if (!hideTokens && (inst.tokensIn != null || inst.tokensOut != null)) {
                                                        add("${Formatters.fmtTok((inst.tokensIn ?: 0L) + (inst.tokensOut ?: 0L))} tok")
                                                    }
                                                }.joinToString(" · ")
                                                Text(
                                                    extra.ifBlank { Formatters.statusLabel(inst.status) },
                                                    style = CrucibleType.numCaption,
                                                    color = c.textMuted,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        val consGroups = run.consistency?.groups.orEmpty()
                        if (!blindMode && consGroups.isNotEmpty()) {
                            item {
                                DnaPanel {
                                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                                        Text("Consistência (pass@1 / pass^k / σ)", style = CrucibleType.h3, color = c.text)
                                        consGroups.forEachIndexed { idx, g ->
                                            if (idx > 0) HorizontalDivider(color = c.border)
                                            val name = g.variantLabel?.takeIf { it.isNotBlank() }
                                                ?: listOfNotNull(
                                                    g.modelLabel.ifBlank { g.model },
                                                    g.effort.takeIf { it.isNotBlank() },
                                                ).joinToString(" · ")
                                            val p1 = g.passAt["1"]?.let { "${(it * 100).roundToInt()}%" } ?: "—"
                                            val p3 = g.passPow["3"]?.let { "${(it * 100).roundToInt()}%" }
                                            val ci = "${(g.ci95.low * 100).roundToInt()}–${(g.ci95.high * 100).roundToInt()}%"
                                            val durMean = g.duration.mean?.let { Formatters.fmtDur(it.toLong()) } ?: "—"
                                            val durSd = g.duration.sd?.let { "±${Formatters.fmtDur(it.toLong())}" }.orEmpty()
                                            val costMean = g.cost.mean?.let { Formatters.fmtUsd(it) } ?: "—"
                                            val scoreMean = g.score.mean?.let { Formatters.fmtScore(it) } ?: "—"
                                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                Text(name, style = CrucibleType.small.copy(fontWeight = FontWeight.SemiBold), color = c.text)
                                                Text(
                                                    buildString {
                                                        append("${g.passCount}/${g.n} aprovadas · pass@1 $p1 (IC $ci)")
                                                        if (p3 != null) append(" · pass^3 $p3")
                                                    },
                                                    style = CrucibleType.numCaption,
                                                    color = c.textSecondary,
                                                )
                                                Text(
                                                    "Tempo $durMean $durSd · Custo $costMean · Nota $scoreMean",
                                                    style = CrucibleType.numCaption,
                                                    color = c.textMuted,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    "prompt" -> {
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Prompt enviado", style = CrucibleType.h2, color = c.text)
                                    Text(run.prompt, style = CrucibleType.body, color = c.textSecondary)
                                    if (run.followUps.isNotEmpty()) {
                                        HorizontalDivider(color = c.border)
                                        Text("Turnos seguintes", style = CrucibleType.h3, color = c.text)
                                        run.followUps.forEachIndexed { idx, fu ->
                                            Text("Turno ${idx + 2}", style = CrucibleType.caption, color = c.textMuted)
                                            Text(fu, style = CrucibleType.small, color = c.textSecondary)
                                        }
                                    }
                                    HorizontalDivider(color = c.border)
                                    Text("Configuração", style = CrucibleType.h3, color = c.text)
                                    Text(
                                        "Permissões: ${run.settings.permissions} · Execução: ${if (run.settings.schedule == "sequential") "Sequencial" else "Paralela"} · Limite: ${run.settings.timeoutMin} min · Repetições: ${run.settings.repeats}x",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Ilha flutuante inferior estilo Crucible Desktop (.dock — Opção D!)
        if (run != null) {
            val hideInspect = blindMode && uiPrefs.blindHideInspect
            val canDiff = !run.workspacePurged && !hideInspect && (run.instances.size >= 2 || run.settings.gitRepo != null || run.instances.any { it.gitResult != null })
            FloatingActionDock(
                actions = listOf(
                    DockAction(
                        icon = if (blindMode) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        contentDescription = "Avaliação às cegas",
                        active = blindMode,
                        onClick = {
                            blindMode = !blindMode
                            statusNotice = if (blindMode) "Avaliação às cegas ativada." else "Avaliação às cegas desativada."
                        },
                    ),
                    DockAction(
                        icon = Icons.Outlined.CompareArrows,
                        contentDescription = "Comparar / Arena",
                        enabled = run.instances.size >= 2,
                        onClick = { onOpenCompare(run.id, "swipe", blindMode) },
                    ),
                    DockAction(
                        icon = Icons.Outlined.Code,
                        contentDescription = "Diff de código",
                        enabled = canDiff,
                        onClick = { onOpenDiff(run.id, blindMode) },
                    ),
                    DockAction(
                        icon = Icons.Outlined.Replay,
                        contentDescription = "Reusar configuração",
                        onClick = {
                            repo.setReuseDraft(run)
                            onReuseConfig()
                        },
                    ),
                    DockAction(
                        icon = Icons.Outlined.Edit,
                        contentDescription = "Renomear",
                        onClick = { showRenameDialog = true },
                    ),
                    DockAction(
                        icon = Icons.Outlined.CleaningServices,
                        contentDescription = "Limpar arquivos",
                        enabled = !run.isRunning && !run.workspacePurged,
                        onClick = {
                            scope.launch {
                                runCatching { repo.purgeRunWorkspace(run.id) }
                                    .onSuccess { statusNotice = "Workspaces limpos mantendo as métricas." }
                                    .onFailure { statusNotice = it.message }
                            }
                        },
                    ),
                    DockAction(
                        icon = Icons.Outlined.DeleteOutline,
                        contentDescription = if (confirmDelete) "Toque novamente para excluir" else "Excluir benchmark",
                        danger = true,
                        armed = confirmDelete,
                        onClick = {
                            if (confirmDelete) {
                                scope.launch {
                                    runCatching { repo.deleteRun(run.id) }
                                        .onSuccess { onBack() }
                                        .onFailure { statusNotice = it.message }
                                }
                            } else {
                                confirmDelete = true
                                statusNotice = "Toque no botão vermelho da barra novamente para confirmar a exclusão."
                            }
                        },
                    ),
                ),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 16.dp),
            )
        }
    }

    // Modal de testes automáticos (Ver testes)
    val currentRunNonNull = run
    verifyDialogInst?.let { inst ->
        if (currentRunNonNull != null) {
            val verify = inst.verify
            AlertDialog(
                onDismissRequest = { verifyDialogInst = null },
                containerColor = c.surface,
                title = {
                    Text(
                        text = if (verify != null && verify.total > 0) {
                            "Testes · ${verify.passed}/${verify.total}"
                        } else {
                            "Verificação automática"
                        },
                        style = CrucibleType.h2,
                        color = c.text,
                    )
                },
                text = {
                    Column(
                        modifier = Modifier.verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (verify == null || verify.checks.isEmpty()) {
                            Text(
                                text = verify?.error ?: "Nenhum resultado de teste ainda.",
                                style = CrucibleType.small,
                                color = c.textSecondary,
                            )
                        } else {
                            verify.checks.forEach { chk ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                        .background(c.field)
                                        .padding(10.dp),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Text(
                                        text = if (chk.pass) "OK" else "FALHA",
                                        style = CrucibleType.numCaption.copy(fontWeight = FontWeight.SemiBold),
                                        color = if (chk.pass) c.success else c.danger,
                                    )
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(chk.name, style = CrucibleType.small, color = c.text)
                                        if (!chk.detail.isNullOrBlank()) {
                                            Text(chk.detail, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    if (!currentRunNonNull.workspacePurged && currentRunNonNull.promptRef?.verify == true) {
                        DnaPrimaryButton("Rodar novamente", onClick = {
                            verifyDialogInst = null
                            scope.launch {
                                runCatching { repo.verifyInstance(currentRunNonNull.id, inst.id) }
                                    .onSuccess { statusNotice = "Verificação automática iniciada." }
                                    .onFailure { statusNotice = it.message }
                            }
                        })
                    }
                },
                dismissButton = { DnaTextButton("Fechar", onClick = { verifyDialogInst = null }) },
            )
        }
    }

    // Modal de avaliação (nota, checklist e observações)
    ratingInst?.let { inst ->
        if (currentRunNonNull != null) {
            RateInstanceDialog(
                run = currentRunNonNull,
                inst = inst,
                onDismiss = { ratingInst = null },
                onSave = { req ->
                    scope.launch {
                        runCatching { repo.rateInstance(currentRunNonNull.id, inst.id, req) }
                            .onSuccess {
                                ratingInst = null
                                statusNotice = "Avaliação salva."
                            }
                            .onFailure { statusNotice = it.message }
                    }
                },
            )
        }
    }

    if (showRenameDialog && run != null) {
        var newName by remember(run.name) { mutableStateOf(run.name ?: run.displayName()) }
        AlertDialog(
            onDismissRequest = { showRenameDialog = false },
            containerColor = c.surface,
            title = { Text("Renomear benchmark", style = CrucibleType.h2, color = c.text) },
            text = { DnaTextField(value = newName, onValueChange = { newName = it }, label = "Nome") },
            confirmButton = {
                DnaPrimaryButton("Salvar", onClick = {
                    scope.launch {
                        runCatching { repo.renameRun(run.id, newName.trim()) }
                        showRenameDialog = false
                    }
                })
            },
            dismissButton = { DnaTextButton("Cancelar", onClick = { showRenameDialog = false }) },
        )
    }

    if (showTagsDialog && run != null) {
        var tagsText by remember(run.tags) { mutableStateOf(run.tags.joinToString(", ")) }
        var savingTags by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { showTagsDialog = false },
            containerColor = c.surface,
            title = { Text("Etiquetas do benchmark", style = CrucibleType.h2, color = c.text) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    DnaTextField(
                        value = tagsText,
                        onValueChange = { tagsText = it },
                        label = "Etiquetas separadas por vírgula",
                        placeholder = "Ex.: release, rapido",
                    )
                    if (allTags.isNotEmpty()) {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            allTags.forEach { info ->
                                val active = tagsText.split(",", ";")
                                    .map { it.trim().lowercase() }
                                    .filter { it.isNotEmpty() }
                                    .contains(info.name.lowercase())
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                        .background(if (active) c.primary else c.elevated)
                                        .border(1.dp, if (active) c.primary else c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rSm))
                                        .clickable {
                                            val cur = tagsText.split(",", ";")
                                                .map { it.trim().lowercase() }
                                                .filter { it.isNotEmpty() }
                                                .toMutableList()
                                            if (cur.contains(info.name.lowercase())) cur.remove(info.name.lowercase())
                                            else if (cur.size < 10) cur.add(info.name)
                                            tagsText = cur.joinToString(", ")
                                        }
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                ) {
                                    Text(
                                        "#${info.name}",
                                        style = CrucibleType.caption,
                                        color = if (active) c.onPrimary else c.textSecondary,
                                    )
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                DnaPrimaryButton(
                    text = if (savingTags) "Salvando…" else "Salvar",
                    enabled = !savingTags,
                    onClick = {
                        savingTags = true
                        val next = tagsText.split(",", ";")
                            .map { it.trim().lowercase() }
                            .filter { it.isNotEmpty() }
                            .distinct()
                            .take(10)
                        scope.launch {
                            runCatching { repo.setRunTags(run.id, next) }
                                .onSuccess { statusNotice = "Etiquetas atualizadas." }
                                .onFailure { statusNotice = it.message }
                            savingTags = false
                            showTagsDialog = false
                        }
                    },
                )
            },
            dismissButton = { DnaTextButton("Cancelar", onClick = { showTagsDialog = false }) },
        )
    }

    if (showShareDialog && run != null) {
        var shareTab by remember { mutableStateOf("card") } // card | cloud | md
        var cardTheme by remember(c.isDark) { mutableStateOf(if (c.isDark) CardTheme.DARK else CardTheme.LIGHT) }
        var cardAspect by remember { mutableStateOf(CardAspect.LANDSCAPE) }
        var cardBlind by remember(blindMode) { mutableStateOf(blindMode) }
        var cardMsg by remember { mutableStateOf<String?>(null) }

        var shareBlind by remember { mutableStateOf(true) }
        var shareVoting by remember { mutableStateOf(false) }
        var sharing by remember { mutableStateOf(false) }
        var shareUrl by remember { mutableStateOf<String?>(null) }
        var shareErr by remember { mutableStateOf<String?>(null) }
        var votesByShare by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
        var confirmRevokeId by remember { mutableStateOf<String?>(null) }

        var mdBlind by remember(blindMode) { mutableStateOf(blindMode) }
        var mdText by remember { mutableStateOf<String?>(null) }
        var mdLoading by remember { mutableStateOf(false) }
        var mdErr by remember { mutableStateOf<String?>(null) }

        LaunchedEffect(shareTab, mdBlind, run.id) {
            if (shareTab != "md") return@LaunchedEffect
            mdLoading = true
            mdErr = null
            runCatching { repo.fetchReportMarkdown(run.id, mdBlind) }
                .onSuccess {
                    mdText = it
                    mdLoading = false
                }
                .onFailure {
                    mdErr = it.message
                    mdLoading = false
                }
        }

        val previewBitmap = remember(run, cardTheme, cardAspect, cardBlind, shareTab) {
            if (shareTab == "card") {
                ReportCardRenderer.renderBitmap(
                    ctx,
                    run,
                    ReportCardOptions(aspect = cardAspect, theme = cardTheme, blind = cardBlind),
                )
            } else {
                null
            }
        }

        AlertDialog(
            onDismissRequest = { showShareDialog = false },
            containerColor = c.surface,
            title = { Text("Exportar e compartilhar", style = CrucibleType.h2, color = c.text) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
                ) {
                    DnaSegmentedControl(
                        options = listOf("card" to "Card imagem", "cloud" to "Link", "md" to "Markdown"),
                        selectedKey = shareTab,
                        onSelect = { shareTab = it },
                        surfaceContainer = true,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    when (shareTab) {
                        "card" -> {
                            DnaSegmentedControl(
                                options = listOf("dark" to "Escuro", "light" to "Claro"),
                                selectedKey = if (cardTheme == CardTheme.DARK) "dark" else "light",
                                onSelect = { cardTheme = if (it == "dark") CardTheme.DARK else CardTheme.LIGHT },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            DnaSegmentedControl(
                                options = listOf("land" to "16:9", "port" to "4:5"),
                                selectedKey = if (cardAspect == CardAspect.LANDSCAPE) "land" else "port",
                                onSelect = { cardAspect = if (it == "land") CardAspect.LANDSCAPE else CardAspect.PORTRAIT },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            DnaSwitchRow(
                                title = "Modo cego",
                                subtitle = "Oculta modelos e custos no card",
                                checked = cardBlind,
                                onCheckedChange = { cardBlind = it },
                            )
                            if (previewBitmap != null) {
                                Image(
                                    bitmap = previewBitmap.asImageBitmap(),
                                    contentDescription = "Prévia do card",
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .aspectRatio(cardAspect.width.toFloat() / cardAspect.height.toFloat())
                                        .clip(RoundedCornerShape(CrucibleDimens.rMd))
                                        .border(1.dp, c.border, RoundedCornerShape(CrucibleDimens.rMd)),
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                                ) {
                                    DnaPrimaryButton(
                                        text = "Compartilhar",
                                        onClick = {
                                            runCatching {
                                                val uri = ReportCardRenderer.writePngToCache(ctx, previewBitmap, run.id)
                                                val intent = Intent(Intent.ACTION_SEND).apply {
                                                    type = "image/png"
                                                    putExtra(Intent.EXTRA_STREAM, uri)
                                                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                                }
                                                ctx.startActivity(Intent.createChooser(intent, "Compartilhar card"))
                                            }.onFailure { err ->
                                                cardMsg = err.message ?: "Não foi possível abrir compartilhamento."
                                            }
                                        },
                                        modifier = Modifier.weight(1f),
                                    )
                                    DnaSecondaryButton(
                                        text = "Salvar galeria",
                                        onClick = {
                                            val ok = ReportCardRenderer.saveCardToGallery(ctx, previewBitmap, "crucible-${run.id}")
                                            cardMsg = if (ok) "Card salvo em Pictures/Crucible." else "Não foi possível salvar na galeria."
                                        },
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                            if (!cardMsg.isNullOrBlank()) {
                                Text(cardMsg!!, style = CrucibleType.small, color = c.textSecondary)
                            }
                        }

                        "cloud" -> {
                            DnaSwitchRow("Pacote cego", "Oculta nomes de modelos e custos", shareBlind, { shareBlind = it })
                            DnaSwitchRow("Permitir votação", "Quem abre o link escolhe o melhor resultado", shareVoting, { shareVoting = it })
                            DnaPrimaryButton(
                                text = if (sharing) "Publicando…" else "Publicar link",
                                enabled = !sharing,
                                onClick = {
                                    sharing = true
                                    shareErr = null
                                    scope.launch {
                                        runCatching {
                                            repo.shareRun(run.id, ShareRequest(blind = shareBlind, voting = shareVoting, publish = true, days = 7))
                                        }.onSuccess { info ->
                                            sharing = false
                                            shareUrl = info.url ?: info.file ?: "Pacote criado"
                                            info.url?.let { u ->
                                                val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                cm?.setPrimaryClip(ClipData.newPlainText("Link Crucible", u))
                                                statusNotice = "Link copiado para a área de transferência."
                                            }
                                        }.onFailure { err ->
                                            sharing = false
                                            shareErr = err.message
                                        }
                                    }
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            if (!shareUrl.isNullOrBlank()) {
                                Text(shareUrl!!, style = CrucibleType.numCaption, color = c.success)
                            }
                            if (!shareErr.isNullOrBlank()) {
                                Text(shareErr!!, style = CrucibleType.small, color = c.danger)
                            }
                            if (run.shares.isNotEmpty()) {
                                HorizontalDivider(color = c.border)
                                Text("Links existentes", style = CrucibleType.h3, color = c.text)
                                run.shares.asReversed().forEach { s ->
                                    val expired = !s.expiresAt.isNullOrBlank() && runCatching {
                                        Instant.parse(s.expiresAt).isBefore(Instant.now())
                                    }.getOrDefault(false)
                                    val stLabel = when {
                                        s.revoked -> "Revogado"
                                        expired -> "Expirado"
                                        else -> "Ativo"
                                    }
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                            .background(c.field)
                                            .padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text(s.id.take(8), style = CrucibleType.numCaption, color = c.text)
                                            Text(stLabel, style = CrucibleType.caption, color = if (s.revoked || expired) c.textMuted else c.success)
                                        }
                                        if (!s.url.isNullOrBlank()) {
                                            Text(s.url, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            if (!s.url.isNullOrBlank()) {
                                                DnaTextButton("Copiar", onClick = {
                                                    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                    cm?.setPrimaryClip(ClipData.newPlainText("Link Crucible", s.url))
                                                    statusNotice = "Link copiado."
                                                })
                                            }
                                            if (!s.url.isNullOrBlank() && s.voting) {
                                                DnaTextButton("Ver votos", onClick = {
                                                    scope.launch {
                                                        runCatching { repo.getShareVotes(run.id, s.id) }
                                                            .onSuccess { res ->
                                                                val summary = if (res.total == 0) {
                                                                    "Nenhum voto ainda."
                                                                } else {
                                                                    res.counts.entries
                                                                        .filter { it.value > 0 }
                                                                        .sortedByDescending { it.value }
                                                                        .joinToString(", ") { (k, count) ->
                                                                            val mappedId = s.mapping[k]
                                                                            val inst = if (mappedId != null) run.instances.find { it.id == mappedId } else null
                                                                            val name = inst?.effectiveModelLabel() ?: k
                                                                            "$name: $count"
                                                                        }
                                                                }
                                                                votesByShare = votesByShare + (s.id to "Votos (${res.total}): $summary")
                                                            }
                                                            .onFailure { err ->
                                                                votesByShare = votesByShare + (s.id to (err.message ?: "Erro ao ler votos."))
                                                            }
                                                    }
                                                })
                                            }
                                            if (!s.revoked && !s.url.isNullOrBlank()) {
                                                val armed = confirmRevokeId == s.id
                                                DnaTextButton(
                                                    text = if (armed) "Confirmar" else "Revogar",
                                                    danger = true,
                                                    onClick = {
                                                        if (!armed) {
                                                            confirmRevokeId = s.id
                                                        } else {
                                                            confirmRevokeId = null
                                                            scope.launch {
                                                                runCatching { repo.revokeShare(run.id, s.id) }
                                                                    .onFailure { err -> shareErr = err.message }
                                                            }
                                                        }
                                                    },
                                                )
                                            }
                                        }
                                        votesByShare[s.id]?.let { voteTxt ->
                                            Text(voteTxt, style = CrucibleType.small, color = c.textSecondary)
                                        }
                                    }
                                }
                            }
                        }

                        else -> {
                            DnaSwitchRow(
                                title = "Modo cego",
                                subtitle = "Oculta identidades e custos no Markdown",
                                checked = mdBlind,
                                onCheckedChange = { mdBlind = it },
                            )
                            when {
                                mdLoading -> Text("Gerando relatório…", style = CrucibleType.small, color = c.textMuted)
                                !mdErr.isNullOrBlank() -> Text(mdErr!!, style = CrucibleType.small, color = c.danger)
                                !mdText.isNullOrBlank() -> {
                                    Text(
                                        text = mdText!!.take(2200),
                                        style = CrucibleType.code,
                                        color = c.text,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(190.dp)
                                            .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                            .background(c.field)
                                            .padding(10.dp)
                                            .verticalScroll(rememberScrollState()),
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                                    ) {
                                        DnaPrimaryButton(
                                            text = "Copiar",
                                            onClick = {
                                                val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                cm?.setPrimaryClip(ClipData.newPlainText("Relatório Crucible", mdText))
                                                statusNotice = "Markdown copiado para a área de transferência."
                                            },
                                            modifier = Modifier.weight(1f),
                                        )
                                        DnaSecondaryButton(
                                            text = "Compartilhar",
                                            onClick = {
                                                runCatching {
                                                    val intent = Intent(Intent.ACTION_SEND).apply {
                                                        type = "text/plain"
                                                        putExtra(Intent.EXTRA_TEXT, mdText)
                                                    }
                                                    ctx.startActivity(Intent.createChooser(intent, "Compartilhar Markdown"))
                                                }
                                            },
                                            modifier = Modifier.weight(1f),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = { DnaPrimaryButton("Fechar", onClick = { showShareDialog = false }) },
        )
    }
}

/**
 * Card de instância idêntico ao `.icard` do Crucible Desktop:
 * cabeçalho com ícone do provedor + status animado, miniatura 16:10 real, grade 4-colunas de métricas e ações em texto.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DesktopInstanceCard(
    repo: CrucibleRepository,
    run: RunDetail,
    inst: RunInstance,
    title: String,
    blindMode: Boolean,
    uiPrefs: UiPrefs,
    nowMs: Long,
    logTail: List<String>,
    onPreview: (String) -> Unit,
    onOpenVerify: () -> Unit,
    onLog: () -> Unit,
    onTimeline: () -> Unit,
    onFiles: () -> Unit,
    onRate: () -> Unit,
    onCancel: () -> Unit,
    onRetry: () -> Unit,
    onRerun: () -> Unit,
    onVerify: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val durMs = liveDurationMs(inst, nowMs)
    val previewPath = inst.primaryPreviewPath()
    val previewKind = inst.primaryPreviewKind()
    var thumbLoadedManually by remember(run.id, inst.id, previewPath) { mutableStateOf(false) }

    val hideTime = blindMode && uiPrefs.blindHideTime
    val hideTokens = blindMode && uiPrefs.blindHideTokens
    val hideActivity = blindMode && uiPrefs.blindHideActivity
    val hideInspect = blindMode && uiPrefs.blindHideInspect

    DnaPanel(padding = 10.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            // Cabeçalho (.icard-head)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Row(
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                ) {
                    if (!blindMode) {
                        Box(modifier = Modifier.padding(top = 2.dp)) {
                            ProviderIcon(inst.provider, size = 17.dp)
                        }
                    }
                    Column {
                        Text(title, style = CrucibleType.h2, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (!blindMode) {
                            val sub = listOfNotNull(
                                inst.variantLabel?.takeIf { it.isNotBlank() }?.let { inst.effectiveModelLabel() },
                                inst.effectiveProviderLabel().takeIf { it.isNotBlank() },
                                Formatters.modeLabel(inst.mode),
                                if (inst.repTotal > 1) "rep ${inst.rep}/${inst.repTotal}" else null,
                            ).joinToString(" · ")
                            Text(sub, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                        }
                    }
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (inst.status == "running") {
                        RunningPixelGrid(
                            cellSize = 3.5.dp,
                            gap = 1.5.dp,
                            seed = "${run.id}:${inst.id}",
                        )
                    }
                    DnaStatusText(
                        status = inst.status,
                        label = if (inst.status == "running" && durMs != null && !hideTime) {
                            Formatters.fmtElapsed(durMs)
                        } else {
                            Formatters.statusLabel(inst.status)
                        },
                    )
                }
            }

            // Miniatura 16:10 (.thumb)
            val thumbShape = RoundedCornerShape(CrucibleDimens.rMd)
            val isWebPreviewable = !run.workspacePurged &&
                !previewPath.isNullOrBlank() &&
                (previewKind in setOf("html", "image", null) ||
                    previewPath.substringAfterLast('.', "").lowercase() in setOf("html", "htm", "png", "jpg", "jpeg", "webp", "svg", "gif"))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 10f)
                    .clip(thumbShape)
                    .background(c.bg)
                    .border(1.dp, c.surfaceBorder, thumbShape),
            ) {
                when {
                    inst.isActive() -> {
                        Box(modifier = Modifier.fillMaxSize()) {
                            if (uiPrefs.runningGlyphAnim) {
                                GlyphCloudBackground(
                                    seed = "${run.id}:${inst.id}",
                                    modifier = Modifier.fillMaxSize(),
                                )
                            }
                            Column(
                                modifier = Modifier
                                    .align(Alignment.Center)
                                    .padding(14.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                if (uiPrefs.runningGlyphAnim) {
                                    RunningPixelGrid(
                                        cellSize = 6.dp,
                                        gap = 3.dp,
                                        seed = "${run.id}:${inst.id}",
                                    )
                                }
                                Text(
                                    text = if (inst.status == "queued") "Aguardando vaga na fila…" else "Gerando resposta no PC…",
                                    style = CrucibleType.caption,
                                    color = c.textMuted,
                                )
                            }
                            if (!hideInspect && logTail.isNotEmpty()) {
                                Column(
                                    modifier = Modifier
                                        .align(Alignment.BottomStart)
                                        .padding(10.dp)
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                        .background(c.surface.copy(alpha = 0.86f))
                                        .padding(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    logTail.takeLast(3).forEach { line ->
                                        Text(line, style = CrucibleType.code, color = c.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                            }
                        }
                    }

                    isWebPreviewable -> {
                        val entry = previewPath!!
                        val shouldRenderWebView = uiPrefs.previewRealtime && (!uiPrefs.previewHover || thumbLoadedManually)
                        if (shouldRenderWebView) {
                            InlinePreviewThumbnail(
                                repo = repo,
                                runId = run.id,
                                instId = inst.id,
                                entryPath = entry,
                                modifier = Modifier.fillMaxSize(),
                            )
                            // Camada clicável acima do WebView para não atrapalhar o scroll da tela
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clickable { onPreview(entry) }
                            )
                            Row(
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(10.dp)
                                    .clip(RoundedCornerShape(CrucibleDimens.rPill))
                                    .background(c.dock)
                                    .border(1.dp, c.dockLine, RoundedCornerShape(CrucibleDimens.rPill))
                                    .clickable { onPreview(entry) }
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Icon(Icons.Outlined.OpenInFull, contentDescription = null, tint = c.text, modifier = Modifier.size(13.dp))
                                Text("Abrir preview", style = CrucibleType.caption, color = c.text)
                            }
                        } else {
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clickable {
                                        if (uiPrefs.previewRealtime && uiPrefs.previewHover) {
                                            thumbLoadedManually = true
                                        } else {
                                            onPreview(entry)
                                        }
                                    }
                                    .padding(16.dp),
                                verticalArrangement = Arrangement.Center,
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Text(entry, style = CrucibleType.numCaption, color = c.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = if (uiPrefs.previewRealtime && uiPrefs.previewHover) {
                                        "Toque para carregar a miniatura"
                                    } else {
                                        "Miniaturas em tempo real desativadas · Toque para abrir"
                                    },
                                    style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                    color = c.textMuted,
                                )
                            }
                        }
                    }

                    else -> {
                        val canShowLogTail = !run.workspacePurged && !hideInspect
                        var fetchedLog by remember(run.id, inst.id, inst.status) { mutableStateOf(false) }
                        LaunchedEffect(run.id, inst.id, inst.status, canShowLogTail, logTail.isEmpty()) {
                            if (canShowLogTail && logTail.isEmpty() && !fetchedLog) {
                                fetchedLog = true
                                runCatching { repo.loadLog(run.id, inst.id) }
                            }
                        }
                        if (canShowLogTail && logTail.isNotEmpty()) {
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clickable { onLog() }
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.Bottom),
                            ) {
                                logTail.forEach { line ->
                                    Text(
                                        text = line,
                                        style = CrucibleType.code,
                                        color = c.textMuted,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clickable(enabled = canShowLogTail) { onLog() }
                                    .padding(16.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = when {
                                        run.workspacePurged -> "Arquivos do workspace limpos"
                                        inst.status == "error" || inst.status == "timeout" -> "Execução encerrada com ${Formatters.statusLabel(inst.status).lowercase()}"
                                        else -> "Sem preview visual gerado"
                                    },
                                    style = CrucibleType.small,
                                    color = c.textMuted,
                                )
                            }
                        }
                    }
                }
            }

            // Grade 4-colunas de métricas idêntica a `.stats` do Desktop!
            val checkTotal = run.promptRef?.checklist?.size ?: 0
            val checkLabel = if (checkTotal > 0 && inst.checkScore != null) "${inst.checkScore}/$checkTotal" else "—"
            val verifyLabel = inst.verify?.takeIf { it.total > 0 }?.let { "${it.passed}/${it.total}" } ?: "—"
            val verifyColor = inst.verify?.takeIf { it.total > 0 }?.let { v ->
                when {
                    v.passed == v.total -> c.success
                    v.passed == 0 -> c.danger
                    else -> c.warning
                }
            } ?: c.text

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    StatCell("Tempo", if (hideTime) "—" else Formatters.fmtDur(durMs), Modifier.weight(1f))
                    StatCell("Entrada", if (hideTokens) "—" else Formatters.fmtTok(inst.tokensIn), Modifier.weight(1f))
                    StatCell("Saída", if (hideTokens) "—" else Formatters.fmtTok(inst.tokensOut), Modifier.weight(1f))
                    StatCell(
                        "Custo",
                        if (blindMode) "—" else {
                            val prefix = if (inst.isCostEstimated()) "~" else ""
                            inst.effectiveCost()?.let { "$prefix${Formatters.fmtUsd(it)}" } ?: "—"
                        },
                        Modifier.weight(1f),
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    StatCell("Turnos", if (hideActivity) "—" else (inst.turns?.toString() ?: "—"), Modifier.weight(1f))
                    StatCell("Arquivos", if (hideActivity) "—" else (inst.fileCount?.toString() ?: "—"), Modifier.weight(1f))
                    StatCell("Checklist", checkLabel, Modifier.weight(1f))
                    StatCell("Testes", verifyLabel, Modifier.weight(1f), valueColor = verifyColor)
                }

                val extraNotes = buildList {
                    if (!hideActivity && inst.toolStats != null && inst.toolStats.calls > 0) {
                        val errs = if (inst.toolStats.errors > 0) " · ${inst.toolStats.errors} erro${if (inst.toolStats.errors > 1) "s" else ""}" else ""
                        add("Ferramentas: ${inst.toolStats.calls} chamadas$errs")
                    }
                    inst.score?.let { add("Nota ${Formatters.fmtScore(it)}/10") }
                }.joinToString(" · ")
                if (extraNotes.isNotBlank()) {
                    Text(extraNotes, style = CrucibleType.numCaption, color = c.textSecondary)
                }
                if (inst.notes.isNotBlank()) {
                    Text(inst.notes, style = CrucibleType.small, color = c.textSecondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
            }

            HorizontalDivider(color = c.border.copy(alpha = 0.7f), modifier = Modifier.padding(horizontal = 6.dp))

            // Ações do card (.icard-actions)
            FlowRow(
                modifier = Modifier.padding(horizontal = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(2.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                if (inst.isActive()) {
                    if (!hideInspect) DnaTextButton("Ver log", onClick = onLog)
                    DnaTextButton("Cancelar", danger = true, onClick = onCancel)
                } else {
                    if (!run.workspacePurged && !previewPath.isNullOrBlank()) {
                        DnaTextButton("Abrir preview", onClick = { onPreview(previewPath) })
                    }
                    if (inst.verify != null && inst.verify.total > 0) {
                        DnaTextButton("Ver testes", onClick = onOpenVerify)
                    } else if (!run.workspacePurged && run.promptRef?.verify == true) {
                        DnaTextButton("Verificar", onClick = onVerify)
                    }
                    DnaTextButton(if (inst.score != null) "Editar nota" else "Avaliar", onClick = onRate)
                    if (!run.workspacePurged && !hideInspect) {
                        DnaTextButton("Ver log", onClick = onLog)
                        DnaTextButton("Linha do tempo", onClick = onTimeline)
                        DnaTextButton("Ver arquivos", onClick = onFiles)
                    }
                    if (inst.status == "interrupted") {
                        DnaTextButton("Retomar", onClick = onRerun)
                    } else {
                        DnaTextButton("Rodar de novo", onClick = onRetry)
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun InlinePreviewThumbnail(
    repo: CrucibleRepository,
    runId: String,
    instId: String,
    entryPath: String,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    val density = LocalDensity.current.density
    val connState by repo.connectionState.collectAsState()
    val isConnected = connState.isConnected
    val startUrl = PreviewWebViewHelper.buildPreviewUrl(runId, instId, entryPath)
    val bgArgb = c.bg.toArgb()
    val webState = remember(runId, instId) {
        PreviewWebViewState(
            initialRunId = runId,
            initialInstId = instId,
            initialDesktopViewport = true,
        )
    }

    AndroidView(
        modifier = modifier.clipToBounds(),
        factory = { ctx ->
            val webView = WebView(ctx).apply {
                setBackgroundColor(bgArgb)
                PreviewWebViewHelper.configureSettings(this, interactive = false, overviewScale = true)
                webChromeClient = WebChromeClient()

                addOnLayoutChangeListener { v, l, t, r, b, ol, ot, or, ob ->
                    val newW = r - l
                    val newH = b - t
                    val oldW = or - ol
                    val oldH = ob - ot
                    if (newW > 0 && newH > 0) {
                        webState.viewWidthPx = newW
                        if ((oldW > 0 && oldH > 0) && (newW != oldW || newH != oldH)) {
                            PreviewWebViewHelper.dispatchResizeNudge(v as WebView, webState)
                        }
                    }
                }

                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                        val forcedVp = PreviewWebViewHelper.buildDesktopViewportContent(
                            viewWidthPx = webState.viewWidthPx,
                            density = webState.density,
                        )
                        return PreviewWebViewHelper.interceptRequest(
                            repo = repo,
                            runId = webState.runId,
                            instId = webState.instId,
                            request = request,
                            forcedViewportContent = forcedVp,
                            onMainFrameError = { webState.mainFrameFailed = true },
                        ) ?: super.shouldInterceptRequest(view, request)
                    }

                    override fun onReceivedError(
                        view: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?,
                    ) {
                        super.onReceivedError(view, request, error)
                        if (request?.isForMainFrame == true) {
                            webState.mainFrameFailed = true
                        }
                    }

                    override fun onPageFinished(view: WebView?, url: String?) {
                        super.onPageFinished(view, url)
                        if (view != null && url != "about:blank") {
                            PreviewWebViewHelper.dispatchResizeNudge(view, webState)
                        }
                    }
                }
            }

            webState.destroyed = false
            webState.runId = runId
            webState.instId = instId
            webState.desktopViewport = true
            webState.loadedKey = "$startUrl|$isConnected"
            val host = PreviewWebViewHelper.createHostContainer(ctx, webView)
            host.tag = webView
            PreviewWebViewHelper.loadWhenLaidOut(webView, webState, startUrl, density)
            host
        },
        update = { host ->
            val webView = host.tag as? WebView ?: return@AndroidView
            webView.setBackgroundColor(bgArgb)
            webState.runId = runId
            webState.instId = instId
            webState.desktopViewport = true
            val desiredKey = "$startUrl|$isConnected"
            val prevKey = webState.loadedKey
            if (prevKey != desiredKey) {
                val prevUrl = prevKey.substringBefore('|')
                val shouldReload = prevUrl != startUrl || (isConnected && webState.mainFrameFailed)
                webState.loadedKey = desiredKey
                if (shouldReload) {
                    PreviewWebViewHelper.loadWhenLaidOut(webView, webState, startUrl, density)
                }
            }
        },
        onRelease = { host ->
            val webView = host.tag as? WebView
            if (webView != null) {
                PreviewWebViewHelper.destroyHost(host, webView, webState)
            }
        },
    )
}

@Composable
private fun StatCell(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    valueColor: Color = LocalCrucibleColors.current.text,
) {
    val c = LocalCrucibleColors.current
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = CrucibleType.caption, color = c.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(value, style = CrucibleType.numBody, color = valueColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun RateInstanceDialog(
    run: RunDetail,
    inst: RunInstance,
    onDismiss: () -> Unit,
    onSave: (RateRequest) -> Unit,
) {
    val c = LocalCrucibleColors.current
    var hasScore by remember { mutableStateOf(inst.score != null) }
    var scoreVal by remember { mutableFloatStateOf((inst.score ?: 8.0).toFloat()) }
    var notes by remember { mutableStateOf(inst.notes) }
    val checklist = run.promptRef?.checklist.orEmpty()
    val checks = remember {
        mutableStateListOf<Boolean>().apply {
            checklist.indices.forEach { i -> add(inst.checks?.getOrNull(i) == true) }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        title = { Text("Avaliar resultado", style = CrucibleType.h2, color = c.text) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
            ) {
                DnaSwitchRow(
                    title = if (hasScore) "Nota: ${Formatters.fmtScore(scoreVal.toDouble())} / 10" else "Sem nota atribuída",
                    checked = hasScore,
                    onCheckedChange = { hasScore = it },
                )
                if (hasScore) {
                    Slider(
                        value = scoreVal,
                        onValueChange = { scoreVal = (it * 2f).roundToInt() / 2f },
                        valueRange = 0f..10f,
                        steps = 19,
                        colors = SliderDefaults.colors(
                            thumbColor = c.primary,
                            activeTrackColor = c.primary,
                            inactiveTrackColor = c.border,
                        ),
                    )
                }
                if (checklist.isNotEmpty()) {
                    Text("Checklist", style = CrucibleType.caption, color = c.textSecondary)
                    checklist.forEachIndexed { i, item ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = checks[i],
                                onCheckedChange = { checks[i] = it },
                                colors = CheckboxDefaults.colors(checkedColor = c.primary, checkmarkColor = c.onPrimary),
                            )
                            Text(item, style = CrucibleType.small, color = c.text)
                        }
                    }
                }
                DnaTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = "Observações",
                    placeholder = "Anotações sobre qualidade, bugs ou fidelidade",
                    singleLine = false,
                    minLines = 3,
                )
            }
        },
        confirmButton = {
            DnaPrimaryButton("Salvar", onClick = {
                onSave(
                    RateRequest(
                        score = if (hasScore) scoreVal.toDouble() else null,
                        notes = notes,
                        checks = if (checklist.isNotEmpty()) checks.toList() else null,
                    )
                )
            })
        },
        dismissButton = { DnaTextButton("Cancelar", onClick = onDismiss) },
    )
}

private fun liveDurationMs(inst: RunInstance, nowMs: Long): Long? {
    if (inst.durationMs != null) return inst.durationMs
    if (inst.status == "running" && !inst.startedAt.isNullOrBlank()) {
        return runCatching { (nowMs - Instant.parse(inst.startedAt).toEpochMilli()).coerceAtLeast(0L) }.getOrNull()
    }
    return null
}
