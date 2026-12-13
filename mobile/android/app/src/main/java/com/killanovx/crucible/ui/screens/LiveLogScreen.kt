package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Icon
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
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
                .background(c.bg)
                .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f),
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
                Text(
                    text = "Log · $title",
                    style = CrucibleType.h2,
                    color = c.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                DnaTextButton(if (autoScroll) "Seguindo" else "Seguir", onClick = { autoScroll = !autoScroll })
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(RoundedCornerShape(CrucibleDimens.rPill))
                        .background(c.surface)
                        .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                        .clickable { scope.launch { runCatching { repo.loadLog(runId, instId) } } },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.Refresh, contentDescription = "Recarregar", tint = c.textSecondary, modifier = Modifier.size(18.dp))
                }
            }
        }

        if (loading && lines.isEmpty()) {
            Text("Carregando log…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
        } else if (lines.isEmpty()) {
            Text(
                "Nenhuma linha de log ainda. Assim que o CLI produzir saída, ela aparecerá aqui em tempo real.",
                style = CrucibleType.small,
                color = c.textMuted,
                modifier = Modifier.padding(CrucibleDimens.s4),
            )
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = CrucibleDimens.s3)
                    .padding(bottom = CrucibleDimens.s3)
                    .clip(RoundedCornerShape(CrucibleDimens.rLg))
                    .background(c.surface)
                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rLg)),
                contentPadding = PaddingValues(CrucibleDimens.s4),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1),
            ) {
                itemsIndexed(lines) { _, line ->
                    Text(text = line, style = CrucibleType.code, color = c.textSecondary)
                }
            }
        }
    }
}
