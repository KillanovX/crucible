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
import androidx.compose.foundation.lazy.LazyColumn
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
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.ThemePreference
import com.killanovx.crucible.data.model.TransportPreference
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaSegmentedControl
import com.killanovx.crucible.ui.components.DnaSwitchRow
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    repo: CrucibleRepository,
    onPairAnother: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()
    val connState by repo.connectionState.collectAsState()
    val hosts by repo.hosts.collectAsState()
    val activeHost by repo.activeHost.collectAsState()
    val transportPref by repo.transportPref.collectAsState()
    val themePref by repo.themePref.collectAsState()
    val notifyFinish by repo.notifyOnFinish.collectAsState()
    val bgMonitor by repo.bgMonitor.collectAsState()
    val config by repo.config.collectAsState()

    var rechecking by remember { mutableStateOf(false) }
    var confirmRemoveId by remember { mutableStateOf<String?>(null) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg),
        contentPadding = PaddingValues(CrucibleDimens.s4),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
                Text("Conexão e ajustes", style = CrucibleType.h1, color = c.text)
                Text(connState.summaryText(), style = CrucibleType.small, color = c.textMuted)
            }
        }

        // STATUS DA CONEXÃO ATUAL
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text("Computador conectado", style = CrucibleType.h2, color = c.text)
                    activeHost?.let { host ->
                        InfoRow("Computador", host.hostName)
                        InfoRow("Estado", connState.summaryText())
                        if (host.lanUrls.isNotEmpty()) {
                            InfoRow("Wi-Fi / LAN", host.lanUrls.joinToString("\n"), mono = true)
                        }
                        InfoRow("Relay 5G", host.relayUrl.ifBlank { "Não configurado no QR" }, mono = host.relayUrl.isNotBlank())
                        InfoRow("Criptografia", "AES-256-GCM ponta a ponta")
                        config?.buildInfo?.version?.let { InfoRow("Crucible PC", "v$it", mono = true) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
                        DnaSecondaryButton("Reconectar", onClick = { repo.reconnectNow() })
                        DnaTextButton(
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

        // MODO DE TRANSPORTE (WI-FI <-> 5G)
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text("Rota de rede", style = CrucibleType.h2, color = c.text)
                    Text(
                        "No modo automático, o app usa Wi-Fi local em casa para velocidade máxima e troca sozinho para o Relay quando você sai para o 5G.",
                        style = CrucibleType.small,
                        color = c.textSecondary,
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

        // HOSTS PAREADOS
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Computadores pareados", style = CrucibleType.h2, color = c.text)
                        DnaTextButton("Parear outro PC", onClick = onPairAnother)
                    }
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
                                    color = if (isActive) c.text else c.textMuted,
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
                }
            }
        }

        // APARÊNCIA E NOTIFICAÇÕES
        item {
            DnaPanel {
                Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s3)) {
                    Text("Aparência e notificações", style = CrucibleType.h2, color = c.text)
                    DnaSegmentedControl(
                        options = ThemePreference.entries.map { it.id to it.label },
                        selectedKey = themePref.id,
                        onSelect = { key ->
                            ThemePreference.entries.firstOrNull { it.id == key }?.let { repo.setThemePref(it) }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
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

        item { Spacer(Modifier.height(CrucibleDimens.s8)) }
    }
}

@Composable
private fun InfoRow(label: String, value: String, mono: Boolean = false) {
    val c = LocalCrucibleColors.current
    Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
        Text(label, style = CrucibleType.caption, color = c.textMuted)
        Text(value, style = if (mono) CrucibleType.numCaption else CrucibleType.small, color = c.text)
    }
}
