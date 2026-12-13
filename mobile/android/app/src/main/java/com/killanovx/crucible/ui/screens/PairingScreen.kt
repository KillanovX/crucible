package com.killanovx.crucible.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.ui.components.CrucibleBrandMark
import com.killanovx.crucible.ui.components.DnaPanel
import com.killanovx.crucible.ui.components.DnaSecondaryButton
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.components.DnaTextField
import com.killanovx.crucible.ui.components.MetallicPillButton
import com.killanovx.crucible.ui.qr.QrScannerScreen
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlinx.coroutines.launch

@Composable
fun PairingScreen(
    repo: CrucibleRepository,
    initialCode: String? = null,
    canCancel: Boolean = false,
    onPaired: () -> Unit,
    onCancel: () -> Unit = {},
) {
    val c = LocalCrucibleColors.current
    val scope = rememberCoroutineScope()

    var showScanner by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf(initialCode.orEmpty()) }
    var deviceName by remember { mutableStateOf("") }
    var pairing by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun submitCode(raw: String) {
        val clean = raw.trim()
        if (clean.isEmpty()) {
            errorMsg = "Cole o código de pareamento ou escaneie o QR code."
            return
        }
        pairing = true
        errorMsg = null
        scope.launch {
            runCatching { repo.pairWithCode(clean, deviceName.ifBlank { null }) }
                .onSuccess {
                    pairing = false
                    onPaired()
                }
                .onFailure { err ->
                    pairing = false
                    errorMsg = err.message ?: "Falha ao parear com o computador."
                }
        }
    }

    LaunchedEffect(initialCode) {
        if (!initialCode.isNullOrBlank()) {
            code = initialCode
            submitCode(initialCode)
        }
    }

    if (showScanner) {
        QrScannerScreen(
            onCodeScanned = { scanned ->
                showScanner = false
                code = scanned
                submitCode(scanned)
            },
            onClose = { showScanner = false },
        )
        return
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
            .verticalScroll(rememberScrollState())
            .padding(CrucibleDimens.s6),
        verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s5),
    ) {
        Spacer(Modifier.height(CrucibleDimens.s2))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .clip(RoundedCornerShape(CrucibleDimens.rPill))
                    .background(c.surface)
                    .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Box(modifier = Modifier.size(20.dp), contentAlignment = Alignment.Center) {
                    CrucibleBrandMark(size = 18.dp)
                }
                Spacer(Modifier.width(8.dp))
                Text("Crucible", style = CrucibleType.h2, color = c.text)
            }
            if (canCancel) {
                DnaTextButton("Cancelar", onClick = onCancel)
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s2)) {
            Text("Conectar ao seu PC", style = CrucibleType.h1, color = c.text)
            Text(
                "No Crucible do computador, abra Configurações > Acesso remoto e app mobile, ative o acesso remoto e toque em Parear celular.",
                style = CrucibleType.body,
                color = c.textSecondary,
            )
        }

        DnaPanel {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4)) {
                Text("Pareamento por QR code", style = CrucibleType.h2, color = c.text)
                Text(
                    "Funciona no Wi-Fi de casa com conexão direta e fora de casa no 5G pelo relay com criptografia ponta a ponta.",
                    style = CrucibleType.small,
                    color = c.textSecondary,
                )
                MetallicPillButton(
                    text = if (pairing) "Pareando…" else "Escanear QR code",
                    enabled = !pairing,
                    onClick = { showScanner = true },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        DnaPanel {
            Column(verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s4)) {
                Text("Ou cole o código de pareamento", style = CrucibleType.h2, color = c.text)
                DnaTextField(
                    value = code,
                    onValueChange = { code = it },
                    label = "Código do PC",
                    placeholder = "crucible://pair?d=...",
                    singleLine = false,
                    minLines = 3,
                    mono = true,
                )
                DnaTextField(
                    value = deviceName,
                    onValueChange = { deviceName = it },
                    label = "Nome deste celular (opcional)",
                    placeholder = "Ex.: Pixel do Flavio",
                    singleLine = true,
                )
                if (!errorMsg.isNullOrBlank()) {
                    Text(text = errorMsg!!, style = CrucibleType.small, color = c.danger)
                }
                DnaSecondaryButton(
                    text = if (pairing) "Conectando…" else "Parear com código",
                    enabled = !pairing && code.isNotBlank(),
                    onClick = { submitCode(code) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}
