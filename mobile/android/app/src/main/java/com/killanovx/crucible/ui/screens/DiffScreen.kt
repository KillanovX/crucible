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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.DiffFileSummary
import com.killanovx.crucible.data.model.DiffHunk
import com.killanovx.crucible.data.model.DiffLine
import com.killanovx.crucible.data.model.DiffSummary
import com.killanovx.crucible.data.model.GitDiffResponse
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunInstance
import com.killanovx.crucible.ui.components.DnaDropdown
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.GeistMonoFontFamily
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters

@Composable
fun DiffScreen(
    repo: CrucibleRepository,
    runId: String,
    initialBlind: Boolean = false,
    onBack: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val runDetails by repo.runDetails.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()
    val run = runDetails[runId]

    var compareSource by remember { mutableStateOf("instances") } // instances | git
    var instAId by remember(runId) { mutableStateOf("") }
    var instBId by remember(runId) { mutableStateOf("") }
    var onlyChanged by remember { mutableStateOf(true) }

    var loadingManifest by remember { mutableStateOf(false) }
    var manifestError by remember { mutableStateOf<String?>(null) }
    var files by remember { mutableStateOf<List<DiffFileSummary>>(emptyList()) }
    var diffSummary by remember { mutableStateOf(DiffSummary()) }
    var gitResponse by remember { mutableStateOf<GitDiffResponse?>(null) }

    var selectedPath by remember { mutableStateOf<String?>(null) }
    var loadingHunks by remember { mutableStateOf(false) }
    var hunksError by remember { mutableStateOf<String?>(null) }
    var selectedHunks by remember { mutableStateOf<List<DiffHunk>>(emptyList()) }
    var selectedBinary by remember { mutableStateOf(false) }
    var selectedTooLarge by remember { mutableStateOf(false) }

    LaunchedEffect(runId) {
        runCatching { repo.loadRunDetail(runId) }
    }

    val ordered = remember(run, initialBlind) {
        if (run == null) emptyList()
        else if (initialBlind) run.instances.withIndex().sortedBy { it.value.blindOrder ?: it.index }.map { it.value }
        else run.instances
    }

    LaunchedEffect(ordered) {
        if (ordered.isEmpty()) return@LaunchedEffect
        if (instAId.isBlank() || ordered.none { it.id == instAId }) {
            instAId = ordered.first().id
        }
        if (instBId.isBlank() || ordered.none { it.id == instBId }) {
            instBId = ordered.getOrNull(1)?.id ?: ordered.first().id
        }
        if (ordered.size < 2 && run?.settings?.gitRepo != null) {
            compareSource = "git"
        }
    }

    fun instLabel(inst: RunInstance): String {
        val idx = ordered.indexOfFirst { it.id == inst.id }.coerceAtLeast(0)
        return if (initialBlind) {
            inst.blindLabel?.takeIf { it.isNotBlank() } ?: Formatters.blindLetter(inst.blindOrder ?: idx)
        } else {
            buildString {
                append(inst.effectiveModelLabel())
                if (inst.effort.isNotBlank()) append(" · ${inst.effort}")
                if (inst.repTotal > 1) append(" (${inst.rep}/${inst.repTotal})")
            }
        }
    }

    val hideInspectBlocked = initialBlind && uiPrefs.blindHideInspect
    val hasGitRepo = run?.settings?.gitRepo != null || run?.instances?.any { it.gitResult != null } == true

    LaunchedEffect(runId, compareSource, instAId, instBId, onlyChanged, hideInspectBlocked, run?.workspacePurged) {
        val r: RunDetail = run ?: return@LaunchedEffect
        if (hideInspectBlocked || r.workspacePurged) return@LaunchedEffect
        loadingManifest = true
        manifestError = null
        selectedHunks = emptyList()
        hunksError = null
        if (compareSource == "git" && hasGitRepo) {
            val targetId = instBId.ifBlank { ordered.firstOrNull()?.id.orEmpty() }
            if (targetId.isBlank()) {
                loadingManifest = false
                return@LaunchedEffect
            }
            runCatching { repo.getGitDiff(runId, targetId) }
                .onSuccess { res ->
                    gitResponse = res
                    files = res.files.map { f ->
                        DiffFileSummary(
                            path = f.path,
                            status = "changed",
                            added = f.insertions,
                            removed = f.deletions,
                            binary = f.binary,
                            tooLarge = f.tooLarge,
                        )
                    }
                    diffSummary = DiffSummary(
                        changed = files.size,
                        totalAdded = files.sumOf { it.added },
                        totalRemoved = files.sumOf { it.removed },
                    )
                    if (selectedPath == null || files.none { it.path == selectedPath }) {
                        selectedPath = files.firstOrNull()?.path
                    }
                    loadingManifest = false
                }
                .onFailure { err ->
                    manifestError = err.message
                    loadingManifest = false
                }
        } else {
            if (instAId.isBlank() || instBId.isBlank() || instAId == instBId) {
                files = emptyList()
                diffSummary = DiffSummary()
                loadingManifest = false
                return@LaunchedEffect
            }
            runCatching { repo.getRunDiffManifest(runId, instAId, instBId, onlyChanged) }
                .onSuccess { res ->
                    gitResponse = null
                    files = res.files
                    diffSummary = res.summary
                    if (selectedPath == null || files.none { it.path == selectedPath }) {
                        selectedPath = files.firstOrNull { it.status != "same" }?.path ?: files.firstOrNull()?.path
                    }
                    loadingManifest = false
                }
                .onFailure { err ->
                    manifestError = err.message
                    loadingManifest = false
                }
        }
    }

    LaunchedEffect(runId, compareSource, instAId, instBId, selectedPath, gitResponse, hideInspectBlocked, run?.workspacePurged) {
        val r = run ?: return@LaunchedEffect
        val rel = selectedPath ?: return@LaunchedEffect
        if (hideInspectBlocked || r.workspacePurged) return@LaunchedEffect
        if (compareSource == "git" && gitResponse != null) {
            val f = files.find { it.path == rel }
            selectedBinary = f?.binary == true
            selectedTooLarge = f?.tooLarge == true
            selectedHunks = parseUnifiedPatchForFile(gitResponse?.patch.orEmpty(), rel)
            hunksError = null
            loadingHunks = false
            return@LaunchedEffect
        }
        if (compareSource == "instances" && instAId.isNotBlank() && instBId.isNotBlank() && instAId != instBId) {
            loadingHunks = true
            hunksError = null
            runCatching { repo.getRunDiffFile(runId, instAId, instBId, rel) }
                .onSuccess { res ->
                    selectedBinary = res.binary
                    selectedTooLarge = res.tooLarge
                    selectedHunks = res.hunks
                    loadingHunks = false
                }
                .onFailure { err ->
                    hunksError = err.message
                    loadingHunks = false
                }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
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
            Column(modifier = Modifier.weight(1f)) {
                Text("Diff de código", style = CrucibleType.h2, color = c.text)
                if (run != null) {
                    Text(run.displayName(), style = CrucibleType.small, color = c.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        if (run == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Carregando benchmark…", style = CrucibleType.small, color = c.textMuted)
            }
            return
        }

        if (hideInspectBlocked) {
            Box(modifier = Modifier.fillMaxSize().padding(CrucibleDimens.s4), contentAlignment = Alignment.Center) {
                DnaPanel {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Outlined.Lock, contentDescription = null, tint = c.textMuted, modifier = Modifier.size(28.dp))
                        Text("Código oculto no modo cego", style = CrucibleType.h3, color = c.text)
                        Text(
                            "Desative a restrição de inspeção no modo cego ou avalie antes de revelar o código.",
                            style = CrucibleType.small,
                            color = c.textSecondary,
                        )
                    }
                }
            }
            return
        }

        if (run.workspacePurged) {
            Box(modifier = Modifier.fillMaxSize().padding(CrucibleDimens.s4), contentAlignment = Alignment.Center) {
                DnaPanel {
                    Text("Os arquivos de workspace deste benchmark foram limpos.", style = CrucibleType.body, color = c.textSecondary)
                }
            }
            return
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(CrucibleDimens.s4),
            verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
        ) {
            item {
                DnaPanel {
                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                        if (hasGitRepo && ordered.size >= 2) {
                            DnaSegmentedControl(
                                options = listOf("instances" to "Entre instâncias", "git" to "Base Git"),
                                selectedKey = compareSource,
                                onSelect = {
                                    compareSource = it
                                    selectedPath = null
                                },
                                surfaceContainer = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        if (compareSource == "git" && hasGitRepo) {
                            val opts = ordered.map { it.id to instLabel(it) }
                            DnaDropdown(
                                label = "Instância vs Base Git",
                                options = opts,
                                selected = instBId.ifBlank { ordered.firstOrNull()?.id.orEmpty() },
                                onSelect = { instBId = it },
                            )
                            val gr = gitResponse
                            if (gr != null) {
                                Text(
                                    text = "${gr.branch.ifBlank { "Git" }} (${gr.shortSha.ifBlank { "HEAD" }}) · +${diffSummary.totalAdded} −${diffSummary.totalRemoved}",
                                    style = CrucibleType.numCaption,
                                    color = c.textMuted,
                                )
                            }
                        } else {
                            val opts = ordered.map { it.id to instLabel(it) }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                            ) {
                                Box(modifier = Modifier.weight(1f)) {
                                    DnaDropdown(
                                        label = "Instância A",
                                        options = opts,
                                        selected = instAId,
                                        onSelect = { instAId = it },
                                    )
                                }
                                Box(modifier = Modifier.weight(1f)) {
                                    DnaDropdown(
                                        label = "Instância B",
                                        options = opts,
                                        selected = instBId,
                                        onSelect = { instBId = it },
                                    )
                                }
                            }
                            DnaSwitchRow(
                                title = "Só alterados",
                                subtitle = "${diffSummary.changed} alterados · ${diffSummary.onlyA + diffSummary.onlyB} exclusivos · +${diffSummary.totalAdded} −${diffSummary.totalRemoved}",
                                checked = onlyChanged,
                                onCheckedChange = { onlyChanged = it },
                            )
                        }
                    }
                }
            }

            if (compareSource == "instances" && instAId == instBId) {
                item {
                    DnaPanel {
                        Text("Selecione duas instâncias diferentes para comparar os arquivos.", style = CrucibleType.small, color = c.textSecondary)
                    }
                }
            } else if (loadingManifest) {
                item {
                    DnaPanel {
                        Text("Calculando diferenças…", style = CrucibleType.small, color = c.textMuted)
                    }
                }
            } else if (!manifestError.isNullOrBlank()) {
                item {
                    DnaPanel {
                        Text(manifestError!!, style = CrucibleType.small, color = c.danger)
                    }
                }
            } else if (files.isEmpty()) {
                item {
                    DnaPanel {
                        Text("Nenhuma diferença encontrada entre os workspaces selecionados.", style = CrucibleType.small, color = c.textSecondary)
                    }
                }
            } else {
                item {
                    DnaPanel {
                        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                            Text("Arquivos (${files.size})", style = CrucibleType.h3, color = c.text)
                            files.forEachIndexed { idx, file ->
                                if (idx > 0) HorizontalDivider(color = c.border)
                                val selected = file.path == selectedPath
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                        .background(if (selected) c.field else Color.Transparent)
                                        .clickable { selectedPath = file.path }
                                        .padding(horizontal = 8.dp, vertical = 10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                        Text(
                                            text = file.path,
                                            style = CrucibleType.numBody,
                                            color = c.text,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        Text(
                                            text = statusFileLabel(file),
                                            style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                            color = c.textMuted,
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        if (file.added > 0) {
                                            Text("+${file.added}", style = CrucibleType.numCaption, color = c.success)
                                        }
                                        if (file.removed > 0) {
                                            Text("−${file.removed}", style = CrucibleType.numCaption, color = c.danger)
                                        }
                                        if (file.added == 0 && file.removed == 0) {
                                            Text("0", style = CrucibleType.numCaption, color = c.textMuted)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (selectedPath != null) {
                    item {
                        DnaPanel(padding = 12.dp) {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text(selectedPath!!, style = CrucibleType.h3, color = c.text)
                                when {
                                    loadingHunks -> Text("Carregando diff do arquivo…", style = CrucibleType.small, color = c.textMuted)
                                    !hunksError.isNullOrBlank() -> Text(hunksError!!, style = CrucibleType.small, color = c.danger)
                                    selectedTooLarge -> Text("Arquivo acima de 300 KB (resumido para preservar desempenho).", style = CrucibleType.small, color = c.textSecondary)
                                    selectedBinary -> Text("Arquivo binário.", style = CrucibleType.small, color = c.textSecondary)
                                    selectedHunks.isEmpty() -> Text("Sem diferenças textuais neste arquivo.", style = CrucibleType.small, color = c.textSecondary)
                                    else -> {
                                        val hScroll = rememberScrollState()
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(CrucibleDimens.rSm))
                                                .background(c.elevated)
                                                .border(1.dp, c.border, RoundedCornerShape(CrucibleDimens.rSm))
                                                .horizontalScroll(hScroll)
                                                .padding(vertical = 8.dp),
                                        ) {
                                            selectedHunks.forEachIndexed { hIdx, hunk ->
                                                if (hIdx > 0) {
                                                    Text(
                                                        text = "@@ -${hunk.startA},${hunk.countA} +${hunk.startB},${hunk.countB} @@",
                                                        style = CrucibleType.numCaption,
                                                        color = c.textMuted,
                                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                                    )
                                                }
                                                hunk.lines.forEach { line ->
                                                    val lineBg = when (line.type) {
                                                        "add" -> c.success.copy(alpha = 0.12f)
                                                        "del" -> c.danger.copy(alpha = 0.12f)
                                                        else -> Color.Transparent
                                                    }
                                                    val lineColor = when (line.type) {
                                                        "add" -> c.success
                                                        "del" -> c.danger
                                                        else -> c.text
                                                    }
                                                    val prefix = when (line.type) {
                                                        "add" -> "+"
                                                        "del" -> "-"
                                                        else -> " "
                                                    }
                                                    Row(
                                                        modifier = Modifier
                                                            .background(lineBg)
                                                            .padding(horizontal = 8.dp, vertical = 1.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                    ) {
                                                        Text(
                                                            text = line.lnA?.toString() ?: "",
                                                            fontFamily = GeistMonoFontFamily,
                                                            style = CrucibleType.numCaption,
                                                            color = c.textMuted,
                                                            modifier = Modifier.width(36.dp),
                                                        )
                                                        Text(
                                                            text = line.lnB?.toString() ?: "",
                                                            fontFamily = GeistMonoFontFamily,
                                                            style = CrucibleType.numCaption,
                                                            color = c.textMuted,
                                                            modifier = Modifier.width(36.dp),
                                                        )
                                                        Text(
                                                            text = "$prefix ${line.text}",
                                                            fontFamily = GeistMonoFontFamily,
                                                            style = CrucibleType.code,
                                                            color = lineColor,
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            item { Spacer(Modifier.height(CrucibleDimens.s6)) }
        }
    }
}

private fun statusFileLabel(file: DiffFileSummary): String = when {
    file.binary -> "Binário"
    file.tooLarge -> "Acima de 300 KB"
    file.status == "only_a" -> "Somente em A"
    file.status == "only_b" -> "Somente em B"
    file.status == "same" -> "Idêntico"
    else -> "Alterado"
}

private fun parseUnifiedPatchForFile(patchText: String, targetPath: String): List<DiffHunk> {
    if (patchText.isBlank()) return emptyList()
    val blocks = patchText.split(Regex("(?m)^diff --git ")).filter { it.isNotBlank() }
    val targetBlock = blocks.firstOrNull { block ->
        val firstLine = block.lineSequence().firstOrNull().orEmpty()
        firstLine.endsWith(" b/$targetPath") || firstLine.contains("a/$targetPath ")
    } ?: return emptyList()

    val hunks = mutableListOf<DiffHunk>()
    var curStartA = 1
    var curStartB = 1
    var curCountA = 0
    var curCountB = 0
    var curLines: MutableList<DiffLine>? = null
    var lnA = 1
    var lnB = 1

    fun flush() {
        val list = curLines ?: return
        hunks.add(DiffHunk(curStartA, curStartB, curCountA, curCountB, list))
        curLines = null
    }

    val hunkRegex = Regex("""^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@""")
    for (line in targetBlock.lineSequence().drop(1)) {
        val hm = hunkRegex.find(line)
        if (hm != null) {
            flush()
            curStartA = hm.groupValues[1].toIntOrNull() ?: 1
            curCountA = hm.groupValues[2].toIntOrNull() ?: 1
            curStartB = hm.groupValues[3].toIntOrNull() ?: 1
            curCountB = hm.groupValues[4].toIntOrNull() ?: 1
            lnA = curStartA
            lnB = curStartB
            curLines = mutableListOf()
            continue
        }
        val active = curLines ?: continue
        when {
            line.startsWith("+") && !line.startsWith("+++") -> {
                active.add(DiffLine(type = "add", lnA = null, lnB = lnB, text = line.drop(1)))
                lnB++
            }
            line.startsWith("-") && !line.startsWith("---") -> {
                active.add(DiffLine(type = "del", lnA = lnA, lnB = null, text = line.drop(1)))
                lnA++
            }
            line.startsWith(" ") -> {
                active.add(DiffLine(type = "ctx", lnA = lnA, lnB = lnB, text = line.drop(1)))
                lnA++
                lnB++
            }
        }
    }
    flush()
    return hunks
}
