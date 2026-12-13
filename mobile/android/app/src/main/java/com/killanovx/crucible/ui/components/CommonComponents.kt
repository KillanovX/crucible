package com.killanovx.crucible.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.data.model.ConnectionMode
import com.killanovx.crucible.data.model.ConnectionState
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors

/**
 * Símbolo "Par" do Crucible (duas lâminas inclinadas, public/logo.svg).
 */
@Composable
fun CrucibleBrandMark(modifier: Modifier = Modifier, size: Dp = 20.dp) {
    val color = LocalCrucibleColors.current.text
    Canvas(modifier = modifier.size(size)) {
        val sx = this.size.width / 29f
        val sy = this.size.height / 24f
        val p1 = Path().apply {
            moveTo((8.5f - 2f) * sx, (4f - 4f) * sy)
            lineTo((19f - 2f) * sx, (4f - 4f) * sy)
            lineTo((12.5f - 2f) * sx, (28f - 4f) * sy)
            lineTo((2f - 2f) * sx, (28f - 4f) * sy)
            close()
        }
        val p2 = Path().apply {
            moveTo((21f - 2f) * sx, (12f - 4f) * sy)
            lineTo((31f - 2f) * sx, (12f - 4f) * sy)
            lineTo((26.7f - 2f) * sx, (28f - 4f) * sy)
            lineTo((16.7f - 2f) * sx, (28f - 4f) * sy)
            close()
        }
        drawPath(p1, color = color)
        drawPath(p2, color = color)
    }
}

/**
 * Barra superior discreta de conexão (DNA 1.5: status é só texto, sem bolinha/pílula).
 */
