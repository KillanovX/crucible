package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.CreatePresetRequest
import com.killanovx.crucible.data.model.CreateRunRequest
import com.killanovx.crucible.data.model.CreateScheduleRequest
import com.killanovx.crucible.data.model.CreateSuiteRequest
import com.killanovx.crucible.data.model.EstimateResponse
import com.killanovx.crucible.data.model.GitRepoSettings
import com.killanovx.crucible.data.model.NewInstanceSpec
import com.killanovx.crucible.data.model.QuotaPolicy
import com.killanovx.crucible.data.model.RunSettings
import com.killanovx.crucible.data.model.SchedulePayload
import com.killanovx.crucible.ui.components.DnaDropdown
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private data class DraftInstance(
    val uid: Int,
    val provider: String,
    val model: String,
    val effort: String,
    val mode: String,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NewBenchmarkScreen(
    repo: CrucibleRepository,
    onRunCreated: (String) -> Unit,
    onSuiteCreated: (String) -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val config by repo.config.collectAsState()
    val prompts by repo.prompts.collectAsState()
    val gitRepos by repo.gitRepos.collectAsState()
    val presets by repo.presets.collectAsState()
    val connState by repo.connectionState.collectAsState()
    val reuseDraft by repo.reuseDraft.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()

    val availableProviders = remember(config, uiPrefs.showExperimental) {
        val cfg = config ?: return@remember emptyList()
        cfg.providers.entries
            .filter { (_, info) -> !info.experimental || uiPrefs.showExperimental }
            .sortedByDescending { (key, _) -> cfg.availability[key] == true }
    }

    var isSuite by remember { mutableStateOf(false) }
    var selectedPromptId by remember { mutableStateOf("") }
    var promptText by remember { mutableStateOf("") }
    var suiteName by remember { mutableStateOf("") }
    val selectedSuitePrompts = remember { mutableStateListOf<String>() }
    val followUps = remember { mutableStateListOf<String>() }

    var nextUid by remember { mutableStateOf(1) }
    val instances = remember { mutableStateListOf<DraftInstance>() }

    var showStd by remember { mutableStateOf(false) }
    var permissions by remember { mutableStateOf("full") }
    var timeoutMinText by remember { mutableStateOf("20") }
    var repeatsText by remember { mutableStateOf("1") }
    var schedule by remember { mutableStateOf("parallel") }
    var maxParallelText by remember { mutableStateOf("4") }
    var measureQuota by remember { mutableStateOf(true) }
    var rulesText by remember { mutableStateOf("") }
    var selectedGitRepoId by remember { mutableStateOf("") }
    var gitRef by remember { mutableStateOf("HEAD") }
    var gitVerifyCmd by remember { mutableStateOf("") }

    var estimate by remember { mutableStateOf<EstimateResponse?>(null) }
    var submitting by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var scheduleMsg by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(config, availableProviders) {
        val cfg = config ?: return@LaunchedEffect
        if (rulesText.isBlank() && cfg.rules.isNotBlank()) rulesText = cfg.rules
        if (instances.isEmpty() && availableProviders.isNotEmpty()) {
            val first = availableProviders.first()
            val model = first.value.models.firstOrNull()?.id.orEmpty()
            val effort = first.value.effortsFor(model).firstOrNull().orEmpty()
            instances.add(DraftInstance(nextUid++, first.key, model, effort, "pure"))
        }
    }

    LaunchedEffect(reuseDraft) {
        val draft = reuseDraft ?: return@LaunchedEffect
        isSuite = false
        selectedPromptId = draft.promptId.orEmpty()
        promptText = draft.prompt
        followUps.clear()
        followUps.addAll(draft.followUps)
        permissions = draft.settings.permissions
        timeoutMinText = draft.settings.timeoutMin.toString()
        repeatsText = draft.settings.repeats.toString()
        schedule = draft.settings.schedule
        maxParallelText = draft.settings.maxParallel.toString()
        measureQuota = draft.settings.measureQuota
        selectedGitRepoId = draft.settings.gitRepo?.repoId.orEmpty()
        gitRef = draft.settings.gitRepo?.ref?.ifBlank { "HEAD" } ?: "HEAD"
        gitVerifyCmd = draft.settings.gitRepo?.verifyCmd.orEmpty()
        if (draft.rules.isNotBlank()) rulesText = draft.rules
        instances.clear()
        val seenGroups = mutableSetOf<String>()
        for (inst in draft.instances) {
            if (seenGroups.add(inst.group.ifBlank { inst.id })) {
                instances.add(DraftInstance(nextUid++, inst.provider, inst.model, inst.effort, inst.mode))
            }
        }
        repo.setReuseDraft(null)
    }

    fun buildSettings(): RunSettings = RunSettings(
        permissions = permissions,
        timeoutMin = (timeoutMinText.toIntOrNull() ?: 20).coerceIn(1, 240),
        repeats = (repeatsText.toIntOrNull() ?: 1).coerceIn(1, 20),
        schedule = schedule,
        maxParallel = (maxParallelText.toIntOrNull() ?: 4).coerceIn(0, 20),
        measureQuota = measureQuota,
        gitRepo = selectedGitRepoId.takeIf { it.isNotBlank() }?.let { gid ->
            GitRepoSettings(
                repoId = gid,
                ref = gitRef.trim().ifBlank { "HEAD" },
                verifyCmd = gitVerifyCmd.trim().ifBlank { null },
            )
        },
    )

    fun buildSpecs(): List<NewInstanceSpec> = instances.map {
        NewInstanceSpec(provider = it.provider, model = it.model, effort = it.effort, mode = it.mode)
    }

    LaunchedEffect(instances.toList(), repeatsText, selectedPromptId, connState.isConnected) {
        if (!connState.isConnected || instances.isEmpty()) {
            estimate = null
            return@LaunchedEffect
        }
        delay(450)
        runCatching {
            repo.estimate(
                CreateRunRequest(
                    prompt = promptText.ifBlank { "x" },
                    promptId = selectedPromptId.ifBlank { null },
                    settings = buildSettings(),
                    instances = buildSpecs(),
                )
            )
        }.onSuccess { estimate = it }
    }

    fun launchBenchmark(scheduleOnReset: Boolean = false) {
        errorMsg = null
        scheduleMsg = null
        if (!connState.isConnected) {
            errorMsg = "Conecte-se ao PC antes de enviar um benchmark."
            return
        }
        if (instances.isEmpty()) {
            errorMsg = "Adicione ao menos uma instância."
            return
        }
        if (instances.any { it.model.isBlank() }) {
            errorMsg = "Informe o modelo em todas as instâncias."
            return
        }
        val cleanFollowUps = followUps.map { it.trim() }.filter { it.isNotEmpty() }
        if (isSuite && selectedSuitePrompts.isEmpty()) {
            errorMsg = "Selecione ao menos um prompt para a suíte."
            return
        }
        if (!isSuite && promptText.trim().isEmpty()) {
            errorMsg = "Digite um prompt ou escolha um da biblioteca."
            return
        }

        submitting = true
        scope.launch {
            if (scheduleOnReset) {
                runCatching {
                    repo.createSchedule(
                        CreateScheduleRequest(
                            title = if (isSuite) suiteName.trim().ifBlank { "Suíte (${selectedSuitePrompts.size} prompts)" } else promptText.lineSequence().firstOrNull()?.take(60).orEmpty(),
                            kind = if (isSuite) "suite" else "run",
                            scheduleKind = "on_quota_reset",
                            quotaPolicy = QuotaPolicy(enabled = true, pauseAtPct = 85, resumeMarginMin = 2),
                            missedPolicy = "pause",
                            payload = SchedulePayload(
                                name = if (isSuite) suiteName.trim().ifBlank { "Suíte de prompts" } else null,
                                prompt = if (isSuite) "" else promptText,
                                promptId = if (isSuite) null else selectedPromptId.ifBlank { null },
                                promptIds = if (isSuite) selectedSuitePrompts.toList() else emptyList(),
                                followUps = cleanFollowUps,
                                rules = rulesText.ifBlank { null },
                                settings = buildSettings(),
                                instances = buildSpecs(),
                            ),
                        )
                    )
                }.onSuccess {
                    submitting = false
                    scheduleMsg = "Adicionado à fila agendada (aguarda janela 5h livre)."
                }.onFailure { err ->
                    submitting = false
                    errorMsg = err.message ?: "Não foi possível agendar a execução."
                }
                return@launch
            }

            if (isSuite) {
                runCatching {
                    repo.createSuite(
                        CreateSuiteRequest(
                            name = suiteName.trim().ifBlank { "Suíte de prompts" },
                            promptIds = selectedSuitePrompts.toList(),
                            followUps = cleanFollowUps,
                            rules = rulesText.ifBlank { null },
                            settings = buildSettings(),
                            instances = buildSpecs(),
                        )
                    )
                }.onSuccess { suite ->
                    submitting = false
                    if (suite.id.isNotBlank()) onSuiteCreated(suite.id)
                }.onFailure { err ->
                    submitting = false
                    errorMsg = err.message ?: "Não foi possível criar a suíte."
                }
            } else {
                runCatching {
                    repo.createRun(
                        CreateRunRequest(
                            prompt = promptText,
                            promptId = selectedPromptId.ifBlank { null },
                            followUps = cleanFollowUps,
                            rules = rulesText.ifBlank { null },
                            settings = buildSettings(),
                            instances = buildSpecs(),
                        )
                    )
                }.onSuccess { run ->
                    submitting = false
                    if (run.id.isNotBlank()) onRunCreated(run.id)
                }.onFailure { err ->
                    submitting = false
                    errorMsg = err.message ?: "Não foi possível iniciar o benchmark."
                }
            }
        }
    }

    val est = estimate
    val estSummary = remember(est, isSuite, selectedSuitePrompts.size) {
        if (est == null) return@remember ""
        val mult = if (isSuite) selectedSuitePrompts.size.coerceAtLeast(1) else 1
        buildList {
            est.effectiveTotalCost()?.takeIf { it > 0.0 }?.let {
                add("Estimativa ~${Formatters.fmtUsd(it * mult)}")
            }
            est.pp?.let { add("cota Claude ~+${(it * mult).roundToInt()} pp") }
            est.current?.let { add("atual 5h: ${Formatters.fmtPct(it)}") }
        }.joinToString(" · ")
    }

    var showSavePresetDialog by remember { mutableStateOf(false) }
    var presetNotice by remember { mutableStateOf<String?>(null) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
        contentPadding = PaddingValues(CrucibleDimens.s4),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
    ) {
        item {
            Column(
                modifier = Modifier.padding(horizontal = 4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text("Novo benchmark", style = CrucibleType.h1, color = c.text)
                Text(
                    text = presetNotice ?: estSummary.ifBlank { "Enviado para execução imediata no seu PC." },
                    style = if (estSummary.isNotBlank() && presetNotice == null) CrucibleType.numCaption else CrucibleType.small,
                    color = if (presetNotice != null) c.success else c.textMuted,
                )
            }
        }

        if (presets.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                    Text("Bancadas salvas", style = CrucibleType.h3, color = c.text, modifier = Modifier.padding(horizontal = 4.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                        items(presets, key = { it.id }) { preset ->
                            val distinctProviders = preset.instances.map { it.provider }.distinct().take(3)
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(CrucibleDimens.rMd))
                                    .background(c.surface)
                                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd))
                                    .clickable {
                                        instances.clear()
                                        preset.instances.forEach { spec ->
                                            instances.add(DraftInstance(nextUid++, spec.provider, spec.model, spec.effort, spec.mode))
                                        }
                                        permissions = preset.settings.permissions
                                        timeoutMinText = preset.settings.timeoutMin.toString()
                                        repeatsText = preset.settings.repeats.toString()
                                        schedule = preset.settings.schedule
                                        maxParallelText = preset.settings.maxParallel.toString()
                                        measureQuota = preset.settings.measureQuota
                                        preset.rules?.takeIf { it.isNotBlank() }?.let { rulesText = it }
                                        presetNotice = "Bancada \"${preset.name}\" aplicada."
                                    }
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
                                    Text(preset.name, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${preset.instances.size} instâncias", style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            DnaSegmentedControl(
                options = listOf("single" to "Benchmark único", "suite" to "Suíte de prompts"),
                selectedKey = if (isSuite) "suite" else "single",
                onSelect = { isSuite = (it == "suite") },
                surfaceContainer = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        // PROMPT OU SUÍTE
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    if (!isSuite) {
                        val libOptions = listOf("" to "Prompt livre") + prompts.map { p ->
                            val suffix = if (p.verify) " · testes" else ""
                            p.id to "${p.displayTitle()}$suffix"
                        }
                        DnaDropdown(
                            label = "Biblioteca de prompts",
                            options = libOptions,
                            selected = selectedPromptId,
                            onSelect = { id ->
                                selectedPromptId = id
                                if (id.isBlank()) return@DnaDropdown
                                prompts.firstOrNull { it.id == id }?.let { promptText = it.effectivePrompt() }
                            },
                        )
                        DnaTextField(
                            value = promptText,
                            onValueChange = { promptText = it },
                            label = "Prompt",
                            placeholder = "Construa uma landing page para uma cafeteria artesanal chamada Grão Norte.",
                            hint = "Enviado sem alteração para todas as instâncias.",
                            singleLine = false,
                            minLines = 5,
                        )
                    } else {
                        DnaTextField(
                            value = suiteName,
                            onValueChange = { suiteName = it },
                            label = "Nome da suíte",
                            placeholder = "Suíte de prompts",
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Prompts (${selectedSuitePrompts.size}/${prompts.size})", style = CrucibleType.caption, color = c.textSecondary)
                            Row {
                                DnaTextButton("Com testes", onClick = {
                                    selectedSuitePrompts.clear()
                                    selectedSuitePrompts.addAll(prompts.filter { it.verify }.map { it.id })
                                })
                                DnaTextButton("Todos", onClick = {
                                    selectedSuitePrompts.clear()
                                    selectedSuitePrompts.addAll(prompts.map { it.id })
                                })
                                DnaTextButton("Limpar", onClick = { selectedSuitePrompts.clear() })
                            }
                        }
                        prompts.forEach { p ->
                            val checked = p.id in selectedSuitePrompts
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                    .clickable {
                                        if (checked) selectedSuitePrompts.remove(p.id) else selectedSuitePrompts.add(p.id)
                                    }
                                    .padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = checked,
                                    onCheckedChange = {
                                        if (it) { if (p.id !in selectedSuitePrompts) selectedSuitePrompts.add(p.id) }
                                        else selectedSuitePrompts.remove(p.id)
                                    },
                                    colors = CheckboxDefaults.colors(
                                        checkedColor = c.primary,
                                        checkmarkColor = c.onPrimary,
                                        uncheckedColor = c.borderStrong,
                                    ),
                                )
                                Column {
                                    Text(p.displayTitle(), style = CrucibleType.body, color = c.text)
                                    Text(
                                        text = listOfNotNull(
                                            p.category.takeIf { it.isNotBlank() },
                                            p.difficulty.takeIf { it.isNotBlank() },
                                            if (p.verify) "testes automáticos" else null,
                                        ).joinToString(" · "),
                                        style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }
                    }

                    HorizontalDivider(color = c.border)

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Turnos seguintes", style = CrucibleType.caption, color = c.textSecondary)
                        DnaTextButton("Adicionar turno", onClick = { followUps.add("") })
                    }
                    followUps.forEachIndexed { idx, txt ->
                        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                            DnaTextField(
                                value = txt,
                                onValueChange = { followUps[idx] = it },
                                placeholder = "Instrução do turno ${idx + 2}",
                                singleLine = false,
                                minLines = 2,
                                modifier = Modifier.weight(1f),
                            )
                            DnaTextButton("Remover", danger = true, onClick = { followUps.removeAt(idx) })
                        }
                    }
                }
            }
        }

        // INSTÂNCIAS
        item {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                Text("Instâncias (${instances.size})", style = CrucibleType.h2, color = c.text, modifier = Modifier.padding(horizontal = 4.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                    verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                ) {
                    DnaTextButton(
                        text = "Salvar bancada",
                        enabled = instances.isNotEmpty(),
                        onClick = { showSavePresetDialog = true },
                    )
                    DnaTextButton(
                        text = "Variar modos",
                        enabled = instances.isNotEmpty(),
                        onClick = {
                            val base = instances.firstOrNull() ?: return@DnaTextButton
                            val extras = listOf("pure", "skills", "full")
                                .filter { it != base.mode }
                                .map { m -> base.copy(uid = nextUid++, mode = m) }
                            instances.addAll(1, extras)
                        },
                    )
                    DnaSecondaryButton(
                        text = "Adicionar",
                        onClick = {
                            val first = instances.firstOrNull()
                            if (first != null) {
                                instances.add(0, first.copy(uid = nextUid++))
                            } else if (availableProviders.isNotEmpty()) {
                                val firstProv = availableProviders.first()
                                val firstModel = firstProv.value.models.firstOrNull()?.id.orEmpty()
                                instances.add(
                                    0,
                                    DraftInstance(
                                        nextUid++,
                                        firstProv.key,
                                        firstModel,
                                        firstProv.value.effortsFor(firstModel).firstOrNull().orEmpty(),
                                        "pure",
                                    )
                                )
                            }
                        },
                    )
                }
            }
        }

        itemsIndexed(instances, key = { _, item -> item.uid }) { idx, inst ->
            val provMap = config?.providers.orEmpty()
            val avail = config?.availability.orEmpty()
            val provInfo = provMap[inst.provider]
            val provOptions = availableProviders.map { (k, info) ->
                val ok = avail[k] == true
                k to (info.label.ifBlank { k } + if (!ok) " (não instalado)" else "")
            }.let { list ->
                if (list.any { it.first == inst.provider }) list
                else list + (inst.provider to (provInfo?.label?.ifBlank { inst.provider } ?: inst.provider))
            }
            val modelOptions = (provInfo?.models.orEmpty()).map { it.id to it.displayLabel() }
            val modelEfforts = provInfo?.effortsFor(inst.model).orEmpty()
            val effortOptions = listOf("" to "Padrão") + modelEfforts.map { it to it }
            val modeOptions = listOf("pure" to "Só o modelo", "skills" to "Com skills", "full" to "Livre")

            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            ProviderIcon(inst.provider, size = 16.dp)
                            Text("Instância ${idx + 1}", style = CrucibleType.h3, color = c.text)
                        }
                        if (instances.size > 1) {
                            DnaTextButton("Remover", danger = true, onClick = { instances.removeAt(idx) })
                        }
                    }

                    DnaDropdown(
                        label = "Ferramenta",
                        options = provOptions.ifEmpty { listOf(inst.provider to inst.provider) },
                        selected = inst.provider,
                        leadingIcon = { ProviderIcon(inst.provider, size = 15.dp) },
                        onSelect = { newProv ->
                            val newInfo = provMap[newProv]
                            val newModel = newInfo?.models?.firstOrNull()?.id.orEmpty()
                            val newEfforts = newInfo?.effortsFor(newModel).orEmpty()
                            instances[idx] = inst.copy(
                                provider = newProv,
                                model = newModel,
                                effort = newEfforts.firstOrNull().orEmpty(),
                            )
                        },
                    )

                    if (modelOptions.isNotEmpty()) {
                        DnaDropdown(
                            label = "Modelo",
                            options = modelOptions,
                            selected = inst.model,
                            onSelect = { newModel ->
                                val nextEfforts = provInfo?.effortsFor(newModel).orEmpty()
                                val nextEffort = if (inst.effort in nextEfforts) inst.effort else ""
                                instances[idx] = inst.copy(model = newModel, effort = nextEffort)
                            },
                        )
                    } else {
                        DnaTextField(
                            value = inst.model,
                            onValueChange = { instances[idx] = inst.copy(model = it) },
                            label = "Modelo",
                            placeholder = "ID do modelo (ex.: anthropic/claude-sonnet-4-5)",
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                        if (effortOptions.size > 1) {
                            DnaDropdown(
                                label = "Esforço",
                                options = effortOptions,
                                selected = inst.effort,
                                onSelect = { instances[idx] = inst.copy(effort = it) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        DnaDropdown(
                            label = "Modo",
                            options = modeOptions,
                            selected = inst.mode,
                            onSelect = { instances[idx] = inst.copy(mode = it) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }

        // OPÇÕES DE EXECUÇÃO (RECOLHÍVEL)
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { showStd = !showStd },
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text("Opções da execução", style = CrucibleType.h2, color = c.text)
                            Text(
                                "${if (schedule == "sequential") "Sequencial" else "Paralela"} · ${repeatsText}x · ${timeoutMinText} min",
                                style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                color = c.textMuted,
                            )
                        }
                        Text(if (showStd) "Ocultar" else "Editar", style = CrucibleType.caption, color = c.textSecondary)
                    }

                    if (showStd) {
                        HorizontalDivider(color = c.border)
                        DnaDropdown(
                            label = "Permissões do agente",
                            options = listOf("full" to "Total (sem bloqueios)", "edits" to "Somente edições"),
                            selected = permissions,
                            onSelect = { permissions = it },
                        )
                        DnaDropdown(
                            label = "Ordem de execução",
                            options = listOf("parallel" to "Paralela (mais rápida)", "sequential" to "Sequencial (uma por vez)"),
                            selected = schedule,
                            onSelect = { schedule = it },
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                            DnaTextField(
                                value = timeoutMinText,
                                onValueChange = { timeoutMinText = it.filter(Char::isDigit) },
                                label = "Tempo limite (min)",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f),
                            )
                            DnaTextField(
                                value = repeatsText,
                                onValueChange = { repeatsText = it.filter(Char::isDigit) },
                                label = "Repetições",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f),
                            )
                        }
                        if (schedule == "parallel") {
                            DnaTextField(
                                value = maxParallelText,
                                onValueChange = { maxParallelText = it.filter(Char::isDigit) },
                                label = "Máximo em paralelo (0 = sem limite)",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            )
                        }
                        DnaSwitchRow(
                            title = "Medir cota do Claude",
                            subtitle = "Registra consumo nas janelas de 5h e 7d ao iniciar e concluir.",
                            checked = measureQuota,
                            onCheckedChange = { measureQuota = it },
                        )
                        DnaTextField(
                            value = rulesText,
                            onValueChange = { rulesText = it },
                            label = "Regras do workspace",
                            singleLine = false,
                            minLines = 3,
                            mono = true,
                        )
                        if (gitRepos.isNotEmpty()) {
                            val repoOpts = listOf("" to "Pasta limpa (isolada)") + gitRepos.map { r ->
                                r.id to "${r.name}${if (r.branch.isNotBlank()) " · ${r.branch}" else ""}"
                            }
                            DnaDropdown(
                                label = "Repositório Git autorizado",
                                options = repoOpts,
                                selected = selectedGitRepoId,
                                onSelect = { selectedGitRepoId = it },
                            )
                            if (selectedGitRepoId.isNotBlank()) {
                                Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    DnaTextField(
                                        value = gitRef,
                                        onValueChange = { gitRef = it },
                                        label = "Branch ou commit",
                                        modifier = Modifier.weight(1f),
                                    )
                                    DnaTextField(
                                        value = gitVerifyCmd,
                                        onValueChange = { gitVerifyCmd = it },
                                        label = "Comando verificar",
                                        placeholder = "Ex.: npm test",
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // ERRO E BOTÃO METÁLICO DE DISPARO (espelha o CTA Metallic Liquid Chrome do Desktop!)
        item {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                if (!errorMsg.isNullOrBlank()) {
                    Text(
                        text = errorMsg!!,
                        style = CrucibleType.small,
                        color = c.danger,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
                if (!scheduleMsg.isNullOrBlank()) {
                    Text(
                        text = scheduleMsg!!,
                        style = CrucibleType.small,
                        color = c.success,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
                MetallicPillButton(
                    text = when {
                        submitting -> "Enviando para o PC…"
                        isSuite -> "Rodar suíte (${selectedSuitePrompts.size} prompts)"
                        else -> "Rodar benchmark no PC"
                    },
                    enabled = !submitting && connState.isConnected,
                    onClick = { launchBenchmark(false) },
                    modifier = Modifier.fillMaxWidth(),
                )
                DnaSecondaryButton(
                    text = "Agendar no reset 5h",
                    enabled = !submitting && connState.isConnected,
                    onClick = { launchBenchmark(true) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        item { Spacer(Modifier.height(CrucibleDimens.s4)) }
    }

    if (showSavePresetDialog) {
        var presetName by remember { mutableStateOf("") }
        var presetDesc by remember { mutableStateOf("") }
        var savingPreset by remember { mutableStateOf(false) }
        var presetErr by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!savingPreset) showSavePresetDialog = false },
            containerColor = c.surface,
            title = { Text("Salvar bancada", style = CrucibleType.h2, color = c.text) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    DnaTextField(
                        value = presetName,
                        onValueChange = { presetName = it },
                        label = "Nome da bancada",
                        placeholder = "Ex.: Opus + Codex padrão",
                    )
                    DnaTextField(
                        value = presetDesc,
                        onValueChange = { presetDesc = it },
                        label = "Descrição (opcional)",
                        placeholder = "Notas sobre o conjunto de modelos",
                    )
                    if (!presetErr.isNullOrBlank()) {
                        Text(presetErr!!, style = CrucibleType.small, color = c.danger)
                    }
                }
            },
            confirmButton = {
                DnaPrimaryButton(
                    text = if (savingPreset) "Salvando…" else "Salvar",
                    enabled = !savingPreset && presetName.isNotBlank() && instances.isNotEmpty(),
                    onClick = {
                        savingPreset = true
                        presetErr = null
                        scope.launch {
                            runCatching {
                                repo.createPreset(
                                    CreatePresetRequest(
                                        name = presetName.trim(),
                                        description = presetDesc.trim(),
                                        instances = buildSpecs(),
                                        settings = buildSettings(),
                                        rules = rulesText.ifBlank { null },
                                    )
                                )
                            }.onSuccess { saved ->
                                savingPreset = false
                                showSavePresetDialog = false
                                presetNotice = "Bancada \"${saved.name}\" salva."
                            }.onFailure { err ->
                                savingPreset = false
                                presetErr = err.message ?: "Não foi possível salvar a bancada."
                            }
                        }
                    },
                )
            },
            dismissButton = { DnaTextButton("Cancelar", enabled = !savingPreset, onClick = { showSavePresetDialog = false }) },
        )
    }
}
