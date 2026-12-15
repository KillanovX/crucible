package com.killanovx.crucible.ui.screens

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ChevronLeft
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.OpenInFull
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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.ArenaLeaderboardEntry
import com.killanovx.crucible.data.model.ArenaVoteRequest
import com.killanovx.crucible.data.model.RateRequest
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunInstance
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.components.PreviewWebViewHelper
import com.killanovx.crucible.ui.components.PreviewWebViewState
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@Composable
fun CompareSwipeScreen(
    repo: CrucibleRepository,
    runId: String,
    initialMode: String = "swipe",
    initialBlind: Boolean = false,
    onOpenPreview: (runId: String, instId: String, path: String, title: String) -> Unit,
    onBack: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val runDetails by repo.runDetails.collectAsState()
    val arenaStates by repo.arenaStates.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()

    val run = runDetails[runId]
    val arenaState = arenaStates[runId]

    var mode by remember(runId, initialMode) { mutableStateOf(if (initialMode == "arena") "arena" else "swipe") }
    var blindSwipe by remember(runId, initialBlind) { mutableStateOf(initialBlind) }
    var desktopViewport by remember { mutableStateOf(false) }
    var arenaFocus by remember { mutableStateOf("split") } // split | a | b
    var revealPodium by remember { mutableStateOf(false) }
    var skippedPairKeys by remember(runId) { mutableStateOf(setOf<String>()) }
    var checklistTarget by remember { mutableStateOf<RunInstance?>(null) }
    var statusNotice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(runId) {
        runCatching { repo.loadRunDetail(runId) }
        runCatching { repo.loadRunArena(runId) }
    }

    val orderedInstances = remember(run, blindSwipe, mode) {
        if (run == null) emptyList()
        else if (blindSwipe || mode == "arena") {
            run.instances.withIndex().sortedBy { it.value.blindOrder ?: it.index }.map { it.value }
        } else {
            run.instances
        }
    }

    val hideTime = blindSwipe && uiPrefs.blindHideTime
    val hideTokens = blindSwipe && uiPrefs.blindHideTokens

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
    ) {
        // Barra superior
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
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

            Box(modifier = Modifier.weight(1f)) {
                DnaSegmentedControl(
                    options = listOf("swipe" to "Swipe", "arena" to "A vs B (Arena)"),
                    selectedKey = mode,
                    onSelect = {
                        mode = it
                        statusNotice = null
                    },
                    surfaceContainer = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            // Alternador viewport Desktop 1280px / Mobile 390px
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(CrucibleDimens.rPill))
                    .background(c.surface)
                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                    .clickable { desktopViewport = !desktopViewport }
                    .padding(horizontal = 10.dp, vertical = 9.dp),
            ) {
                Text(
                    text = if (desktopViewport) "1280px" else "390px",
                    style = CrucibleType.numCaption,
                    color = c.text,
                )
            }

            if (mode == "swipe") {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(RoundedCornerShape(CrucibleDimens.rPill))
                        .background(if (blindSwipe) c.fieldHover else c.surface)
                        .border(1.dp, if (blindSwipe) c.borderStrong else c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                        .clickable { blindSwipe = !blindSwipe },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (blindSwipe) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        contentDescription = "Modo cego",
                        tint = c.text,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }

        if (!statusNotice.isNullOrBlank()) {
            Text(
                text = statusNotice!!,
                style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                color = c.textSecondary,
                modifier = Modifier.padding(horizontal = CrucibleDimens.s4, vertical = 2.dp),
            )
        }

        if (run == null || orderedInstances.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Carregando instâncias…", style = CrucibleType.small, color = c.textMuted)
            }
            return
        }

        if (mode == "swipe") {
            val pagerState = rememberPagerState(pageCount = { orderedInstances.size })
            val currentIdx = pagerState.currentPage.coerceIn(0, orderedInstances.lastIndex)
            val currentInst = orderedInstances[currentIdx]
            val currentTitle = if (blindSwipe) {
                currentInst.blindLabel?.takeIf { it.isNotBlank() } ?: Formatters.blindLetter(currentInst.blindOrder ?: currentIdx)
            } else {
                currentInst.effectiveModelLabel()
            }

            // Cabeçalho da página atual + setas para navegar mesmo quando o WebView está ativo
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = CrucibleDimens.s4, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    if (!blindSwipe) {
                        ProviderIcon(currentInst.provider, size = 18.dp)
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "$currentTitle · ${currentIdx + 1} de ${orderedInstances.size}",
                            style = CrucibleType.h3,
                            color = c.text,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (!blindSwipe) {
                            Text(
                                text = buildString {
                                    append(currentInst.effectiveProviderLabel())
                                    if (currentInst.effort.isNotBlank()) append(" · ${currentInst.effort}")
                                    append(" · ${Formatters.modeLabel(currentInst.mode)}")
                                },
                                style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                color = c.textMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    val prevEnabled = currentIdx > 0
                    val nextEnabled = currentIdx < orderedInstances.lastIndex
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(RoundedCornerShape(CrucibleDimens.rPill))
                            .background(c.surface)
                            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                            .clickable(enabled = prevEnabled) {
                                scope.launch { pagerState.animateScrollToPage((currentIdx - 1).coerceAtLeast(0)) }
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Outlined.ChevronLeft,
                            contentDescription = "Anterior",
                            tint = if (prevEnabled) c.text else c.textMuted.copy(alpha = 0.4f),
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(RoundedCornerShape(CrucibleDimens.rPill))
                            .background(c.surface)
                            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                            .clickable(enabled = nextEnabled) {
                                scope.launch { pagerState.animateScrollToPage((currentIdx + 1).coerceAtMost(orderedInstances.lastIndex)) }
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Outlined.ChevronRight,
                            contentDescription = "Próxima",
                            tint = if (nextEnabled) c.text else c.textMuted.copy(alpha = 0.4f),
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    currentInst.primaryPreviewPath()?.let { previewPath ->
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(CrucibleDimens.rPill))
                                .background(c.surface)
                                .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                                .clickable { onOpenPreview(run.id, currentInst.id, previewPath, currentTitle) },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.OpenInFull, contentDescription = "Expandir preview", tint = c.text, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            HorizontalPager(
                state = pagerState,
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
            ) { page ->
                val inst = orderedInstances[page]
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = CrucibleDimens.s3),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .clip(RoundedCornerShape(CrucibleDimens.rLg))
                            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rLg)),
                    ) {
                        EmbeddedInstancePreview(
                            repo = repo,
                            runId = run.id,
                            inst = inst,
                            desktopViewport = desktopViewport,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }

                    // Faixa compacta de métricas respeitando UiPrefs
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(CrucibleDimens.rMd))
                            .background(c.surface)
                            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd))
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DnaStatusText(inst.status, Formatters.statusLabel(inst.status))
                        val summaryText = buildList {
                            inst.verify?.takeIf { it.total > 0 }?.let { add("${it.passed}/${it.total} testes") }
                            if (!hideTime) add(Formatters.fmtDur(inst.durationMs))
                            if (!hideTokens) {
                                val tok = (inst.tokensIn ?: 0L) + (inst.tokensOut ?: 0L)
                                if (tok > 0L) add(Formatters.fmtTok(tok))
                            }
                            if (!blindSwipe) add(Formatters.fmtUsd(inst.effectiveCost()))
                        }.joinToString(" · ")
                        Text(
                            text = summaryText,
                            style = CrucibleType.numCaption,
                            color = c.textSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            // Barra inferior de avaliação instantânea
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(c.surface)
                    .border(1.dp, c.border)
                    .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Nota:", style = CrucibleType.caption, color = c.textMuted)
                    listOf(6, 7, 8, 9, 10).forEach { s ->
                        val active = currentInst.score != null && currentInst.score.roundToInt() == s
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(CrucibleDimens.rPill))
                                .background(if (active) c.primary else c.field)
                                .clickable {
                                    scope.launch {
                                        runCatching {
                                            repo.rateInstance(
                                                run.id,
                                                currentInst.id,
                                                RateRequest(score = s.toDouble(), checks = currentInst.checks, notes = currentInst.notes),
                                            )
                                        }.onSuccess {
                                            statusNotice = "Nota $s/10 registrada."
                                        }.onFailure { err ->
                                            statusNotice = err.message
                                        }
                                    }
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = s.toString(),
                                style = CrucibleType.numCaption,
                                color = if (active) c.onPrimary else c.text,
                            )
                        }
                    }
                }
                DnaSecondaryButton(
                    text = "Checklist",
                    onClick = { checklistTarget = currentInst },
                )
            }
        } else {
            // MODO ARENA A vs B (sempre cego por padrão durante votação)
            val isLandscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
            val eligible = remember(orderedInstances) {
                orderedInstances.filter { it.status != "queued" && it.status != "running" }
            }

            val candidatePair = remember(arenaState, eligible, skippedPairKeys) {
                val srvNext = arenaState?.nextPair
                if (srvNext != null && !skippedPairKeys.contains("${srvNext.instA}|${srvNext.instB}")) {
                    val a = orderedInstances.find { it.id == srvNext.instA }
                    val b = orderedInstances.find { it.id == srvNext.instB }
                    if (a != null && b != null) a to b else null
                } else {
                    var found: Pair<RunInstance, RunInstance>? = null
                    val votedPairs = arenaState?.votes?.map { setOf(it.instA, it.instB) }?.toSet().orEmpty()
                    outer@ for (i in eligible.indices) {
                        for (j in i + 1 until eligible.size) {
                            val a = eligible[i]
                            val b = eligible[j]
                            val key = "${a.id}|${b.id}"
                            if (!votedPairs.contains(setOf(a.id, b.id)) && !skippedPairKeys.contains(key)) {
                                found = a to b
                                break@outer
                            }
                        }
                    }
                    found
                }
            }

            if (candidatePair != null) {
                val (instA, instB) = candidatePair
                val labelA = if (isLandscape) "Esquerda" else "Topo"
                val labelB = if (isLandscape) "Direita" else "Base"

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = CrucibleDimens.s4, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val prog = arenaState?.progress
                    Text(
                        text = if (prog != null && prog.totalPairs > 0) "${prog.uniquePairsVoted}/${prog.totalPairs} pares votados" else "Duelo às cegas",
                        style = CrucibleType.numCaption,
                        color = c.textMuted,
                    )
                    if (!isLandscape) {
                        DnaSegmentedControl(
                            options = listOf("split" to "Dividido", "a" to "Focar A", "b" to "Focar B"),
                            selectedKey = arenaFocus,
                            onSelect = { arenaFocus = it },
                        )
                    }
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(horizontal = CrucibleDimens.s3),
                ) {
                    if (isLandscape) {
                        Row(modifier = Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ArenaPane(
                                repo = repo,
                                runId = run.id,
                                label = labelA,
                                inst = instA,
                                desktopViewport = desktopViewport,
                                onExpand = { path -> onOpenPreview(run.id, instA.id, path, labelA) },
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                            )
                            ArenaPane(
                                repo = repo,
                                runId = run.id,
                                label = labelB,
                                inst = instB,
                                desktopViewport = desktopViewport,
                                onExpand = { path -> onOpenPreview(run.id, instB.id, path, labelB) },
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                            )
                        }
                    } else {
                        Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (arenaFocus != "b") {
                                ArenaPane(
                                    repo = repo,
                                    runId = run.id,
                                    label = labelA,
                                    inst = instA,
                                    desktopViewport = desktopViewport,
                                    onExpand = { path -> onOpenPreview(run.id, instA.id, path, labelA) },
                                    modifier = Modifier.fillMaxWidth().weight(1f),
                                )
                            }
                            if (arenaFocus != "a") {
                                ArenaPane(
                                    repo = repo,
                                    runId = run.id,
                                    label = labelB,
                                    inst = instB,
                                    desktopViewport = desktopViewport,
                                    onExpand = { path -> onOpenPreview(run.id, instB.id, path, labelB) },
                                    modifier = Modifier.fillMaxWidth().weight(1f),
                                )
                            }
                        }
                    }
                }

                // Barra fixa de veredito Arena
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(c.surface)
                        .border(1.dp, c.border)
                        .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    fun castVote(winner: String) {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        scope.launch {
                            runCatching {
                                repo.submitArenaVote(
                                    run.id,
                                    ArenaVoteRequest(instA = instA.id, instB = instB.id, winner = winner, blind = true),
                                )
                            }.onSuccess {
                                skippedPairKeys = skippedPairKeys - "${instA.id}|${instB.id}"
                                arenaFocus = "split"
                            }.onFailure { err ->
                                statusNotice = err.message
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        DnaPrimaryButton("A vence", onClick = { castVote("a") }, modifier = Modifier.weight(1f))
                        DnaSecondaryButton("Empate", onClick = { castVote("tie") }, modifier = Modifier.weight(1f))
                        DnaPrimaryButton("B vence", onClick = { castVote("b") }, modifier = Modifier.weight(1f))
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DnaTextButton("Ambos ruins", onClick = { castVote("both_bad") })
                        val lastVote = arenaState?.votes?.lastOrNull()
                        DnaTextButton(
                            text = "Desfazer",
                            enabled = lastVote != null,
                            onClick = {
                                val vid = lastVote?.id ?: return@DnaTextButton
                                scope.launch {
                                    runCatching { repo.deleteArenaVote(run.id, vid) }
                                        .onFailure { statusNotice = it.message }
                                }
                            },
                        )
                        DnaTextButton(
                            text = "Pular",
                            onClick = { skippedPairKeys = skippedPairKeys + "${instA.id}|${instB.id}" },
                        )
                    }
                }
            } else {
                // Pódio Elo concluído
                ArenaPodiumView(
                    leaderboard = arenaState?.leaderboard.orEmpty(),
                    revealed = revealPodium,
                    onToggleReveal = { revealPodium = !revealPodium },
                    onResetSkipped = if (skippedPairKeys.isNotEmpty()) { { skippedPairKeys = emptySet() } } else null,
                )
            }
        }
    }

    checklistTarget?.let { inst ->
        if (run != null) {
            QuickChecklistDialog(
                run = run,
                inst = inst,
                onDismiss = { checklistTarget = null },
                onSave = { req ->
                    scope.launch {
                        runCatching { repo.rateInstance(run.id, inst.id, req) }
                            .onSuccess {
                                checklistTarget = null
                                statusNotice = "Avaliação atualizada."
                            }
                            .onFailure { statusNotice = it.message }
                    }
                },
            )
        }
    }
}

