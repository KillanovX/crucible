package com.killanovx.crucible.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.BuildConfig
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.ThemePreference
import com.killanovx.crucible.data.updater.AndroidReleaseInfo
import com.killanovx.crucible.data.updater.AppUpdater
import com.killanovx.crucible.data.updater.InstallLaunchResult
import com.killanovx.crucible.data.updater.ReleaseNoteBlock
import com.killanovx.crucible.data.updater.UpdateState
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaProgressBar
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import com.killanovx.crucible.util.Formatters
import kotlinx.coroutines.launch

private enum class SettingsSection(
    val title: String,
    val defaultSubtitle: String,
) {
    Interface("Interface", "Tema, bolhas de cota e previews"),
    Benchmarks("Benchmarks", "Avaliação às cegas, CLIs e preços"),
    Connections("Conexões", "Links públicos na Cloudflare"),
    Data("Dados", "Armazenamento e banco SQLite do PC"),
    System("Sistema", "Atualizações e histórico de versões"),
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    repo: CrucibleRepository,
) {
    val c = LocalCrucibleColors.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    val connState by repo.connectionState.collectAsState()
    val themePref by repo.themePref.collectAsState()
    val autoCheckUpdates by repo.autoCheckUpdates.collectAsState()
    val uiPrefs by repo.uiPrefs.collectAsState()
    val config by repo.config.collectAsState()
    val storage by repo.storageStats.collectAsState()
    val cloud by repo.cloudStatus.collectAsState()
    val updateState by repo.updateState.collectAsState()
    val recentReleases by repo.recentAndroidReleases.collectAsState()

    var activeSection by rememberSaveable { mutableStateOf<SettingsSection?>(null) }
    var syncingPricing by remember { mutableStateOf(false) }
    var pricingMessage by remember { mutableStateOf<String?>(null) }
    var installNotice by remember { mutableStateOf<String?>(null) }
    var notesDialogRelease by remember { mutableStateOf<AndroidReleaseInfo?>(null) }
    var showReleaseHistoryDialog by remember { mutableStateOf(false) }

    BackHandler(enabled = activeSection != null) {
        activeSection = null
    }

    fun triggerInstall(apkPath: String, release: AndroidReleaseInfo? = null) {
        installNotice = null
        scope.launch {
            when (val res = repo.installAppUpdate(apkPath, release)) {
                is InstallLaunchResult.Launched -> {
                    // Estado UpdateState.Installing e UpdateInstallReceiver conduzem o feedback
                }
                is InstallLaunchResult.NeedsUnknownSourcesPermission -> {
                    installNotice = "Permita a instalação de apps desconhecidos para o Crucible e toque em Instalar atualização novamente."
                    runCatching { ctx.startActivity(res.settingsIntent) }
                }
                is InstallLaunchResult.Failed -> {
                    installNotice = res.message
                }
            }
        }
    }

    fun startDownloadAndInstall(release: AndroidReleaseInfo) {
        installNotice = null
        scope.launch {
            val result = repo.downloadAppUpdate(release)
            if (result is UpdateState.ReadyToInstall) {
                triggerInstall(result.apkPath, result.release)
            }
        }
    }

    LaunchedEffect(connState.isConnected) {
        if (connState.isConnected) repo.refreshSettingsData()
    }

    LaunchedEffect(Unit) {
        if (updateState is UpdateState.Idle) {
            repo.checkAppUpdates()
        }
    }

    val currentSection = activeSection
    if (currentSection == null) {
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
                    Text("Configurações", style = CrucibleType.h1, color = c.text)
                    Text(
                        text = "Crucible Mobile v${BuildConfig.VERSION_NAME}",
                        style = CrucibleType.small,
                        color = c.textMuted,
                    )
                }
            }

            item {
                val shape = RoundedCornerShape(CrucibleDimens.rLg)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(shape)
                        .background(c.surface)
                        .border(1.dp, c.surfaceBorder, shape),
                ) {
                    SettingsSection.entries.forEachIndexed { idx, section ->
                        if (idx > 0) {
                            HorizontalDivider(color = c.surfaceBorder)
                        }
                        val (subtitle, highlightSubtitle) = when (section) {
                            SettingsSection.System -> when (val st = updateState) {
                                is UpdateState.Available -> "Nova versão v${st.release.version} disponível" to true
                                is UpdateState.ReadyToInstall -> "Versão v${st.release.version} pronta para instalar" to true
                                is UpdateState.Downloading -> "Baixando atualização (${st.progressPercent}%)" to true
                                is UpdateState.Installing -> (
                                    if (st.awaitingUserConfirmation) "Aguardando confirmação para instalar v${st.release.version}"
                                    else "Instalando atualização v${st.release.version}…"
                                ) to true
                                else -> section.defaultSubtitle to false
                            }
                            else -> section.defaultSubtitle to false
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { activeSection = section }
                                .padding(horizontal = CrucibleDimens.s4, vertical = CrucibleDimens.s4),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
                        ) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(section.title, style = CrucibleType.h3, color = c.text)
                                Text(
                                    text = subtitle,
                                    style = if (highlightSubtitle) {
                                        CrucibleType.small.copy(fontWeight = FontWeight.Medium)
                                    } else {
                                        CrucibleType.small
                                    },
                                    color = if (highlightSubtitle) c.text else c.textMuted,
                                )
                            }
                            Icon(
                                imageVector = Icons.Outlined.ChevronRight,
                                contentDescription = null,
                                tint = c.textMuted,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }
            }

            item { Spacer(Modifier.height(CrucibleDimens.s4)) }
        }
    } else {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(c.bg),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(c.bg)
                    .padding(horizontal = CrucibleDimens.s4, vertical = CrucibleDimens.s3),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s3),
            ) {
                val backShape = RoundedCornerShape(CrucibleDimens.rMd)
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(backShape)
                        .background(c.field)
                        .clickable { activeSection = null },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                        contentDescription = "Voltar",
                        tint = c.text,
                        modifier = Modifier.size(16.dp),
                    )
                }
                Text(currentSection.title, style = CrucibleType.h1, color = c.text)
            }

            LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentPadding = PaddingValues(
                    start = CrucibleDimens.s4,
                    end = CrucibleDimens.s4,
                    top = CrucibleDimens.s1,
                    bottom = CrucibleDimens.s6,
                ),
                verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
            ) {
                when (currentSection) {
                    SettingsSection.Interface -> {
                        // APARÊNCIA
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Aparência", style = CrucibleType.h2, color = c.text)
                                    Text(
                                        "Escolha o tema da interface ou acompanhe a preferência do sistema.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                    DnaSegmentedControl(
                                        options = ThemePreference.entries.map { it.id to it.label },
                                        selectedKey = themePref.id,
                                        onSelect = { key ->
                                            ThemePreference.entries.firstOrNull { it.id == key }?.let { repo.setThemePref(it) }
                                        },
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text("Exibição nas bolhas de cota", style = CrucibleType.h3, color = c.text)
                                    DnaSegmentedControl(
                                        options = listOf("free" to "% livre", "used" to "% usada"),
                                        selectedKey = if (uiPrefs.quotaDisplayMode == "used") "used" else "free",
                                        onSelect = { key ->
                                            repo.updateUiPrefs { it.copy(quotaDisplayMode = if (key == "used") "used" else "free") }
                                        },
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                    Text(
                                        "Alterna entre quanto resta ou quanto já foi consumido nos anéis e detalhes de cota.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }

                        // DESEMPENHO E PREVIEWS
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Desempenho e previews", style = CrucibleType.h2, color = c.text)
                                    Text(
                                        "Miniaturas em tempo real carregam páginas dentro dos cards. Em aparelhos mais simples ou em 5G, limitar esse carregamento economiza dados, memória e bateria.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                    DnaSwitchRow(
                                        title = "Preview em tempo real nos cards",
                                        subtitle = "Exibe as páginas geradas diretamente nas miniaturas 16:10 da tela do benchmark.",
                                        checked = uiPrefs.previewRealtime,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(previewRealtime = v) } },
                                    )
                                    DnaSwitchRow(
                                        title = "Carregar preview apenas ao tocar na miniatura",
                                        subtitle = "Mantém o card leve até você tocar para carregar a prévia embutida.",
                                        checked = uiPrefs.previewHover,
                                        enabled = uiPrefs.previewRealtime,
                                        indented = true,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(previewHover = v) } },
                                    )
                                    DnaSwitchRow(
                                        title = "Animação de glifos nos cards em execução",
                                        subtitle = "Exibe a matriz animada na área de preview enquanto a instância está rodando.",
                                        checked = uiPrefs.runningGlyphAnim,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(runningGlyphAnim = v) } },
                                    )
                                }
                            }
                        }
                    }

                    SettingsSection.Benchmarks -> {
                        // AVALIAÇÃO ÀS CEGAS
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Avaliação às cegas", style = CrucibleType.h2, color = c.text)
                                    Text(
                                        "No modo às cegas, nomes, harnesses, custo, cota e cache já ficam ocultos por padrão. Ative as opções abaixo para ocultar pistas extras do modelo.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                    DnaSwitchRow(
                                        title = "Ocultar tempo de execução",
                                        subtitle = "Esconde a duração nos cards e na tabela comparativa.",
                                        checked = uiPrefs.blindHideTime,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(blindHideTime = v) } },
                                    )
                                    DnaSwitchRow(
                                        title = "Ocultar tokens de entrada e saída",
                                        subtitle = "Esconde a contagem de tokens nos cards e na tabela.",
                                        checked = uiPrefs.blindHideTokens,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(blindHideTokens = v) } },
                                    )
                                    DnaSwitchRow(
                                        title = "Ocultar turnos, ferramentas e arquivos",
                                        subtitle = "Esconde turnos, chamadas de ferramentas e arquivos alterados nos cards.",
                                        checked = uiPrefs.blindHideActivity,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(blindHideActivity = v) } },
                                    )
                                    DnaSwitchRow(
                                        title = "Ocultar log, linha do tempo e arquivos",
                                        subtitle = "Esconde os botões Ver log, Linha do tempo e Ver arquivos e evita trechos do log na miniatura.",
                                        checked = uiPrefs.blindHideInspect,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(blindHideInspect = v) } },
                                    )
                                }
                            }
                        }

                        // EXECUÇÃO E MODELOS
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Execução e modelos", style = CrucibleType.h2, color = c.text)
                                    DnaSwitchRow(
                                        title = "Mostrar CLIs experimentais",
                                        subtitle = "Cursor e Aider aparecem na escolha de instâncias ao criar novos benchmarks.",
                                        checked = uiPrefs.showExperimental,
                                        onCheckedChange = { v -> repo.updateUiPrefs { it.copy(showExperimental = v) } },
                                    )
                                }
                            }
                        }

                        // PREÇOS DE MODELOS
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Preços de modelos", style = CrucibleType.h2, color = c.text)
                                    Text(
                                        "O arquivo local pricing.json do PC tem prioridade. Modelos novos são preenchidos automaticamente pelo catálogo público.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                    val sync = config?.pricing?.sync
                                    val syncLabel = if (sync?.syncedAt != null) {
                                        "Última sincronização: ${Formatters.fmtDateTime(sync.syncedAt)} · ${sync.count} entradas em cache."
                                    } else if (!connState.isConnected) {
                                        "Conecte-se ao PC para ver o estado da tabela de preços."
                                    } else {
                                        "Nenhuma sincronização realizada ainda."
                                    }
                                    Text(syncLabel, style = CrucibleType.small, color = c.textSecondary)
                                    if (!pricingMessage.isNullOrBlank()) {
                                        Text(pricingMessage!!, style = CrucibleType.small, color = c.text)
                                    }
                                    DnaSecondaryButton(
                                        text = if (syncingPricing) "Atualizando…" else "Atualizar preços agora",
                                        enabled = connState.isConnected && !syncingPricing,
                                        onClick = {
                                            syncingPricing = true
                                            pricingMessage = null
                                            scope.launch {
                                                runCatching { repo.syncPricing() }
                                                    .onSuccess { res ->
                                                        pricingMessage = "Preços atualizados (${res.synced?.count ?: 0} entradas)."
                                                    }
                                                    .onFailure { err ->
                                                        pricingMessage = err.message ?: "Não foi possível atualizar preços."
                                                    }
                                                syncingPricing = false
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }

                    SettingsSection.Connections -> {
                        // LINKS PÚBLICOS NA CLOUDFLARE
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Links públicos na Cloudflare", style = CrucibleType.h2, color = c.text)
                                    Text(
                                        "O botão Compartilhar pode publicar benchmarks como link com validade e votação usando a conta Cloudflare configurada no seu PC.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                    val cf = cloud
                                    if (cf != null && cf.configured) {
                                        ConfigKeyValue("Endereço", cf.baseUrl ?: "${cf.projectName}.pages.dev", mono = true)
                                        cf.accountName?.let { ConfigKeyValue("Conta", it) }
                                        ConfigKeyValue("Projeto Pages", cf.projectName, mono = true)
                                    } else {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(CrucibleDimens.rMd))
                                                .background(c.field)
                                                .padding(14.dp),
                                        ) {
                                            Text(
                                                text = if (!connState.isConnected) {
                                                    "Conecte-se ao PC para ver o status dos links públicos."
                                                } else {
                                                    "Não configurado ainda. Por segurança, o token da Cloudflare fica somente no PC: configure em Configurações > Conexões no Crucible Desktop."
                                                },
                                                style = CrucibleType.small,
                                                color = c.textSecondary,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SettingsSection.Data -> {
                        // ARMAZENAMENTO E DADOS DO PC
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Text("Armazenamento e dados do PC", style = CrucibleType.h2, color = c.text)
                                    Text(
                                        "Benchmarks, notas, custos, histórico e preferências ficam no banco SQLite do seu computador.",
                                        style = CrucibleType.small,
                                        color = c.textMuted,
                                    )
                                    val st = storage
                                    if (st != null) {
                                        ConfigKeyValue("Pasta ativa", st.dataDir, mono = true)
                                        ConfigKeyValue(
                                            "Banco SQLite",
                                            "${Formatters.fmtBytes(st.sizes.db)} · ${st.counts.runs} benchmarks (${st.counts.purgedRuns} com arquivos limpos)",
                                            mono = true,
                                        )
                                        ConfigKeyValue(
                                            "Workspaces e logs",
                                            Formatters.fmtBytes(st.sizes.workspaces + st.sizes.logs),
                                            mono = true,
                                        )
                                        ConfigKeyValue(
                                            "Shares, verify e backups",
                                            Formatters.fmtBytes(st.sizes.shares + st.sizes.verify + st.sizes.backups),
                                            mono = true,
                                        )
                                        ConfigKeyValue(
                                            "Total em disco",
                                            Formatters.fmtBytes(st.sizes.total),
                                            mono = true,
                                            emphasize = true,
                                        )
                                    } else {
                                        Text(
                                            if (connState.isConnected) "Carregando uso de disco do PC…" else "Conecte-se ao PC para ver o uso de armazenamento.",
                                            style = CrucibleType.small,
                                            color = c.textMuted,
                                        )
                                    }
                                }
                            }
                        }
                    }

                    SettingsSection.System -> {
                        // ATUALIZAÇÕES
                        item {
                            DnaPanel {
                                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text("Atualizações", style = CrucibleType.h2, color = c.text)
                                        Text(
                                            text = "v${BuildConfig.VERSION_NAME}",
                                            style = CrucibleType.numCaption,
                                            color = c.textMuted,
                                        )
                                    }

                                    DnaSwitchRow(
                                        title = "Verificar atualizações automaticamente",
                                        subtitle = "Busca novas releases Android no GitHub ao abrir o aplicativo.",
                                        checked = autoCheckUpdates,
                                        onCheckedChange = { repo.setAutoCheckUpdates(it) },
                                    )

                                    val statusLine = when (val st = updateState) {
                                        is UpdateState.Idle -> "Versão instalada: v${BuildConfig.VERSION_NAME}. Toque em Verificar agora para consultar as releases."
                                        is UpdateState.Checking -> "Verificando releases no GitHub…"
                                        is UpdateState.UpToDate -> "Você já está na versão mais recente (v${BuildConfig.VERSION_NAME})."
                                        is UpdateState.Available -> "Nova versão v${st.release.version} disponível (${Formatters.fmtBytes(st.release.apkSizeBytes)})."
                                        is UpdateState.Downloading -> {
                                            val progressTxt = if (st.totalBytes > 0L) {
                                                "${st.progressPercent}% · ${Formatters.fmtBytes(st.bytesRead)} / ${Formatters.fmtBytes(st.totalBytes)}"
                                            } else {
                                                Formatters.fmtBytes(st.bytesRead)
                                            }
                                            "Baixando Crucible Mobile v${st.release.version} ($progressTxt)…"
                                        }
                                        is UpdateState.ReadyToInstall -> "Atualização v${st.release.version} baixada e pronta para instalar."
                                        is UpdateState.Installing -> if (st.awaitingUserConfirmation) {
                                            "Aguardando confirmação do sistema para instalar v${st.release.version}…"
                                        } else {
                                            "Preparando instalação da v${st.release.version}…"
                                        }
                                        is UpdateState.Error -> st.message
                                    }
                                    val statusColor = when (updateState) {
                                        is UpdateState.Error -> c.danger
                                        is UpdateState.Available, is UpdateState.ReadyToInstall, is UpdateState.Installing -> c.text
                                        else -> c.textSecondary
                                    }
                                    Text(statusLine, style = CrucibleType.small, color = statusColor)

                                    if (updateState is UpdateState.Downloading) {
                                        val dl = updateState as UpdateState.Downloading
                                        DnaProgressBar(fraction = dl.progressPercent / 100f, dangerThreshold = 2f)
                                    }

                                    val relNotes = when (val st = updateState) {
                                        is UpdateState.Available -> st.release
                                        is UpdateState.Downloading -> st.release
                                        is UpdateState.ReadyToInstall -> st.release
                                        is UpdateState.Installing -> st.release
                                        is UpdateState.UpToDate -> st.currentRelease
                                        else -> null
                                    }
                                    if (relNotes != null && relNotes.notes.isNotBlank()) {
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(CrucibleDimens.rMd))
                                                .background(c.elevated)
                                                .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd))
                                                .padding(12.dp),
                                            verticalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically,
                                            ) {
                                                Text(
                                                    text = relNotes.title,
                                                    style = CrucibleType.caption.copy(fontWeight = FontWeight.SemiBold),
                                                    color = c.text,
                                                    modifier = Modifier.weight(1f),
                                                )
                                                DnaTextButton("Ver notas completas", onClick = {
                                                    notesDialogRelease = relNotes
                                                })
                                            }
                                            ReleaseNotesBlocks(
                                                notes = relNotes.notes,
                                                maxBullets = 8,
                                            )
                                        }
                                    }

                                    val effectiveNotice = installNotice ?: (updateState as? UpdateState.ReadyToInstall)?.notice
                                    if (!effectiveNotice.isNullOrBlank()) {
                                        Text(effectiveNotice, style = CrucibleType.small, color = c.warning)
                                    }

                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                                        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                                    ) {
                                        val busy = updateState is UpdateState.Checking ||
                                            updateState is UpdateState.Downloading ||
                                            updateState is UpdateState.Installing
                                        DnaSecondaryButton(
                                            text = if (updateState is UpdateState.Checking) "Verificando…" else "Verificar agora",
                                            enabled = !busy,
                                            onClick = {
                                                installNotice = null
                                                scope.launch { repo.checkAppUpdates() }
                                            },
                                        )

                                        when (val st = updateState) {
                                            is UpdateState.Available -> {
                                                MetallicPillButton(
                                                    text = "Baixar e instalar v${st.release.version}",
                                                    onClick = { startDownloadAndInstall(st.release) },
                                                )
                                            }
                                            is UpdateState.ReadyToInstall -> {
                                                MetallicPillButton(
                                                    text = "Instalar atualização",
                                                    onClick = { triggerInstall(st.apkPath, st.release) },
                                                )
                                            }
                                            is UpdateState.Installing -> {
                                                DnaSecondaryButton(
                                                    text = if (st.awaitingUserConfirmation) "Aguardando confirmação…" else "Preparando instalação…",
                                                    enabled = false,
                                                    onClick = {},
                                                )
                                            }
                                            else -> Unit
                                        }

                                        if (relNotes != null && relNotes.htmlUrl.isNotBlank()) {
                                            DnaTextButton("Ver no GitHub", onClick = {
                                                runCatching {
                                                    ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(relNotes.htmlUrl)))
                                                }
                                            })
                                        }
                                        if (recentReleases.isNotEmpty()) {
                                            DnaTextButton("Histórico de versões", onClick = {
                                                showReleaseHistoryDialog = true
                                            })
                                        }
                                    }

                                    Text(
                                        text = "Fonte: github.com/KillanovX/crucible (releases android-v*).",
                                        style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                        color = c.textMuted,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    notesDialogRelease?.let { rel ->
        AlertDialog(
            onDismissRequest = { notesDialogRelease = null },
            containerColor = c.surface,
            titleContentColor = c.text,
            textContentColor = c.textSecondary,
            title = {
                Text(rel.title, style = CrucibleType.h2, color = c.text)
            },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 440.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    ReleaseNotesBlocks(notes = rel.notes)
                }
            },
            dismissButton = {
                if (rel.htmlUrl.isNotBlank()) {
                    DnaTextButton("Ver no GitHub", onClick = {
                        runCatching {
                            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(rel.htmlUrl)))
                        }
                    })
                }
            },
            confirmButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val isNewer = AppUpdater.compareSemver(rel.version, BuildConfig.VERSION_NAME) > 0
                    if (isNewer && rel.apkUrl.isNotBlank()) {
                        DnaPrimaryButton("Instalar v${rel.version}", onClick = {
                            notesDialogRelease = null
                            val cur = updateState
                            if (cur is UpdateState.ReadyToInstall && cur.release.tagName == rel.tagName) {
                                triggerInstall(cur.apkPath, cur.release)
                            } else {
                                startDownloadAndInstall(rel)
                            }
                        })
                    }
                    DnaTextButton("Fechar", onClick = { notesDialogRelease = null })
                }
            },
        )
    }

    if (showReleaseHistoryDialog) {
        AlertDialog(
            onDismissRequest = { showReleaseHistoryDialog = false },
            containerColor = c.surface,
            titleContentColor = c.text,
            textContentColor = c.textSecondary,
            title = {
                Text("Histórico de versões", style = CrucibleType.h2, color = c.text)
            },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 460.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (recentReleases.isEmpty()) {
                        Text(
                            text = "Nenhuma versão publicada encontrada ainda.",
                            style = CrucibleType.small,
                            color = c.textMuted,
                        )
                    } else {
                        recentReleases.forEachIndexed { idx, rel ->
                            if (idx > 0) {
                                HorizontalDivider(color = c.surfaceBorder)
                            }
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                androidx.compose.foundation.layout.Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = rel.title,
                                        style = CrucibleType.caption.copy(fontWeight = FontWeight.SemiBold),
                                        color = c.text,
                                        modifier = Modifier.weight(1f),
                                    )
                                    val isNewer = AppUpdater.compareSemver(rel.version, BuildConfig.VERSION_NAME) > 0
                                    if (isNewer && rel.apkUrl.isNotBlank()) {
                                        DnaTextButton("Instalar", onClick = {
                                            showReleaseHistoryDialog = false
                                            startDownloadAndInstall(rel)
                                        })
                                    }
                                    if (rel.htmlUrl.isNotBlank()) {
                                        DnaTextButton("GitHub", onClick = {
                                            runCatching {
                                                ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(rel.htmlUrl)))
                                            }
                                        })
                                    }
                                }
                                ReleaseNotesBlocks(notes = rel.notes)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                DnaTextButton("Fechar", onClick = { showReleaseHistoryDialog = false })
            },
        )
    }
}

