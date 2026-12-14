package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.ConnectionMode
import com.killanovx.crucible.data.model.TransportPreference
import com.killanovx.crucible.ui.components.CrucibleBrandMark
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.components.ProviderIcon
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlinx.coroutines.launch

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ConnectionScreen(
    repo: CrucibleRepository,
    onPairAnother: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()

    val connState by repo.connectionState.collectAsState()
    val hosts by repo.hosts.collectAsState()
    val activeHost by repo.activeHost.collectAsState()
    val transportPref by repo.transportPref.collectAsState()
    val notifyFinish by repo.notifyOnFinish.collectAsState()
    val bgMonitor by repo.bgMonitor.collectAsState()
    val config by repo.config.collectAsState()

    var rechecking by remember { mutableStateOf(false) }
    var confirmRemoveId by remember { mutableStateOf<String?>(null) }

    val statusDotColor = when (connState.mode) {
        ConnectionMode.LAN, ConnectionMode.RELAY -> c.success
        ConnectionMode.CONNECTING -> c.text
        ConnectionMode.HOST_OFFLINE -> c.warning
        ConnectionMode.REVOKED, ConnectionMode.ERROR -> c.danger
        ConnectionMode.DISCONNECTED -> c.textMuted
    }
    val statusTextColor = when (connState.mode) {
        ConnectionMode.LAN, ConnectionMode.RELAY -> c.success
        ConnectionMode.CONNECTING -> c.text
        ConnectionMode.HOST_OFFLINE -> c.warning
        ConnectionMode.REVOKED, ConnectionMode.ERROR -> c.danger
        ConnectionMode.DISCONNECTED -> c.textMuted
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
        contentPadding = PaddingValues(CrucibleDimens.s4),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
    ) {
        // Cabeçalho
        item {
            Column(
                modifier = Modifier.padding(horizontal = 4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text("Conexão remota", style = CrucibleType.h1, color = c.text)
                Text(
                    text = "Gerencie o vínculo entre este celular e o Crucible no seu PC.",
                    style = CrucibleType.small,
                    color = c.textMuted,
                )
            }
        }

        // Card principal de status do PC conectado (movido do topo do app para cá!)
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(42.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(c.field)
                                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(14.dp)),
                                contentAlignment = Alignment.Center,
                            ) {
                                CrucibleBrandMark(size = 20.dp)
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = connState.hostName.ifBlank { activeHost?.hostName ?: "Nenhum PC ativo" },
                                    style = CrucibleType.h2,
                                    color = c.text,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(8.dp)
                                            .clip(CircleShape)
                                            .background(statusDotColor),
                                    )
                                    Text(
                                        text = connState.summaryText(),
                                        style = CrucibleType.caption.copy(fontWeight = FontWeight.Medium),
                                        color = statusTextColor,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }

                    activeHost?.let { host ->
                        HorizontalDivider(color = c.border)
                        if (connState.activeEndpoint.isNotBlank()) {
                            ConnInfoRow("Endpoint ativo", connState.activeEndpoint, mono = true)
                        }
                        if (host.lanUrls.isNotEmpty()) {
                            ConnInfoRow("Wi-Fi / LAN", host.lanUrls.joinToString("\n"), mono = true)
                        }
                        ConnInfoRow(
                            "Relay 5G",
                            host.relayUrl.ifBlank { "Não configurado no QR" },
                            mono = host.relayUrl.isNotBlank(),
                        )
                        ConnInfoRow("Criptografia", "AES-256-GCM ponta a ponta")
                        config?.buildInfo?.version?.let {
                            ConnInfoRow("Crucible Desktop", "v$it", mono = true)
                        }
                    }

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2),
                    ) {
                        DnaSecondaryButton("Reconectar", onClick = { repo.reconnectNow() })
                        DnaSecondaryButton(
                            text = if (rechecking) "Verificando CLIs…" else "Reverificar CLIs",
                            enabled = connState.isConnected && !rechecking,
                            onClick = {
                                rechecking = true
                                scope.launch {
                                    runCatching { repo.recheckProviders() }
                                    rechecking = false
                                }
                            },
                        )
                    }
                }
            }
        }

        // CLIs detectados no PC conectado
        val avail = config?.availability.orEmpty()
        val providers = config?.providers.orEmpty()
        if (providers.isNotEmpty()) {
            item {
                DnaPanel {
                    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                        Text("CLIs no computador", style = CrucibleType.h2, color = c.text)
                        val ordered = providers.entries
                            .filter { !it.value.experimental }
                            .sortedByDescending { avail[it.key] == true }
                        ordered.forEachIndexed { idx, (key, info) ->
                            if (idx > 0) HorizontalDivider(color = c.border)
                            val ok = avail[key] == true
                            val ver = config?.cliVersions?.get(key)?.installed
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    ProviderIcon(key, size = 16.dp)
                                    Column {
                                        Text(info.label.ifBlank { key }, style = CrucibleType.h3, color = c.text)
                                        if (!ver.isNullOrBlank()) {
                                            Text(ver, style = CrucibleType.numCaption, color = c.textMuted)
                                        }
                                    }
                                }
                                Text(
                                    text = if (ok) "Disponível" else "Não instalado",
                                    style = CrucibleType.caption,
                                    color = if (ok) c.success else c.textMuted,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Rota de rede (Wi-Fi <-> 5G)
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text("Rota de rede", style = CrucibleType.h2, color = c.text)
                    Text(
                        "No modo automático, o app usa Wi-Fi local em casa para menor latência e alterna sozinho para o Relay criptografado quando você sai para o 5G.",
                        style = CrucibleType.small,
                        color = c.textMuted,
                    )
                    DnaSegmentedControl(
                        options = listOf(
                            TransportPreference.AUTO.id to "Automático",
                            TransportPreference.LAN_ONLY.id to "Só LAN",
                            TransportPreference.RELAY_ONLY.id to "Só Relay",
                        ),
                        selectedKey = transportPref.id,
                        onSelect = { key ->
                            TransportPreference.entries.firstOrNull { it.id == key }?.let { repo.setTransportPref(it) }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        // Notificações e monitoramento em segundo plano
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text("Notificações e segundo plano", style = CrucibleType.h2, color = c.text)
                    DnaSwitchRow(
                        title = "Notificar ao concluir ou falhar",
                        subtitle = "Envia alerta no Android quando um benchmark ou suíte terminar no PC.",
                        checked = notifyFinish,
                        onCheckedChange = { repo.setNotifyOnFinish(it) },
                    )
                    DnaSwitchRow(
                        title = "Manter conexão em segundo plano",
                        subtitle = "Exibe notificação discreta enquanto houver execuções ativas no PC.",
                        checked = bgMonitor,
                        onCheckedChange = { repo.setBgMonitor(it) },
                    )
                }
            }
        }

        // Computadores pareados
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text("Computadores pareados", style = CrucibleType.h2, color = c.text)
                    hosts.forEachIndexed { idx, h ->
                        if (idx > 0) HorizontalDivider(color = c.border)
                        val isActive = h.hostId == activeHost?.hostId
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(h.hostName, style = CrucibleType.h3, color = c.text)
                                Text(
                                    if (isActive) "Ativo" else "Pareado",
                                    style = CrucibleType.caption,
                                    color = if (isActive) c.success else c.textMuted,
                                )
                            }
                            Row {
                                if (!isActive) {
                                    DnaTextButton("Usar", onClick = { repo.selectHost(h.hostId) })
                                }
                                DnaTextButton(
                                    text = if (confirmRemoveId == h.hostId) "Confirmar?" else "Remover",
                                    danger = true,
                                    onClick = {
                                        if (confirmRemoveId == h.hostId) {
                                            confirmRemoveId = null
                                            repo.removeHost(h.hostId)
                                        } else {
                                            confirmRemoveId = h.hostId
                                        }
                                    },
                                )
                            }
                        }
                    }
                    MetallicPillButton(
                        text = "Parear outro PC",
                        onClick = onPairAnother,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        item { Spacer(Modifier.height(CrucibleDimens.s4)) }
    }
}

@Composable
private fun ConnInfoRow(label: String, value: String, mono: Boolean = false) {
    val c = LocalCrucibleColors.current
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = CrucibleType.caption, color = c.textMuted)
        Text(value, style = if (mono) CrucibleType.numCaption else CrucibleType.small, color = c.text)
    }
}