@Composable
fun ConnectionBanner(
    state: ConnectionState,
    onReconnect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    val statusColor = when (state.mode) {
        ConnectionMode.LAN, ConnectionMode.RELAY -> c.textSecondary
        ConnectionMode.CONNECTING -> c.text
        ConnectionMode.HOST_OFFLINE -> c.warning
        ConnectionMode.REVOKED, ConnectionMode.ERROR -> c.danger
        ConnectionMode.DISCONNECTED -> c.textMuted
    }
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(c.surface)
            .padding(horizontal = CrucibleDimens.s4, vertical = CrucibleDimens.s3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
            CrucibleBrandMark(size = 18.dp)
            Spacer(Modifier.width(CrucibleDimens.s2))
            Column {
                Text(
                    text = state.hostName.ifBlank { "Crucible" },
                    style = CrucibleType.h3,
                    color = c.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = state.summaryText(),
                    style = CrucibleType.caption,
                    color = statusColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (!state.isConnected && state.mode != ConnectionMode.CONNECTING) {
            DnaTextButton(text = "Reconectar", onClick = onReconnect)
        }
    }
}

/**
 * Painel padrão com borda 1dp (DNA 1.2/1.6: nunca aninhar painel com borda dentro de outro painel com borda).
 */
@Composable
fun DnaPanel(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val shape = RoundedCornerShape(CrucibleDimens.rMd)
    val baseMod = modifier
        .fillMaxWidth()
        .clip(shape)
        .background(c.surface)
        .border(1.dp, c.border, shape)
        .let { if (onClick != null) it.clickable(onClick = onClick) else it }
        .padding(CrucibleDimens.s4)
    Box(modifier = baseMod) { content() }
}

/**
 * Métrica sem caixa (DNA 1.2): rótulo (caption) / valor (h1 em mono) / 1 linha de contexto (small).
 */
@Composable
fun DnaMetric(
    label: String,
    value: String,
    context: String? = null,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(text = label, style = CrucibleType.caption, color = c.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(text = value, style = CrucibleType.metricValue, color = c.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (!context.isNullOrBlank()) {
            Text(text = context, style = CrucibleType.caption, color = c.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * Barra de progresso 4dp conforme DNA 1.5 (trilho --border, preenchimento --text ou --danger acima de 90%).
 */
@Composable
fun DnaProgressBar(
    fraction: Float,
    modifier: Modifier = Modifier,
    dangerThreshold: Float = 0.9f,
) {
    val c = LocalCrucibleColors.current
    val clamped = fraction.coerceIn(0f, 1f)
    val fill = if (clamped >= dangerThreshold) c.danger else c.text
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(4.dp)
            .clip(RoundedCornerShape(2.dp))
            .background(c.border)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(clamped)
                .height(4.dp)
                .background(fill)
        )
    }
}

/**
 * Status somente em texto conforme DNA 1.5 (sem bolinha, pílula, badge ou ícone).
 */
@Composable
fun DnaStatusText(
    status: String,
    label: String,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    val (color, weight) = when (status) {
        "running" -> c.text to FontWeight.Medium
        "queued" -> c.textSecondary to FontWeight.Normal
        "error", "timeout" -> c.danger to FontWeight.Medium
        "interrupted" -> c.warning to FontWeight.Medium
        else -> c.textSecondary to FontWeight.Normal
    }
    Text(
        text = label,
        style = CrucibleType.caption.copy(fontWeight = weight),
        color = color,
        modifier = modifier,
    )
}

@Composable
fun DnaPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val c = LocalCrucibleColors.current
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(CrucibleDimens.controlH),
        shape = RoundedCornerShape(CrucibleDimens.rSm),
        colors = ButtonDefaults.buttonColors(
            containerColor = c.primary,
            contentColor = c.onPrimary,
            disabledContainerColor = c.elevated,
            disabledContentColor = c.textMuted,
        ),
        contentPadding = PaddingValues(horizontal = CrucibleDimens.s4),
        elevation = ButtonDefaults.buttonElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
    ) {
        Text(text = text, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), maxLines = 1)
    }
}

@Composable
fun DnaSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val c = LocalCrucibleColors.current
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(CrucibleDimens.controlH),
        shape = RoundedCornerShape(CrucibleDimens.rSm),
        colors = ButtonDefaults.buttonColors(
            containerColor = c.field,
            contentColor = c.text,
            disabledContainerColor = c.elevated,
            disabledContentColor = c.textMuted,
        ),
        contentPadding = PaddingValues(horizontal = CrucibleDimens.s4),
        elevation = ButtonDefaults.buttonElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
    ) {
        Text(text = text, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), maxLines = 1)
    }
}

@Composable
fun DnaTextButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    danger: Boolean = false,
    enabled: Boolean = true,
) {
    val c = LocalCrucibleColors.current
    val fg = when {
        !enabled -> c.textMuted
        danger -> c.danger
        else -> c.textSecondary
    }
    Box(
        modifier = modifier
            .defaultMinSize(minHeight = 36.dp)
            .clip(RoundedCornerShape(CrucibleDimens.rSm))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = CrucibleDimens.s2, vertical = CrucibleDimens.s2),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, style = CrucibleType.small.copy(fontWeight = FontWeight.Medium), color = fg, maxLines = 1)
    }
}

