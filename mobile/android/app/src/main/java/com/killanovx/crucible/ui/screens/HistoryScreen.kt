package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.QuotaParser
import com.killanovx.crucible.ui.components.DnaDropdown
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaSearchPill
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.components.QuotaRingsSection
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch
import java.time.Instant

@Composable
fun HistoryScreen(
    repo: CrucibleRepository,
    onOpenRun: (String) -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val history by repo.history.collectAsState()
    val quota by repo.quota.collectAsState()
    val config by repo.config.collectAsState()
    val connState by repo.connectionState.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()
    val arenaLeaderboard by repo.arenaLeaderboard.collectAsState()

    var search by remember { mutableStateOf("") }
    var periodDays by remember { mutableStateOf("all") } // all | 1 | 7 | 30
    var rankBy by remember { mutableStateOf("score") } // score | elo | tests | cost | time

    LaunchedEffect(connState.isConnected) {
        if (connState.isConnected) {
            repo.refreshHistory()
            runCatching { repo.loadArenaLeaderboard() }
        }
    }

    val quotaCards = remember(quota, config) {
        QuotaParser.parseProviderCards(
            quota = quota,
            config = config,
            formatReset = { Formatters.fmtReset(it) },
            formatCodexWindow = { Formatters.codexWindowLabel(it) },
        )
    }

    val filtered = remember(history, search, periodDays) {
        val q = search.trim().lowercase()
        val cutoff = periodDays.toLongOrNull()?.let { Instant.now().minusSeconds(it * 86400L) }
        history.filter { row ->
            val okTime = cutoff == null || runCatching { Instant.parse(row.createdAt).isAfter(cutoff) }.getOrDefault(true)
            val okSearch = q.isEmpty() ||
                row.displayRunName().lowercase().contains(q) ||
                row.modelLabel.lowercase().contains(q) ||
                row.model.lowercase().contains(q) ||
                row.providerLabel.lowercase().contains(q)
            okTime && okSearch
        }
    }

    val totalCost = remember(filtered) { filtered.mapNotNull { it.effectiveCost() }.sum() }
    val totalTokens = remember(filtered) { filtered.sumOf { (it.tokensIn ?: 0L) + (it.tokensOut ?: 0L) } }
    val doneRows = remember(filtered) { filtered.filter { it.status == "done" } }
    val avgDur = remember(doneRows) {
        val ds = doneRows.mapNotNull { it.durationMs }
        if (ds.isEmpty()) null else ds.average().toLong()
    }

    data class ModelAgg(
        val key: String,
        val providerKey: String,
        val label: String,
        val provider: String,
        val count: Int,
        val done: Int,
        val avgCost: Double?,
        val avgDur: Long?,
        val avgScore: Double?,
        val avgTestRate: Double?,
    )

    val byModel = remember(filtered, rankBy) {
        val list = filtered.groupBy { "${it.provider}/${it.model}" }.values.map { rows ->
            val first = rows.first()
            val costs = rows.mapNotNull { it.effectiveCost() }
            val durs = rows.mapNotNull { it.durationMs }
            val scores = rows.mapNotNull { it.score }
            val testRates = rows.mapNotNull { r ->
                val tot = r.verifyTotal
                val pass = r.verifyPassed
                if (tot != null && tot > 0 && pass != null) pass.toDouble() / tot.toDouble() else null
            }
            ModelAgg(
                key = "${first.provider}/${first.model}",
                providerKey = first.provider,
                label = first.modelLabel.ifBlank { first.model },
                provider = first.providerLabel.ifBlank { first.provider },
                count = rows.size,
                done = rows.count { it.status == "done" },
                avgCost = if (costs.isEmpty()) null else costs.average(),
                avgDur = if (durs.isEmpty()) null else durs.average().toLong(),
                avgScore = if (scores.isEmpty()) null else scores.average(),
                avgTestRate = if (testRates.isEmpty()) null else testRates.average(),
            )
        }
        when (rankBy) {
            "tests" -> list.sortedByDescending { it.avgTestRate ?: -1.0 }
            "cost" -> list.sortedBy { it.avgCost ?: Double.MAX_VALUE }
            "time" -> list.sortedBy { it.avgDur ?: Long.MAX_VALUE }
            else -> list.sortedByDescending { it.avgScore ?: -1.0 }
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
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Histórico e uso", style = CrucibleType.h1, color = c.text)
                    Text("${filtered.size} instâncias registradas", style = CrucibleType.small, color = c.textMuted)
                }
                DnaSecondaryButton(
                    text = "Atualizar",
                    onClick = {
                        scope.launch {
                            repo.refreshHistory()
                            runCatching { repo.loadArenaLeaderboard() }
                        }
                    },
                )
            }
        }

        // ANÉIS DE COTA + JANELAS EM TEMPO REAL (idêntico ao Desktop!)
        if (quotaCards.isNotEmpty()) {
            item {
                QuotaRingsSection(cards = quotaCards, quotaDisplayMode = uiPrefs.quotaDisplayMode)
            }
        }

        // MÉTRICAS BENTO 2x2
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    DnaMetric(
                        label = "Custo acumulado",
                        value = Formatters.fmtUsd(totalCost),
                        context = "${doneRows.size}/${filtered.size} concluídas",
                        modifier = Modifier.weight(1f),
                    )
                    DnaMetric(
                        label = "Tempo médio",
                        value = Formatters.fmtDur(avgDur),
                        context = "${byModel.size} modelos",
                        modifier = Modifier.weight(1f),
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    DnaMetric(
                        label = "Tokens totais",
                        value = Formatters.fmtTok(totalTokens),
                        context = "Entrada + saída",
                        modifier = Modifier.weight(1f),
                    )
                    val topModel = byModel.firstOrNull()
                    DnaMetric(
                        label = "Líder atual",
                        value = topModel?.avgScore?.let { Formatters.fmtScore(it) }
                            ?: topModel?.avgTestRate?.let { Formatters.fmtPct(it) }
                            ?: "—",
                        context = topModel?.label ?: "Sem dados",
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // FILTROS (search-pill + segmented pill)
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                DnaSearchPill(
                    value = search,
                    onValueChange = { search = it },
                    placeholder = "Buscar prompt ou modelo",
                )
                DnaSegmentedControl(
                    options = listOf("all" to "Tudo", "1" to "Hoje", "7" to "7 dias", "30" to "30 dias"),
                    selectedKey = periodDays,
                    onSelect = { periodDays = it },
                    surfaceContainer = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        // RANKING POR MODELO
        val arenaRows = arenaLeaderboard?.leaderboard.orEmpty()
        if (byModel.isNotEmpty() || arenaRows.isNotEmpty()) {
            item {
                DnaPanel {
                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                        Text("Ranking por modelo", style = CrucibleType.h2, color = c.text)
                        DnaDropdown(
                            options = listOf(
                                "score" to "Ordenar por nota média",
                                "elo" to "Ordenar por Elo (Arena)",
                                "tests" to "Ordenar por testes aprovados",
                                "cost" to "Ordenar por menor custo médio",
                                "time" to "Ordenar por menor tempo médio",
                            ),
                            selected = rankBy,
                            onSelect = {
                                rankBy = it
                                if (it == "elo") {
                                    scope.launch { runCatching { repo.loadArenaLeaderboard() } }
                                }
                            },
                        )
                        if (rankBy == "elo") {
                            if (arenaRows.isEmpty()) {
                                Text("Nenhum voto da Arena registrado ainda.", style = CrucibleType.small, color = c.textSecondary)
                            } else {
                                arenaRows.forEachIndexed { idx, entry ->
                                    if (idx > 0) HorizontalDivider(color = c.border)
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
                                            ProviderIcon(entry.provider, size = 16.dp)
                                            Column {
                                                Text(
                                                    entry.modelLabel.ifBlank { entry.model },
                                                    style = CrucibleType.h3,
                                                    color = c.text,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                                Text(
                                                    "${entry.providerLabel.ifBlank { entry.provider }} · ${entry.battles} duelos",
                                                    style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                                    color = c.textMuted,
                                                )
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
                        } else {
                            byModel.forEachIndexed { idx, m ->
                                if (idx > 0) HorizontalDivider(color = c.border)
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
                                        ProviderIcon(m.providerKey, size = 16.dp)
                                        Column {
                                            Text(m.label, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("${m.provider} · ${m.done}/${m.count} ok", style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                                        }
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            text = buildString {
                                                m.avgScore?.let { append("Nota ${Formatters.fmtScore(it)} · ") }
                                                m.avgTestRate?.let { append("${Formatters.fmtPct(it)} testes · ") }
                                                append(Formatters.fmtUsd(m.avgCost))
                                            },
                                            style = CrucibleType.numBody,
                                            color = c.text,
                                        )
                                        Text(Formatters.fmtDur(m.avgDur), style = CrucibleType.numCaption, color = c.textMuted)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // EXECUÇÕES RECENTES
        item {
            Text(
                text = "Todas as instâncias",
                style = CrucibleType.h2,
                color = c.text,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }

        itemsIndexed(
            items = filtered.take(80),
            key = { idx, it -> "${it.runId}/${it.effectiveInstanceId()}/$idx" },
        ) { _, row ->
            DnaPanel(onClick = { if (row.runId.isNotBlank()) onOpenRun(row.runId) }, padding = 16.dp) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = row.displayRunName(),
                            style = CrucibleType.h3,
                            color = c.text,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2),
                        )
                        DnaStatusText(row.status, Formatters.statusLabel(row.status))
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                        ) {
                            ProviderIcon(row.provider, size = 14.dp)
                            Text(
                                text = "${row.modelLabel.ifBlank { row.model }} · ${row.providerLabel.ifBlank { row.provider }}",
                                style = CrucibleType.small,
                                color = c.textSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Text(
                            text = "${Formatters.fmtDur(row.durationMs)} · ${Formatters.fmtUsd(row.effectiveCost())}",
                            style = CrucibleType.numCaption,
                            color = c.textSecondary,
                        )
                    }
                    Text(Formatters.fmtDateTime(row.createdAt), style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                }
            }
        }

        item { Spacer(Modifier.height(CrucibleDimens.s4)) }
    }
}
