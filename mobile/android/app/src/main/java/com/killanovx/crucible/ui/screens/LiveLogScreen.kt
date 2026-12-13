package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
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
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlinx.coroutines.launch

@Composable
fun LiveLogScreen(
    repo: CrucibleRepository,
    runId: String,
    instId: String,
    title: String,
    onBack: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val liveLogs by repo.liveLogs.collectAsState()
    val lines = liveLogs["$runId/$instId"].orEmpty()
    val listState = rememberLazyListState()

    var loading by remember { mutableStateOf(true) }
    var autoScroll by remember { mutableStateOf(true) }

    LaunchedEffect(runId, instId) {
        loading = true
        runCatching { repo.loadLog(runId, instId) }
        loading = false
    }

    LaunchedEffect(lines.size, autoScroll) {
        if (autoScroll && lines.isNotEmpty()) {
            listState.animateScrollToItem(lines.lastIndex)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.surface)
                .padding(horizontal = CrucibleDimens.s3, vertical = CrucibleDimens.s2),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DnaTextButton("Voltar", onClick = onBack)
            Text(
                text = "Log · $title",
                style = CrucibleType.h3,
                color = c.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(horizontal = CrucibleDimens.s2),
            )
            Row {
                DnaTextButton(if (autoScroll) "Seguindo" else "Seguir", onClick = { autoScroll = !autoScroll })
                DnaTextButton("Recarregar", onClick = {
                    scope.launch { runCatching { repo.loadLog(runId, instId) } }
                })
            }
        }
        HorizontalDivider(color = c.border)

        if (loading && lines.isEmpty()) {
            Text("Carregando log…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
        } else if (lines.isEmpty()) {
            Text("Nenhuma linha de log ainda. Assim que o CLI produzir saída, ela aparecerá aqui em tempo real.", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(CrucibleDimens.s4),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1),
            ) {
                itemsIndexed(lines) { _, line ->
                    Text(text = line, style = CrucibleType.code, color = c.text)
                }
            }
        }
    }
}