@Composable
private fun ReleaseNotesBlocks(
    notes: String,
    maxBullets: Int = Int.MAX_VALUE,
) {
    val c = LocalCrucibleColors.current
    val blocks = remember(notes) { AppUpdater.parseReleaseNotes(notes) }
    if (blocks.isEmpty()) {
        Text(
            text = "Sem descrição detalhada publicada para esta versão.",
            style = CrucibleType.small,
            color = c.textMuted,
        )
        return
    }
    var bulletCount = 0
    var truncated = false
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (block in blocks) {
            when (block) {
                is ReleaseNoteBlock.Heading -> {
                    if (bulletCount >= maxBullets) {
                        truncated = true
                        break
                    }
                    Text(
                        text = block.text,
                        style = CrucibleType.caption.copy(fontWeight = FontWeight.SemiBold),
                        color = c.text,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
                is ReleaseNoteBlock.Bullet -> {
                    if (bulletCount >= maxBullets) {
                        truncated = true
                        break
                    }
                    bulletCount++
                    androidx.compose.foundation.layout.Row(
                        modifier = Modifier.padding(start = if (block.nested) 12.dp else 0.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = if (block.nested) "-" else "•",
                            style = CrucibleType.small,
                            color = c.textMuted,
                        )
                        Text(
                            text = block.text,
                            style = CrucibleType.small,
                            color = c.textSecondary,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                is ReleaseNoteBlock.Paragraph -> {
                    if (bulletCount >= maxBullets) {
                        truncated = true
                        break
                    }
                    bulletCount++
                    Text(
                        text = block.text,
                        style = CrucibleType.small,
                        color = c.textSecondary,
                    )
                }
            }
        }
        if (truncated) {
            Text(
                text = "Mais alterações em \"Ver notas completas\".",
                style = CrucibleType.caption,
                color = c.textMuted,
            )
        }
    }
}

@Composable
private fun ConfigKeyValue(
    label: String,
    value: String,
    mono: Boolean = false,
    emphasize: Boolean = false,
) {
    val c = LocalCrucibleColors.current
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = CrucibleType.caption, color = c.textMuted)
        Text(
            text = value,
            style = (if (mono) CrucibleType.numCaption else CrucibleType.small).copy(
                fontWeight = if (emphasize) FontWeight.SemiBold else FontWeight.Normal,
            ),
            color = c.text,
        )
    }
}
