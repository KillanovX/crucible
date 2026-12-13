package com.killanovx.crucible.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.RateRequest
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunInstance
import com.killanovx.crucible.data.model.ShareRequest
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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
    onReuseConfig: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val detailsMap by repo.runDetails.collectAsState()
    val liveLogs by repo.liveLogs.collectAsState()
    val run = detailsMap[runId]

    var loading by remember { mutableStateOf(run == null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var statusNotice by remember { mutableStateOf<String?>(null) }
    var tab by remember { mutableStateOf("cards") } // cards | table | prompt
    var blindMode by remember { mutableStateOf(false) }

    var ratingInst by remember { mutableStateOf<RunInstance?>(null) }
    var showRenameDialog by remember { mutableStateOf(false) }
    var showShareDialog by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    // Relógio ao vivo para atualizar duração enquanto houver instância rodando
    var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(run?.isRunning) {
        while (run?.isRunning == true) {
            nowMs = System.currentTimeMillis()
            delay(500)
        }
    }

    LaunchedEffect(runId) {
        loading = run == null
        runCatching { repo.loadRunDetail(runId) }
            .onFailure { errorMsg = it.message ?: "Não foi possível carregar o benchmark." }
        loading = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
    ) {
        // Barra superior
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.surface)
                .padding(horizontal = CrucibleDimens.s3, vertical = CrucibleDimens.s2),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DnaTextButton("Voltar", onClick = onBack)
            Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
                DnaTextButton(
                    text = if (blindMode) "Cego: ativo" else "Modo cego",
                    onClick = { blindMode = !blindMode },
                )
                if (run != null) {
                    DnaTextButton("Atualizar", onClick = {
                        scope.launch { runCatching { repo.loadRunDetail(runId) } }
                    })
                }
            }
        }
        HorizontalDivider(color = c.border)

        if (loading && run == null) {
            Column(Modifier.padding(CrucibleDimens.s6)) {
                Text("Carregando benchmark…", style = CrucibleType.body, color = c.textSecondary)
            }
            return
        }

        if (run == null) {
            Column(Modifier.padding(CrucibleDimens.s6), verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                Text(errorMsg ?: "Benchmark não encontrado.", style = CrucibleType.body, color = c.danger)
                DnaSecondaryButton("Tentar novamente", onClick = {
                    scope.launch {
                        runCatching { repo.loadRunDetail(runId) }
                            .onFailure { errorMsg = it.message }
                    }
                })
            }
            return
        }

        val totalCost = run.instances.mapNotNull { it.effectiveCost() }.sum()
        val doneCount = run.instances.count { it.status == "done" }
        val interruptedCount = run.instances.count { it.status == "interrupted" }
        val totalTokens = run.instances.sumOf { (it.tokensIn ?: 0L) + (it.tokensOut ?: 0L) }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(CrucibleDimens.s4),
            verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
        ) {
            // Cabeçalho
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
                    Text(run.displayName(), style = CrucibleType.h1, color = c.text)
                    Text(Formatters.fmtDateTime(run.createdAt), style = CrucibleType.small, color = c.textMuted)
                }
            }

            // Métricas sem caixa (DNA 1.2)
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
                ) {
                    DnaMetric(
                        label = "Concluídas",
                        value = "$doneCount/${run.instances.size}",
                        context = if (run.isRunning) "Em andamento" else "Finalizado",
                        modifier = Modifier.weight(1f),
                    )
                    if (!blindMode) {
                        DnaMetric(
                            label = "Custo total",
                            value = Formatters.fmtUsd(totalCost),
                            context = if (totalTokens > 0) "${Formatters.fmtTok(totalTokens)} tokens" else null,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            // Ações do benchmark
            item {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                    verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1),
                ) {
                    if (interruptedCount > 0) {
                        DnaPrimaryButton("Retomar interrompidas", onClick = {
                            scope.launch {
                                runCatching { repo.resumeRun(run.id) }
                                    .onSuccess { statusNotice = "Instâncias interrompidas retomadas." }
                                    .onFailure { statusNotice = it.message }
                            }
                        })
                    }
                    DnaTextButton("Reusar", onClick = {
                        repo.setReuseDraft(run)
                        onReuseConfig()
                    })
                    DnaTextButton("Renomear", onClick = { showRenameDialog = true })
                    if (!run.isRunning && !run.workspacePurged) {
                        DnaTextButton("Compartilhar", onClick = { showShareDialog = true })
                        DnaTextButton("Limpar arquivos", onClick = {
                            scope.launch {
                                runCatching { repo.purgeRunWorkspace(run.id) }
                                    .onSuccess { statusNotice = "Workspaces limpos mantendo as métricas." }
                                    .onFailure { statusNotice = it.message }
                            }
                        })
                    }
                    DnaTextButton(
                        text = if (confirmDelete) "Confirmar exclusão?" else "Excluir",
                        danger = true,
                        onClick = {
                            if (confirmDelete) {
                                scope.launch {
                                    runCatching { repo.deleteRun(run.id) }
                                        .onSuccess { onBack() }
                                        .onFailure { statusNotice = it.message }
                                }
                            } else {
                                confirmDelete = true
                            }
                        },
                    )
                }
            }

            if (!statusNotice.isNullOrBlank()) {
                item {
                    Text(statusNotice!!, style = CrucibleType.small, color = c.textSecondary)
                }
            }

            item {
                DnaSegmentedControl(
                    options = listOf("cards" to "Cards", "table" to "Tabela", "prompt" to "Prompt"),
                    selectedKey = tab,
                    onSelect = { tab = it },
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            when (tab) {
                "cards" -> {
                    itemsIndexed(run.instances, key = { _, it -> it.id }) { idx, inst ->
                        val title = if (blindMode) Formatters.blindLetter(idx) else inst.effectiveModelLabel()
                        val logTail = liveLogs["${run.id}/${inst.id}"].orEmpty().takeLast(4)
                        InstanceCard(
                            run = run,
                            inst = inst,
                            title = title,
                            blindMode = blindMode,
                            nowMs = nowMs,
                            logTail = logTail,
                            onPreview = { entry -> onOpenPreview(run.id, inst.id, entry, title) },
                            onLog = { onOpenLog(run.id, inst.id, title) },
                            onTimeline = { onOpenTimeline(run.id, inst.id, title) },
                            onFiles = { onOpenFiles(run.id, inst.id, title) },
                            onRate = { ratingInst = inst },
                            onCancel = {
                                scope.launch { runCatching { repo.cancelInstance(run.id, inst.id) } }
                            },
                            onRetry = {
                                scope.launch {
                                    runCatching { repo.retryInstance(run.id, inst.id) }
                                        .onSuccess { statusNotice = "Nova repetição adicionada à fila." }
                                        .onFailure { statusNotice = it.message }
                                }
                            },
                            onRerun = {
                                scope.launch { runCatching { repo.rerunInstance(run.id, inst.id) } }
                            },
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
                                run.instances.forEachIndexed { idx, inst ->
                                    if (idx > 0) HorizontalDivider(color = c.border)
                                    val label = if (blindMode) Formatters.blindLetter(idx) else inst.effectiveModelLabel()
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Column(modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2)) {
                                            Text(label, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            if (!blindMode) {
                                                Text(
                                                    "${inst.effectiveProviderLabel()} · ${Formatters.modeLabel(inst.mode)}",
                                                    style = CrucibleType.caption,
                                                    color = c.textMuted,
                                                )
                                            }
                                        }
                                        Column(horizontalAlignment = Alignment.End) {
                                            Text(
                                                text = buildString {
                                                    append(Formatters.fmtDur(liveDurationMs(inst, nowMs)))
                                                    if (!blindMode) append(" · ${Formatters.fmtUsd(inst.effectiveCost())}")
                                                },
                                                style = CrucibleType.numBody,
                                                color = c.text,
                                            )
                                            val extra = buildList {
                                                inst.score?.let { add("Nota ${Formatters.fmtScore(it)}") }
                                                inst.verify?.takeIf { it.total > 0 }?.let { add("${it.passed}/${it.total} testes") }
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
                }

                "prompt" -> {
                    item {
                        DnaPanel {
                            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                Text("Prompt enviado", style = CrucibleType.h2, color = c.text)
                                Text(run.prompt, style = CrucibleType.body, color = c.text)
                                if (run.followUps.isNotEmpty()) {
                                    HorizontalDivider(color = c.border)
                                    Text("Turnos seguintes", style = CrucibleType.h3, color = c.text)
                                    run.followUps.forEachIndexed { idx, fu ->
                                        Text("Turno ${idx + 2}: $fu", style = CrucibleType.small, color = c.textSecondary)
                                    }
                                }
                                HorizontalDivider(color = c.border)
                                Text("Configuração", style = CrucibleType.h3, color = c.text)
                                Text(
                                    "Permissões: ${run.settings.permissions} · Execução: ${if (run.settings.schedule == "sequential") "Sequencial" else "Paralela"} · Limite: ${run.settings.timeoutMin} min · Repetições: ${run.settings.repeats}x",
                                    style = CrucibleType.small,
                                    color = c.textSecondary,
                                )
                            }
                        }
                    }
                }
            }

            item { Spacer(Modifier.height(CrucibleDimens.s8)) }
        }
    }

    // Modal de avaliação (nota, checklist e observações)
    val currentRunNonNull = run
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
            text = {
                DnaTextField(value = newName, onValueChange = { newName = it }, label = "Nome")
            },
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

    if (showShareDialog && run != null) {
        var shareBlind by remember { mutableStateOf(true) }
        var shareVoting by remember { mutableStateOf(false) }
        var sharing by remember { mutableStateOf(false) }
        var shareUrl by remember { mutableStateOf<String?>(null) }
        var shareErr by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { showShareDialog = false },
            containerColor = c.surface,
            title = { Text("Compartilhar benchmark", style = CrucibleType.h2, color = c.text) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    DnaSwitchRow("Pacote cego", "Oculta nomes de modelos e custos", shareBlind, { shareBlind = it })
                    DnaSwitchRow("Permitir votação", "Quem abre o link escolhe o melhor resultado", shareVoting, { shareVoting = it })
                    if (!shareUrl.isNullOrBlank()) {
                        Text("Link publicado:", style = CrucibleType.caption, color = c.textMuted)
                        Text(shareUrl!!, style = CrucibleType.numCaption, color = c.text)
                    }
                    if (!shareErr.isNullOrBlank()) {
                        Text(shareErr!!, style = CrucibleType.small, color = c.danger)
                    }
                }
            },
            confirmButton = {
                if (shareUrl == null) {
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
                    )
                } else {
                    DnaPrimaryButton("Fechar", onClick = { showShareDialog = false })
                }
            },
            dismissButton = { DnaTextButton("Cancelar", onClick = { showShareDialog = false }) },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InstanceCard(
    run: RunDetail,
    inst: RunInstance,
    title: String,
    blindMode: Boolean,
    nowMs: Long,
    logTail: List<String>,
    onPreview: (String) -> Unit,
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

    DnaPanel {
        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2)) {
                    Text(title, style = CrucibleType.h2, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (!blindMode) {
                        val sub = listOfNotNull(
                            inst.effectiveProviderLabel().takeIf { it.isNotBlank() },
                            inst.effort.takeIf { it.isNotBlank() },
                            Formatters.modeLabel(inst.mode),
                            if (inst.repTotal > 1) "rep ${inst.rep}/${inst.repTotal}" else null,
                        ).joinToString(" · ")
                        Text(sub, style = CrucibleType.caption, color = c.textMuted)
                    }
                }
                DnaStatusText(
                    status = inst.status,
                    label = if (inst.status == "running" && durMs != null) {
                        "Rodando · ${Formatters.fmtElapsed(durMs)}"
                    } else {
                        Formatters.statusLabel(inst.status)
                    },
                )
            }

            // Métricas da instância
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
            ) {
                MetricMini("Tempo", Formatters.fmtDur(durMs), Modifier.weight(1f))
                if (!blindMode) {
                    MetricMini("Custo", Formatters.fmtUsd(inst.effectiveCost()), Modifier.weight(1f))
                    val toks = if (inst.tokensIn != null || inst.tokensOut != null) {
                        "${Formatters.fmtTok(inst.tokensIn ?: 0)} / ${Formatters.fmtTok(inst.tokensOut ?: 0)}"
                    } else "—"
                    MetricMini("Tokens", toks, Modifier.weight(1.3f))
                } else {
                    inst.score?.let { MetricMini("Nota", Formatters.fmtScore(it), Modifier.weight(1f)) }
                }
            }

            // Testes automáticos e nota
            val verify = inst.verify
            if (verify != null && verify.total > 0) {
                val color = if (verify.passed == verify.total) c.success else if (verify.passed == 0) c.danger else c.warning
                Text(
                    text = "Testes automáticos: ${verify.passed}/${verify.total} aprovados",
                    style = CrucibleType.numCaption.copy(fontWeight = FontWeight.Medium),
                    color = color,
                )
            }
            if (!blindMode && inst.score != null) {
                Text("Nota: ${Formatters.fmtScore(inst.score)} / 10", style = CrucibleType.numCaption, color = c.textSecondary)
            }
            if (inst.notes.isNotBlank()) {
                Text(inst.notes, style = CrucibleType.small, color = c.textSecondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }

            // Trecho ao vivo do log enquanto roda
            if (inst.status == "running" && logTail.isNotEmpty() && !blindMode) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(CrucibleDimens.rSm))
                        .background(c.elevated)
                        .padding(CrucibleDimens.s2),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    logTail.forEach { line ->
                        Text(line, style = CrucibleType.code, color = c.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }

            // Ações da instância (botões de texto — DNA 1.8)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s1),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1),
            ) {
                if (inst.isActive()) {
                    DnaTextButton("Log ao vivo", onClick = onLog)
                    DnaTextButton("Cancelar", danger = true, onClick = onCancel)
                } else {
                    if (!run.workspacePurged && !previewPath.isNullOrBlank()) {
                        DnaTextButton("Preview", onClick = { onPreview(previewPath) })
                    }
                    if (!run.workspacePurged && !blindMode) {
                        DnaTextButton("Log", onClick = onLog)
                        DnaTextButton("Linha do tempo", onClick = onTimeline)
                        DnaTextButton("Arquivos", onClick = onFiles)
                    }
                    DnaTextButton(if (inst.score != null) "Editar nota" else "Avaliar", onClick = onRate)
                    if (!run.workspacePurged && run.promptRef?.verify == true) {
                        DnaTextButton("Verificar", onClick = onVerify)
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

@Composable
private fun MetricMini(label: String, value: String, modifier: Modifier = Modifier) {
    val c = LocalCrucibleColors.current
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = CrucibleType.caption, color = c.textMuted)
        Text(value, style = CrucibleType.numBody, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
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