@Composable
fun DnaSegmentedControl(
    options: List<Pair<String, String>>,
    selectedKey: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(CrucibleDimens.rSm))
            .background(c.field)
            .padding(2.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        for ((key, label) in options) {
            val active = key == selectedKey
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(34.dp)
                    .clip(RoundedCornerShape(CrucibleDimens.rSm))
                    .background(if (active) c.surface else Color.Transparent)
                    .clickable { onSelect(key) }
                    .padding(horizontal = CrucibleDimens.s2),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = label,
                    style = CrucibleType.caption.copy(fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium),
                    color = if (active) c.text else c.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * Campo preenchido sem borda em repouso, com borda 1dp --text-muted ao focar (DNA 1.6/1.8).
 */
@Composable
fun DnaTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = "",
    hint: String? = null,
    singleLine: Boolean = true,
    minLines: Int = 1,
    mono: Boolean = false,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
) {
    val c = LocalCrucibleColors.current
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(CrucibleDimens.rSm)

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
        if (!label.isNullOrBlank()) {
            Text(text = label, style = CrucibleType.caption, color = c.textSecondary)
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = if (singleLine) CrucibleDimens.controlH else 96.dp)
                .clip(shape)
                .background(c.field)
                .border(
                    BorderStroke(1.dp, if (focused) c.textMuted else Color.Transparent),
                    shape
                )
                .padding(horizontal = CrucibleDimens.s3, vertical = CrucibleDimens.s2),
            contentAlignment = if (singleLine) Alignment.CenterStart else Alignment.TopStart,
        ) {
            if (value.isEmpty() && placeholder.isNotEmpty()) {
                Text(
                    text = placeholder,
                    style = if (mono) CrucibleType.code else CrucibleType.body,
                    color = c.textMuted,
                    maxLines = if (singleLine) 1 else 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = singleLine,
                minLines = minLines,
                keyboardOptions = keyboardOptions,
                textStyle = (if (mono) CrucibleType.code else CrucibleType.body).copy(color = c.text),
                cursorBrush = SolidColor(c.text),
                modifier = Modifier
                    .fillMaxWidth()
                    .onFocusChanged { focused = it.isFocused },
            )
        }
        if (!hint.isNullOrBlank()) {
            Text(text = hint, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
        }
    }
}

@Composable
fun <T> DnaDropdown(
    label: String?,
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    var expanded by remember { mutableStateOf(false) }
    val selectedLabel = options.firstOrNull { it.first == selected }?.second ?: ""
    val shape = RoundedCornerShape(CrucibleDimens.rSm)

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(CrucibleDimens.s1)) {
        if (!label.isNullOrBlank()) {
            Text(text = label, style = CrucibleType.caption, color = c.textSecondary)
        }
        Box(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(CrucibleDimens.controlH)
                    .clip(shape)
                    .background(c.field)
                    .border(1.dp, if (expanded) c.textMuted else Color.Transparent, shape)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                    ) { expanded = true }
                    .padding(horizontal = CrucibleDimens.s3),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = selectedLabel,
                    style = CrucibleType.body,
                    color = c.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Icon(
                    imageVector = Icons.Outlined.KeyboardArrowDown,
                    contentDescription = null,
                    tint = c.textSecondary,
                    modifier = Modifier.size(16.dp),
                )
            }
            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                modifier = Modifier
                    .background(c.surface)
                    .border(1.dp, c.border, RoundedCornerShape(CrucibleDimens.rMd)),
            ) {
                for ((value, text) in options) {
                    val isSelected = value == selected
                    DropdownMenuItem(
                        text = {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = text,
                                    style = CrucibleType.body.copy(fontWeight = if (isSelected) FontWeight.Medium else FontWeight.Normal),
                                    color = c.text,
                                )
                                if (isSelected) {
                                    Spacer(Modifier.width(CrucibleDimens.s3))
                                    Icon(
                                        imageVector = Icons.Outlined.Check,
                                        contentDescription = null,
                                        tint = c.text,
                                        modifier = Modifier.size(16.dp),
                                    )
                                }
                            }
                        },
                        onClick = {
                            expanded = false
                            onSelect(value)
                        },
                    )
                }
            }
        }
    }
}

@Composable
fun DnaSwitchRow(
    title: String,
    subtitle: String? = null,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clickable { onCheckedChange(!checked) }
            .padding(vertical = CrucibleDimens.s2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = CrucibleDimens.s3)) {
            Text(text = title, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), color = c.text)
            if (!subtitle.isNullOrBlank()) {
                Text(text = subtitle, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = c.onPrimary,
                checkedTrackColor = c.primary,
                uncheckedThumbColor = c.textSecondary,
                uncheckedTrackColor = c.field,
                uncheckedBorderColor = c.border,
            ),
        )
    }
}
