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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.killanovx.crucible.data.model.FileEntry
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch

@Composable
fun FilesScreen(
    repo: CrucibleRepository,
    runId: String,
    instId: String,
    title: String,
    onOpenPreview: (String) -> Unit,
    onBack: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    var files by remember { mutableStateOf<List<FileEntry>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var selectedPath by remember { mutableStateOf<String?>(null) }
    var fileContent by remember { mutableStateOf<String?>(null) }
    var loadingFile by remember { mutableStateOf(false) }

    LaunchedEffect(runId, instId) {
        loading = true
        runCatching { repo.loadFiles(runId, instId) }
            .onSuccess { files = it }
            .onFailure { error = it.message }
        loading = false
    }

    fun openFile(entry: FileEntry) {
        val ext = entry.path.substringAfterLast('.', "").lowercase()
        if (ext in setOf("html", "htm", "png", "jpg", "jpeg", "webp", "gif", "svg")) {
            onOpenPreview(entry.path)
            return
        }
        selectedPath = entry.path
        loadingFile = true
        fileContent = null
        scope.launch {
            runCatching { repo.fetchPreviewAsset(runId, instId, entry.path) }
                .onSuccess { resp ->
                    fileContent = if (resp.status in 200..299) {
                        resp.bodyUtf8().take(120_000)
                    } else "Erro HTTP ${resp.status}"
                }
                .onFailure { fileContent = it.message }
            loadingFile = false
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
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(CrucibleDimens.rPill))
                    .background(c.surface)
                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                    .clickable { if (selectedPath != null) selectedPath = null else onBack() },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Voltar", tint = c.text, modifier = Modifier.size(18.dp))
            }
            Text(
                text = selectedPath ?: "Arquivos · $title",
                style = CrucibleType.h2,
                color = c.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }

        if (selectedPath != null) {
            if (loadingFile) {
                Text("Carregando arquivo…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
            } else {
                DnaPanel(modifier = Modifier.padding(CrucibleDimens.s4).weight(1f)) {
                    Text(
                        text = fileContent.orEmpty(),
                        style = CrucibleType.code,
                        color = c.text,
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .horizontalScroll(rememberScrollState()),
                    )
                }
            }
            return
        }

        if (loading) {
            Text("Listando arquivos…", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }
        if (error != null) {
            Text(error!!, style = CrucibleType.small, color = c.danger, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }
        if (files.isEmpty()) {
            Text("Nenhum arquivo encontrado no workspace.", style = CrucibleType.small, color = c.textMuted, modifier = Modifier.padding(CrucibleDimens.s4))
            return
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(CrucibleDimens.s4),
            verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
        ) {
            items(files, key = { it.path }) { f ->
                DnaPanel(onClick = { openFile(f) }, padding = 16.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = f.path,
                            style = CrucibleType.code,
                            color = c.text,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s3),
                        )
                        Text(Formatters.fmtBytes(f.size), style = CrucibleType.numCaption, color = c.textMuted)
                    }
                }
            }
        }
    }
}