@Composable
private fun ArenaPane(
    repo: CrucibleRepository,
    runId: String,
    label: String,
    inst: RunInstance,
    desktopViewport: Boolean,
    onExpand: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(CrucibleDimens.rMd))
            .background(c.surface)
            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = CrucibleType.h3, color = c.text)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                inst.verify?.takeIf { it.total > 0 }?.let {
                    Text("${it.passed}/${it.total} testes", style = CrucibleType.numCaption, color = c.textSecondary)
                }
                inst.primaryPreviewPath()?.let { p ->
                    Icon(
                        imageVector = Icons.Outlined.OpenInFull,
                        contentDescription = "Expandir",
                        tint = c.textMuted,
                        modifier = Modifier.size(16.dp).clickable { onExpand(p) },
                    )
                }
            }
        }
        Box(modifier = Modifier.fillMaxWidth().weight(1f)) {
            EmbeddedInstancePreview(
                repo = repo,
                runId = runId,
                inst = inst,
                desktopViewport = desktopViewport,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
private fun ArenaPodiumView(
    leaderboard: List<ArenaLeaderboardEntry>,
    revealed: Boolean,
    onToggleReveal: () -> Unit,
    onResetSkipped: (() -> Unit)?,
) {
    val c = LocalCrucibleColors.current
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CrucibleDimens.s4),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
    ) {
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Pódio da Arena (Elo)", style = CrucibleType.h2, color = c.text)
                        DnaSecondaryButton(
                            text = if (revealed) "Ocultar identidades" else "Revelar identidades",
                            onClick = onToggleReveal,
                        )
                    }
                    if (leaderboard.isEmpty()) {
                        Text(
                            text = "Nenhum voto registrado nesta execução ainda.",
                            style = CrucibleType.small,
                            color = c.textSecondary,
                        )
                    } else {
                        leaderboard.forEachIndexed { idx, entry ->
                            if (idx > 0) HorizontalDivider(color = c.border)
                            val title = if (revealed) {
                                entry.modelLabel.ifBlank { entry.model }
                            } else {
                                entry.blindLabel?.takeIf { it.isNotBlank() } ?: Formatters.blindLetter(entry.blindOrder ?: idx)
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("#${idx + 1}", style = CrucibleType.numBody, color = c.textMuted)
                                    if (revealed) ProviderIcon(entry.provider, size = 16.dp)
                                    Column {
                                        Text(title, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        if (revealed) {
                                            Text(
                                                "${entry.providerLabel.ifBlank { entry.provider }} · ${Formatters.modeLabel(entry.mode)}",
                                                style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                                color = c.textMuted,
                                            )
                                        }
                                    }
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text("Elo ${entry.elo} (±${entry.ciHalf})", style = CrucibleType.numBody, color = c.text)
                                    Text(
                                        "${entry.wins}V · ${entry.ties}E · ${entry.losses}D",
                                        style = CrucibleType.numCaption,
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }
                    }
                    if (onResetSkipped != null) {
                        DnaTextButton("Revisar pares pulados", onClick = onResetSkipped)
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun EmbeddedInstancePreview(
    repo: CrucibleRepository,
    runId: String,
    inst: RunInstance,
    desktopViewport: Boolean,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    val entryPath = inst.primaryPreviewPath()?.trimStart('/')
    if (entryPath == null) {
        Box(
            modifier = modifier.background(c.surface).padding(16.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Nenhum preview visual", style = CrucibleType.h3, color = c.text)
                Text(
                    "${Formatters.statusLabel(inst.status)} · ${inst.fileCount ?: 0} arquivos",
                    style = CrucibleType.small,
                    color = c.textMuted,
                )
            }
        }
        return
    }

    val startUrl = PreviewWebViewHelper.buildPreviewUrl(runId, inst.id, entryPath)
    val bgArgb = c.surface.toArgb()
    val density = LocalDensity.current.density
    val connState by repo.connectionState.collectAsState()
    val isConnected = connState.isConnected
    val webState = remember(runId, inst.id) {
        PreviewWebViewState(
            initialRunId = runId,
            initialInstId = inst.id,
            initialDesktopViewport = desktopViewport,
        )
    }

    AndroidView(
        modifier = modifier
            .background(c.surface)
            .clipToBounds(),
        factory = { ctx ->
            val webView = WebView(ctx).apply {
                setBackgroundColor(bgArgb)
                PreviewWebViewHelper.configureSettings(this, interactive = true, overviewScale = true)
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
                        val forcedVp = if (webState.desktopViewport) {
                            PreviewWebViewHelper.buildDesktopViewportContent(
                                viewWidthPx = webState.viewWidthPx,
                                density = webState.density,
                            )
                        } else {
                            null
                        }
                        return PreviewWebViewHelper.interceptRequest(
                            repo = repo,
                            runId = webState.runId,
                            instId = webState.instId,
                            request = request,
                            forcedViewportContent = forcedVp,
                            onMainFrameError = { webState.mainFrameFailed = true },
                        ) ?: super.shouldInterceptRequest(view, request)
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
            webState.instId = inst.id
            webState.desktopViewport = desktopViewport
            webState.loadedKey = "${inst.id}|$startUrl|$desktopViewport|$isConnected"
            val host = PreviewWebViewHelper.createHostContainer(ctx, webView)
            host.tag = webView
            PreviewWebViewHelper.loadWhenLaidOut(webView, webState, startUrl, density)
            host
        },
        update = { host ->
            val webView = host.tag as? WebView ?: return@AndroidView
            webView.setBackgroundColor(bgArgb)
            webState.runId = runId
            webState.instId = inst.id
            webState.desktopViewport = desktopViewport
            val desiredKey = "${inst.id}|$startUrl|$desktopViewport|$isConnected"
            val prevKey = webState.loadedKey
            if (prevKey != desiredKey) {
                val prevParts = prevKey.split('|')
                val prevInst = prevParts.getOrNull(0)
                val prevUrl = prevParts.getOrNull(1)
                val prevDesktop = prevParts.getOrNull(2) == "true"
                webState.loadedKey = desiredKey
                if (prevInst != inst.id || prevUrl != startUrl || prevDesktop != desktopViewport || (isConnected && webState.mainFrameFailed)) {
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
private fun QuickChecklistDialog(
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
                    placeholder = "Anotações rápidas",
                    singleLine = false,
                    minLines = 2,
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
                    ),
                )
            })
        },
        dismissButton = { DnaTextButton("Cancelar", onClick = onDismiss) },
    )
}
