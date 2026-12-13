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
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.text.style.TextOverflow
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.ui.components.DnaMetric
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaProgressBar
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaStatusText
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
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
    val connState by repo.connectionState.collectAsState()

    var search by remember { mutableStateOf("") }
    var periodDays by remember { mutableStateOf("all") } // all | 1 | 7 | 30

    LaunchedEffect(connState.isConnected) {
        if (connState.isConnected) repo.refreshHistory()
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
    val doneRows = remember(filtered) { filtered.filter { it.status == "done" } }
    val avgDur = remember(doneRows) {
        val ds = doneRows.mapNotNull { it.durationMs }
        if (ds.isEmpty()) null else ds.average().toLong()
    }

    // Ranking por modelo
    data class ModelAgg(
        val key: String,
        val label: String,
        val provider: String,
        val count: Int,
        val done: Int,
        val avgCost: Double?,
        val avgDur: Long?,
        val avgScore: Double?,
    )

    val byModel = remember(filtered) {
        filtered.groupBy { "${it.provider}/${it.model}" }.values.map { list ->
            val first = list.first()
            val costs = list.mapNotNull { it.effectiveCost() }
            val durs = list.mapNotNull { it.durationMs }
            val scores = list.mapNotNull { it.score }
            ModelAgg(
                key = "${first.provider}/${first.model}",
                label = first.modelLabel.ifBlank { first.model },
                provider = first.providerLabel.ifBlank { first.provider },
                count = list.size,
                done = list.count { it.status == "done" },
                avgCost = if (costs.isEmpty()) null else costs.average(),
                avgDur = if (durs.isEmpty()) null else durs.average().toLong(),
                avgScore = if (scores.isEmpty()) null else scores.average(),
            )
        }.sortedByDescending { it.avgScore ?: -1.0 }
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
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    Text("Histórico e uso", style = CrucibleType.h1, color = c.text)
                    Text("${filtered.size} instâncias registradas", style = CrucibleType.small, color = c.textMuted)
                }
                DnaTextButton("Atualizar", onClick = { scope.launch { repo.refreshHistory() } })
            }
        }

        // COTAS EM TEMPO REAL
        item {
            QuotaSection(quota = quota)
        }

        // MÉTRICAS CHAVE (sem caixa — DNA 1.2)
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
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
        }

        // FILTROS
        item {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                DnaTextField(
                    value = search,
                    onValueChange = { search = it },
                    placeholder = "Filtrar por prompt ou modelo",
                )
                DnaSegmentedControl(
                    options = listOf("all" to "Tudo", "1" to "Hoje", "7" to "7 dias", "30" to "30 dias"),
                    selectedKey = periodDays,
                    onSelect = { periodDays = it },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        // POR MODELO
        if (byModel.isNotEmpty()) {
            item {
                DnaPanel {
                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                        Text("Por modelo", style = CrucibleType.h2, color = c.text)
                        byModel.forEachIndexed { idx, m ->
                            if (idx > 0) HorizontalDivider(color = c.border)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s2)) {
                                    Text(m.label, style = CrucibleType.h3, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${m.provider} · ${m.done}/${m.count} ok", style = CrucibleType.caption, color = c.textMuted)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        text = buildString {
                                            m.avgScore?.let { append("Nota ${Formatters.fmtScore(it)} · ") }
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

        // TODAS AS INSTÂNCIAS
        item {
            Text("Execuções recentes", style = CrucibleType.h2, color = c.text)
        }

        items(filtered.take(60), key = { "${it.runId}/${it.instId}" }) { row ->
            DnaPanel(onClick = { if (row.runId.isNotBlank()) onOpenRun(row.runId) }) {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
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
                    ) {
                        Text(
                            text = "${row.modelLabel.ifBlank { row.model }} · ${row.providerLabel.ifBlank { row.provider }}",
                            style = CrucibleType.small,
                            color = c.textSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            text = "${Formatters.fmtDur(row.durationMs)} · ${Formatters.fmtUsd(row.effectiveCost())}",
                            style = CrucibleType.numCaption,
                            color = c.textSecondary,
                        )
                    }
                    Text(Formatters.fmtDateTime(row.createdAt), style = CrucibleType.caption, color = c.textMuted)
                }
            }
        }

        item { Spacer(Modifier.height(CrucibleDimens.s8)) }
    }
}

@Composable
private fun QuotaSection(quota: JsonObject) {
    val c = LocalCrucibleColors.current
    val items = remember(quota) { extractQuotaItems(quota) }
    if (items.isEmpty()) return

    DnaPanel {
        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
            Text("Cotas dos provedores", style = CrucibleType.h2, color = c.text)
            items.forEach { q ->
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(q.label, style = CrucibleType.small, color = c.text)
                        Text(Formatters.fmtPct(q.utilization), style = CrucibleType.numBody, color = c.text)
                    }
                    DnaProgressBar(fraction = q.utilization.toFloat())
                    if (q.sub.isNotBlank()) {
                        Text(q.sub, style = CrucibleType.caption, color = c.textMuted)
                    }
                }
            }
        }
    }
}

private data class QuotaBarItem(val label: String, val utilization: Double, val sub: String)

private fun extractQuotaItems(quota: JsonObject): List<QuotaBarItem> {
    val out = mutableListOf<QuotaBarItem>()
    // Claude (five_hour / seven_day)
    val claude = runCatching { quota["claude"]?.jsonObject }.getOrNull()
    if (claude != null) {
        val fh = runCatching { claude["five_hour"]?.jsonObject }.getOrNull()
        val fhUtil = fh?.get("utilization")?.jsonPrimitive?.doubleOrNull
        if (fhUtil != null) {
            val reset = Formatters.fmtReset(fh["resetsAt"]?.jsonPrimitive?.longOrNull)
            out.add(QuotaBarItem("Claude · janela 5 horas", fhUtil, reset))
        }
        val sd = runCatching { claude["seven_day"]?.jsonObject }.getOrNull()
        val sdUtil = sd?.get("utilization")?.jsonPrimitive?.doubleOrNull
        if (sdUtil != null) {
            val reset = Formatters.fmtReset(sd["resetsAt"]?.jsonPrimitive?.longOrNull)
            out.add(QuotaBarItem("Claude · janela 7 dias", sdUtil, reset))
        }
    }
    // Codex
    val codex = runCatching { quota["codex"]?.jsonObject }.getOrNull()
    if (codex != null) {
        for (key in listOf("primary", "secondary")) {
            val w = runCatching { codex[key]?.jsonObject }.getOrNull() ?: continue
            val u = w["utilization"]?.jsonPrimitive?.doubleOrNull ?: continue
            val mins = w["windowMinutes"]?.jsonPrimitive?.intOrNull
            val reset = Formatters.fmtReset(w["resetsAt"]?.jsonPrimitive?.longOrNull)
            out.add(QuotaBarItem("Codex · ${Formatters.codexWindowLabel(mins)}", u, reset))
        }
    }
    // Antigravity
    val agy = runCatching { quota["antigravity"]?.jsonObject }.getOrNull()
    val pools = runCatching { agy?.get("pools")?.jsonObject }.getOrNull()
    if (pools != null) {
        for ((name, el) in pools) {
            val pool = runCatching { el.jsonObject }.getOrNull() ?: continue
            val u = pool["utilization"]?.jsonPrimitive?.doubleOrNull ?: continue
            val reset = pool["resetText"]?.jsonPrimitive?.contentOrNull.orEmpty()
            out.add(QuotaBarItem("Antigravity · $name", u, reset))
        }
    }
    return out
}
