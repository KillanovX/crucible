package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.CreateRunRequest
import com.killanovx.crucible.data.model.CreateSuiteRequest
import com.killanovx.crucible.data.model.EstimateResponse
import com.killanovx.crucible.data.model.NewInstanceSpec
import com.killanovx.crucible.data.model.RunSettings
import com.killanovx.crucible.ui.components.DnaDropdown
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class DraftInstance(
    val uid: Int,
    val provider: String,
    val model: String,
    val effort: String,
    val mode: String,
)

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
    val connState by repo.connectionState.collectAsState()
    val reuseDraft by repo.reuseDraft.collectAsState()

    val availableProviders = remember(config) {
        val cfg = config ?: return@remember emptyList()
        cfg.providers.entries
            .filter { (_, info) -> !info.experimental }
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

    var estimate by remember { mutableStateOf<EstimateResponse?>(null) }
    var submitting by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    // Inicializa com 1 instância padrão disponível no PC
    LaunchedEffect(config) {
        val cfg = config ?: return@LaunchedEffect
        if (rulesText.isBlank() && cfg.rules.isNotBlank()) rulesText = cfg.rules
        if (instances.isEmpty() && availableProviders.isNotEmpty()) {
            val first = availableProviders.first()
            val model = first.value.models.firstOrNull()?.id.orEmpty()
            val effort = first.value.efforts.firstOrNull().orEmpty()
            instances.add(DraftInstance(nextUid++, first.key, model, effort, "pure"))
        }
    }

    // Aplica "Reusar configuração" se disparado de um benchmark existente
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
        repeats = (repeatsText.toIntOrNull() ?: 1).coerceIn(1, 10),
        schedule = schedule,
        maxParallel = (maxParallelText.toIntOrNull() ?: 4).coerceIn(0, 20),
        measureQuota = measureQuota,
    )

    fun buildSpecs(): List<NewInstanceSpec> = instances.map {
        NewInstanceSpec(provider = it.provider, model = it.model, effort = it.effort, mode = it.mode)
    }

    // Estima custo/tempo automaticamente ao alterar instâncias ou repetições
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

    fun launchBenchmark() {
        errorMsg = null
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

        submitting = true
        scope.launch {
            if (isSuite) {
                if (selectedSuitePrompts.isEmpty()) {
                    submitting = false
                    errorMsg = "Selecione ao menos um prompt para a suíte."
                    return@launch
                }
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
                    onSuiteCreated(suite.id)
                }.onFailure { err ->
                    submitting = false
                    errorMsg = err.message ?: "Não foi possível criar a suíte."
                }
            } else {
                if (promptText.trim().isEmpty()) {
                    submitting = false
                    errorMsg = "Digite um prompt ou escolha um da biblioteca."
                    return@launch
                }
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
                    onRunCreated(run.id)
                }.onFailure { err ->
                    submitting = false
                    errorMsg = err.message ?: "Não foi possível iniciar o benchmark."
                }
            }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
        contentPadding = PaddingValues(CrucibleDimens.s4),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                Text("Novo benchmark", style = CrucibleType.h1, color = c.text)
                val est = estimate
                val estSummary = buildList {
                    est?.costUsd?.let { add("Estimativa ~${Formatters.fmtUsd(it)}") }
                    est?.durationMs?.let { add(Formatters.fmtDur(it)) }
                    est?.claudeFiveHourPct?.let { add("cota Claude ~${Formatters.fmtPct(it)}") }
                }.joinToString(" · ")
                if (estSummary.isNotBlank()) {
                    Text(estSummary, style = CrucibleType.numCaption, color = c.textMuted)
                } else {
                    Text("Enviado para execução imediata no seu PC.", style = CrucibleType.small, color = c.textMuted)
                }
            }
        }

        item {
            DnaSegmentedControl(
                options = listOf("single" to "Benchmark único", "suite" to "Suíte de prompts"),
                selectedKey = if (isSuite) "suite" else "single",
                onSelect = { isSuite = (it == "suite") },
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
                                prompts.firstOrNull { it.id == id }?.let { promptText = it.body }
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
                                    .clickable {
                                        if (checked) selectedSuitePrompts.remove(p.id) else selectedSuitePrompts.add(p.id)
                                    }
                                    .padding(vertical = CrucibleDimens.s1),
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
                                            if (p.verify) "com testes automáticos" else null,
                                        ).joinToString(" · "),
                                        style = CrucibleType.caption,
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }
                    }

                    // Turnos seguintes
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

        // CABEÇALHO INSTÂNCIAS
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Instâncias (${instances.size})", style = CrucibleType.h2, color = c.text)
                Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                    DnaTextButton(
                        text = "Variar modos",
                        enabled = instances.isNotEmpty(),
                        onClick = {
                            val base = instances.lastOrNull() ?: return@DnaTextButton
                            for (m in listOf("pure", "skills", "full")) {
                                if (m != base.mode) {
                                    instances.add(base.copy(uid = nextUid++, mode = m))
                                }
                            }
                        },
                    )
                    DnaSecondaryButton(
                        text = "Adicionar",
                        onClick = {
                            val last = instances.lastOrNull()
                            if (last != null) {
                                instances.add(last.copy(uid = nextUid++))
                            } else if (availableProviders.isNotEmpty()) {
                                val first = availableProviders.first()
                                instances.add(
                                    DraftInstance(
                                        nextUid++,
                                        first.key,
                                        first.value.models.firstOrNull()?.id.orEmpty(),
                                        first.value.efforts.firstOrNull().orEmpty(),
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
            }
            val modelOptions = (provInfo?.models.orEmpty()).map { it.id to it.displayLabel() }
            val effortOptions = listOf("" to "Padrão") + (provInfo?.efforts.orEmpty()).map { it to it }
            val modeOptions = listOf("pure" to "Só o modelo", "skills" to "Com skills", "full" to "Livre")

            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Instância ${idx + 1}", style = CrucibleType.h3, color = c.text)
                        if (instances.size > 1) {
                            DnaTextButton("Remover", danger = true, onClick = { instances.removeAt(idx) })
                        }
                    }

                    DnaDropdown(
                        label = "Ferramenta",
                        options = provOptions.ifEmpty { listOf(inst.provider to inst.provider) },
                        selected = inst.provider,
                        onSelect = { newProv ->
                            val newInfo = provMap[newProv]
                            instances[idx] = inst.copy(
                                provider = newProv,
                                model = newInfo?.models?.firstOrNull()?.id.orEmpty(),
                                effort = newInfo?.efforts?.firstOrNull().orEmpty(),
                            )
                        },
                    )

                    if (modelOptions.isNotEmpty()) {
                        DnaDropdown(
                            label = "Modelo",
                            options = modelOptions,
                            selected = inst.model,
                            onSelect = { instances[idx] = inst.copy(model = it) },
                        )
                    } else {
                        DnaTextField(
                            value = inst.model,
                            onValueChange = { instances[idx] = inst.copy(model = it) },
                            label = "Modelo",
                            placeholder = "ID do modelo",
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

        // PADRONIZAÇÃO (recolhível)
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
                            Text("Padronização e regras", style = CrucibleType.h3, color = c.text)
                            Text(
                                "${if (schedule == "parallel") "Paralela" else "Sequencial"} · ${timeoutMinText} min · ${repeatsText}x",
                                style = CrucibleType.caption,
                                color = c.textMuted,
                            )
                        }
                        Text(if (showStd) "Ocultar" else "Editar", style = CrucibleType.small.copy(fontWeight = FontWeight.Medium), color = c.textSecondary)
                    }

                    if (showStd) {
                        HorizontalDivider(color = c.border)
                        DnaDropdown(
                            label = "Permissões",
                            options = listOf(
                                "full" to "Total, sem bloqueios (recomendado)",
                                "edits" to "Só editar arquivos",
                            ),
                            selected = permissions,
                            onSelect = { permissions = it },
                        )
                        DnaDropdown(
                            label = "Execução",
                            options = listOf(
                                "parallel" to "Paralela, todas juntas",
                                "sequential" to "Sequencial, ordem aleatória",
                            ),
                            selected = schedule,
                            onSelect = { schedule = it },
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                            DnaTextField(
                                value = timeoutMinText,
                                onValueChange = { timeoutMinText = it.filter { ch -> ch.isDigit() } },
                                label = "Tempo limite (min)",
                                mono = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f),
                            )
                            DnaTextField(
                                value = repeatsText,
                                onValueChange = { repeatsText = it.filter { ch -> ch.isDigit() } },
                                label = "Repetições",
                                mono = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f),
                            )
                            if (schedule == "parallel") {
                                DnaTextField(
                                    value = maxParallelText,
                                    onValueChange = { maxParallelText = it.filter { ch -> ch.isDigit() } },
                                    label = "Máx. juntas",
                                    mono = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                        DnaSwitchRow(
                            title = "Ler cota do Claude ao final",
                            checked = measureQuota,
                            onCheckedChange = { measureQuota = it },
                        )
                        DnaTextField(
                            value = rulesText,
                            onValueChange = { rulesText = it },
                            label = "Regras do workspace (CLAUDE.md / AGENTS.md / GEMINI.md)",
                            singleLine = false,
                            minLines = 4,
                            mono = true,
                        )
                    }
                }
            }
        }

        // ERRO & BOTÃO ENVIAR
        item {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                if (!errorMsg.isNullOrBlank()) {
                    Text(errorMsg!!, style = CrucibleType.small, color = c.danger)
                }
                DnaPrimaryButton(
                    text = when {
                        submitting -> "Enviando ao PC…"
                        isSuite -> "Rodar suíte no PC"
                        else -> "Rodar benchmark no PC"
                    },
                    enabled = !submitting && connState.isConnected,
                    onClick = { launchBenchmark() },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        item { Spacer(Modifier.height(CrucibleDimens.s8)) }
    }
}
