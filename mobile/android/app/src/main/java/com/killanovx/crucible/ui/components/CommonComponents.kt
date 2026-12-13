package com.killanovx.crucible.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.Search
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.killanovx.crucible.R
import com.killanovx.crucible.data.model.ConnectionMode
import com.killanovx.crucible.data.model.ConnectionState
import com.killanovx.crucible.data.model.ProviderQuotaCard
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Símbolo "Par" do Crucible (duas lâminas inclinadas, public/logo.svg).
 */
@Composable
fun CrucibleBrandMark(
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
    tint: Color = LocalCrucibleColors.current.text,
) {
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
        drawPath(p1, color = tint)
        drawPath(p2, color = tint)
    }
}

/**
 * Ícone vetorial oficial do harness/provedor (public/icons/{claude,antigravity,openai,opencode,gemini}.svg).
 */
@Composable
fun ProviderIcon(
    providerKey: String,
    modifier: Modifier = Modifier,
    size: Dp = 16.dp,
    tint: Color = LocalCrucibleColors.current.text,
) {
    val resId = when (providerKey.lowercase()) {
        "claude", "anthropic" -> R.drawable.ic_provider_claude
        "antigravity", "agy" -> R.drawable.ic_provider_antigravity
        "codex", "openai" -> R.drawable.ic_provider_openai
        "opencode" -> R.drawable.ic_provider_opencode
        "gemini", "google" -> R.drawable.ic_provider_gemini
        else -> null
    }
    if (resId != null) {
        Icon(
            painter = painterResource(resId),
            contentDescription = providerKey,
            tint = tint,
            modifier = modifier.size(size),
        )
    } else {
        CrucibleBrandMark(modifier = modifier, size = size, tint = tint)
    }
}

/**
 * Interpolação gradual pela fração RESTANTE de cota, fiel a quotaColor() do Desktop:
 * 1.0 = verde, 0.5 = amarelo, 0.25 = laranja, <=0.1 = vermelho.
 */
@Composable
fun quotaRemainingColor(remFrac: Double?): Color {
    val c = LocalCrucibleColors.current
    if (remFrac == null || !remFrac.isFinite()) return c.borderStrong
    val r = remFrac.coerceIn(0.0, 1.0).toFloat()
    if (r < 0.10f) return c.danger
    val green = if (c.isDark) Color(0xFF4ADE80) else Color(0xFF17784C)
    val lime = if (c.isDark) Color(0xFFB3DE52) else Color(0xFF5D8A1E)
    val yellow = if (c.isDark) Color(0xFFE8B931) else Color(0xFFB37A00)
    val orange = if (c.isDark) Color(0xFFF0803C) else Color(0xFFC75214)
    return when {
        r >= 0.75f -> lerp(lime, green, (r - 0.75f) / 0.25f)
        r >= 0.50f -> lerp(yellow, lime, (r - 0.50f) / 0.25f)
        r >= 0.25f -> lerp(orange, yellow, (r - 0.25f) / 0.25f)
        else -> lerp(c.danger, orange, (r - 0.10f) / 0.15f)
    }
}

/**
 * Cabeçalho compacto estilo Crucible Desktop (.brand-pill) com marca, host conectado e status em texto.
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
            .background(c.bg)
            .padding(horizontal = CrucibleDimens.s4, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(CrucibleDimens.rPill))
                .background(c.surface)
                .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rPill))
                .padding(horizontal = 14.dp, vertical = 8.dp),
        ) {
            CrucibleBrandMark(size = 18.dp)
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = state.hostName.ifBlank { "Crucible" },
                    style = CrucibleType.h3,
                    color = c.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = state.summaryText(),
                    style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                    color = statusColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (!state.isConnected && state.mode != ConnectionMode.CONNECTING) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(CrucibleDimens.rPill))
                        .background(c.field)
                        .clickable(onClick = onReconnect)
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text("Reconectar", style = CrucibleType.caption, color = c.text)
                }
            }
        }
    }
}

/**
 * Painel Bento padrão do Crucible Desktop (.panel: radius 24dp, surface + borda 1dp translúcida).
 */
@Composable
fun DnaPanel(
    modifier: Modifier = Modifier,
    padding: Dp = CrucibleDimens.s5,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val shape = RoundedCornerShape(CrucibleDimens.rLg)
    val baseMod = modifier
        .fillMaxWidth()
        .clip(shape)
        .background(c.surface)
        .border(1.dp, c.surfaceBorder, shape)
        .let { if (onClick != null) it.clickable(onClick = onClick) else it }
        .padding(padding)
    Box(modifier = baseMod) { content() }
}

/**
 * Cartão de métrica Bento do Crucible Desktop (.metric): rótulo suave + grande número tabular Geist Mono + contexto.
 */
@Composable
fun DnaMetric(
    label: String,
    value: String,
    context: String? = null,
    modifier: Modifier = Modifier,
    quotaBarUsedFraction: Float? = null,
    quotaBarRemainingFraction: Double? = null,
) {
    val c = LocalCrucibleColors.current
    val shape = RoundedCornerShape(CrucibleDimens.rLg)
    Column(
        modifier = modifier
            .clip(shape)
            .background(c.surface)
            .border(1.dp, c.surfaceBorder, shape)
            .padding(horizontal = 18.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            text = label,
            style = CrucibleType.small,
            color = c.textSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = value,
            style = CrucibleType.metricValue,
            color = c.text,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (!context.isNullOrBlank()) {
            Text(
                text = context,
                style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                color = c.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (quotaBarUsedFraction != null) {
            Spacer(Modifier.height(4.dp))
            HatchedQuotaBar(
                fillFraction = quotaBarUsedFraction,
                remainingFraction = quotaBarRemainingFraction ?: (1.0 - quotaBarUsedFraction),
            )
        }
    }
}

/**
 * Barra de cota hachurada idêntica a .quota-bar do Crucible Desktop (listras diagonais 135° + preenchimento pill colorido).
 */
@Composable
fun HatchedQuotaBar(
    fillFraction: Float,
    remainingFraction: Double?,
    modifier: Modifier = Modifier,
    height: Dp = 12.dp,
) {
    val c = LocalCrucibleColors.current
    val clamped = fillFraction.coerceIn(0f, 1f)
    val fillColor = quotaRemainingColor(remainingFraction)
    val hatchColor = c.hatch
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(CrucibleDimens.rPill))
            .background(c.field),
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            // Listras diagonais 135° (mesmo passo visual do Desktop)
            val step = 6.dp.toPx()
            val stroke = 2.dp.toPx()
            var x = -size.height
            while (x < size.width + size.height) {
                drawLine(
                    color = hatchColor,
                    start = Offset(x, size.height),
                    end = Offset(x + size.height, 0f),
                    strokeWidth = stroke,
                )
                x += step
            }
            if (clamped > 0.005f) {
                val fillW = (size.width * clamped).coerceAtLeast(size.height)
                drawRoundRect(
                    color = fillColor,
                    topLeft = Offset.Zero,
                    size = Size(fillW.coerceAtMost(size.width), size.height),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(size.height / 2f, size.height / 2f),
                )
            }
        }
    }
}

/**
 * Barra de progresso minimalista (6dp pill — igual a .update-progress do Desktop).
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
            .height(6.dp)
            .clip(RoundedCornerShape(CrucibleDimens.rPill))
            .background(c.field),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(clamped)
                .height(6.dp)
                .clip(RoundedCornerShape(CrucibleDimens.rPill))
                .background(fill),
        )
    }
}

/**
 * Anéis circulares de cota por provedor (espelha .ring-item / .ring-pop da barra lateral do Desktop).
 * Toque em um anel para expandir/recolher o detalhamento das janelas de cota.
 */
@Composable
fun QuotaRingsSection(
    cards: List<ProviderQuotaCard>,
    modifier: Modifier = Modifier,
) {
    if (cards.isEmpty()) return
    val c = LocalCrucibleColors.current
    var expandedKey by remember { mutableStateOf<String?>(cards.firstOrNull { it.windows.isNotEmpty() }?.providerKey) }

    DnaPanel(modifier = modifier, padding = 16.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Cotas dos provedores", style = CrucibleType.h3, color = c.text)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    cards.forEach { card ->
                        val selected = expandedKey == card.providerKey
                        QuotaRingButton(
                            card = card,
                            selected = selected,
                            onClick = {
                                expandedKey = if (selected) null else card.providerKey
                            },
                        )
                    }
                }
            }

            val activeCard = cards.firstOrNull { it.providerKey == expandedKey }
            AnimatedVisibility(visible = activeCard != null) {
                if (activeCard != null) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(CrucibleDimens.rMd))
                            .background(c.elevated)
                            .border(1.dp, c.surfaceBorder, RoundedCornerShape(CrucibleDimens.rMd))
                            .padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                ProviderIcon(activeCard.providerKey, size = 16.dp)
                                Text(activeCard.label, style = CrucibleType.h3, color = c.text)
                            }
                            if (activeCard.footer.isNotBlank()) {
                                Text(activeCard.footer, style = CrucibleType.caption, color = c.textMuted)
                            }
                        }

                        if (activeCard.windows.isEmpty()) {
                            Text(
                                "Sem leitura de cota ainda.",
                                style = CrucibleType.small,
                                color = c.textMuted,
                            )
                        } else {
                            activeCard.windows.forEach { w ->
                                val remPct = w.remainingFraction?.let { "${(it * 100.0).roundToInt()}% livre" } ?: "—"
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(w.label, style = CrucibleType.caption, color = c.text)
                                        Text(remPct, style = CrucibleType.numCaption, color = c.textSecondary)
                                    }
                                    HatchedQuotaBar(
                                        fillFraction = (w.remainingFraction ?: 0.0).toFloat(),
                                        remainingFraction = w.remainingFraction,
                                        height = 8.dp,
                                    )
                                    if (w.note.isNotBlank()) {
                                        Text(w.note, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QuotaRingButton(
    card: ProviderQuotaCard,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val outerColor = quotaRemainingColor(card.remainingOuter)
    val innerColor = quotaRemainingColor(card.remainingInner)
    val trackColor = c.border

    Box(
        modifier = Modifier
            .size(44.dp)
            .clip(CircleShape)
            .background(if (selected) c.field else Color.Transparent)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize().padding(3.dp)) {
            val strokeOuter = Stroke(width = 2.6.dp.toPx(), cap = StrokeCap.Round)
            drawArc(color = trackColor, startAngle = -90f, sweepAngle = 360f, useCenter = false, style = strokeOuter)
            card.remainingOuter?.let { rem ->
                val sweep = (rem.coerceIn(0.0, 1.0) * 360.0).toFloat().coerceAtLeast(if (rem > 0) 10f else 0f)
                drawArc(color = outerColor, startAngle = -90f, sweepAngle = sweep, useCenter = false, style = strokeOuter)
            }
            if (card.remainingInner != null) {
                val inset = 5.dp.toPx()
                val innerSize = Size(size.width - inset * 2, size.height - inset * 2)
                val strokeInner = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
                drawArc(
                    color = trackColor.copy(alpha = 0.6f),
                    startAngle = -90f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = innerSize,
                    style = strokeInner,
                )
                val sweepIn = (card.remainingInner.coerceIn(0.0, 1.0) * 360.0).toFloat().coerceAtLeast(if (card.remainingInner > 0) 10f else 0f)
                drawArc(
                    color = innerColor,
                    startAngle = -90f,
                    sweepAngle = sweepIn,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = innerSize,
                    style = strokeInner,
                )
            }
        }
        ProviderIcon(card.providerKey, size = 15.dp, tint = c.text)
    }
}

/**
 * Botão metálico "Liquid Chrome" exclusivo do Crucible Desktop (public/metallic-button.css).
 * Usado nos CTAs principais: "Rodar benchmark" e "Compartilhar".
 */
@Composable
fun MetallicPillButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val c = LocalCrucibleColors.current
    val pillShape = RoundedCornerShape(CrucibleDimens.rPill)
    if (!enabled) {
        Box(
            modifier = modifier
                .height(44.dp)
                .clip(pillShape)
                .background(c.fieldDisabled)
                .border(1.dp, c.surfaceBorder, pillShape)
                .padding(horizontal = 24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(text, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), color = c.textMuted, maxLines = 1)
        }
        return
    }

    val chromeRim = Brush.linearGradient(
        colors = listOf(
            Color(0xFF27272A),
            Color(0xFFD4D4DC),
            Color(0xFF52525B),
            Color(0xFFF4F4F6),
            Color(0xFF27272A),
        ),
        start = Offset(0f, 0f),
        end = Offset(420f, 120f),
    )
    val darkFace = Brush.verticalGradient(
        colors = listOf(
            Color(0xFF26262A),
            Color(0xFF111114),
            Color(0xFF050507),
        )
    )

    Box(
        modifier = modifier
            .height(46.dp)
            .clip(pillShape)
            .background(chromeRim)
            .clickable(onClick = onClick)
            .padding(2.2.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(pillShape)
                .background(darkFace)
                .border(0.6.dp, Color(0x33FFFFFF), pillShape)
                .padding(horizontal = 22.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = text,
                style = CrucibleType.body.copy(fontWeight = FontWeight.Medium, letterSpacing = (-0.15).sp),
                color = Color(0xFFFAFAFA),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/**
 * Status somente em texto conforme DNA 1.5 (sem pílula colorida ou bolinha).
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

/**
 * Matriz 3x3 animada + glifos sutis para cards em execução (espelha .glyph-bg + status rodando do Desktop).
 */
@Composable
fun RunningPixelGrid(
    modifier: Modifier = Modifier,
    cellSize: Dp = 4.dp,
    gap: Dp = 2.dp,
) {
    val c = LocalCrucibleColors.current
    val transition = rememberInfiniteTransition(label = "pixelGrid")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = (2.0 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(1500, easing = LinearEasing), RepeatMode.Restart),
        label = "pixelPhase",
    )
    val totalSize = cellSize * 3 + gap * 2
    Canvas(modifier = modifier.size(totalSize)) {
        val cs = cellSize.toPx()
        val g = gap.toPx()
        val offsets = floatArrayOf(0f, 0.7f, 1.4f, 0.9f, 1.9f, 2.6f, 1.5f, 2.3f, 3.1f)
        for (row in 0 until 3) {
            for (col in 0 until 3) {
                val idx = row * 3 + col
                val a = (0.22f + 0.78f * ((sin(phase + offsets[idx]) + 1f) / 2f)).coerceIn(0.18f, 1f)
                drawRoundRect(
                    color = c.text.copy(alpha = a),
                    topLeft = Offset(col * (cs + g), row * (cs + g)),
                    size = Size(cs, cs),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(1.dp.toPx(), 1.dp.toPx()),
                )
            }
        }
    }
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
        shape = RoundedCornerShape(CrucibleDimens.rPill),
        colors = ButtonDefaults.buttonColors(
            containerColor = c.primary,
            contentColor = c.onPrimary,
            disabledContainerColor = c.fieldDisabled,
            disabledContentColor = c.textMuted,
        ),
        contentPadding = PaddingValues(horizontal = 20.dp),
        elevation = ButtonDefaults.buttonElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
    ) {
        Text(text = text, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun DnaSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    danger: Boolean = false,
    enabled: Boolean = true,
) {
    val c = LocalCrucibleColors.current
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(CrucibleDimens.controlH),
        shape = RoundedCornerShape(CrucibleDimens.rPill),
        colors = ButtonDefaults.buttonColors(
            containerColor = c.field,
            contentColor = if (danger) c.danger else c.text,
            disabledContainerColor = c.fieldDisabled,
            disabledContentColor = c.textMuted,
        ),
        contentPadding = PaddingValues(horizontal = 18.dp),
        elevation = ButtonDefaults.buttonElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
    ) {
        Text(text = text, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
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
            .clip(RoundedCornerShape(CrucibleDimens.rPill))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, style = CrucibleType.small.copy(fontWeight = FontWeight.Medium), color = fg, maxLines = 1)
    }
}

/**
 * Controle segmentado pill idêntico ao .seg do Crucible Desktop.
 */
@Composable
fun DnaSegmentedControl(
    options: List<Pair<String, String>>,
    selectedKey: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    surfaceContainer: Boolean = false,
) {
    val c = LocalCrucibleColors.current
    val shape = RoundedCornerShape(CrucibleDimens.rPill)
    Row(
        modifier = modifier
            .clip(shape)
            .background(if (surfaceContainer) c.surface else c.field)
            .let { if (surfaceContainer) it.border(1.dp, c.surfaceBorder, shape) else it }
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        for ((key, label) in options) {
            val active = key == selectedKey
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(34.dp)
                    .clip(shape)
                    .background(if (active) c.primary else Color.Transparent)
                    .clickable { onSelect(key) }
                    .padding(horizontal = 10.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = label,
                    style = CrucibleType.caption.copy(fontWeight = FontWeight.Medium),
                    color = if (active) c.onPrimary else c.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * Campo de busca pill do Crucible Desktop (.search-pill).
 */
@Composable
fun DnaSearchPill(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(CrucibleDimens.rPill)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(44.dp)
            .clip(shape)
            .background(c.surface)
            .border(1.dp, if (focused) c.textMuted else c.surfaceBorder, shape)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            imageVector = Icons.Outlined.Search,
            contentDescription = null,
            tint = c.textMuted,
            modifier = Modifier.size(18.dp),
        )
        Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) {
                Text(placeholder, style = CrucibleType.body, color = c.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = CrucibleType.body.copy(color = c.text),
                cursorBrush = SolidColor(c.text),
                modifier = Modifier
                    .fillMaxWidth()
                    .onFocusChanged { focused = it.isFocused },
            )
        }
        if (value.isNotEmpty()) {
            Icon(
                imageVector = Icons.Outlined.Close,
                contentDescription = "Limpar busca",
                tint = c.textMuted,
                modifier = Modifier
                    .size(18.dp)
                    .clickable { onValueChange("") },
            )
        }
    }
}

/**
 * Campo preenchido estilo Desktop (pill para linha única, 20dp para textarea).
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
    val shape = RoundedCornerShape(if (singleLine) CrucibleDimens.rPill else CrucibleDimens.rMd)

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (!label.isNullOrBlank()) {
            Text(text = label, style = CrucibleType.caption, color = c.textSecondary)
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = if (singleLine) CrucibleDimens.controlH else 104.dp)
                .clip(shape)
                .background(c.field)
                .border(
                    BorderStroke(1.dp, if (focused) c.textMuted else Color.Transparent),
                    shape,
                )
                .padding(horizontal = 16.dp, vertical = if (singleLine) 10.dp else 12.dp),
            contentAlignment = if (singleLine) Alignment.CenterStart else Alignment.TopStart,
        ) {
            if (value.isEmpty() && placeholder.isNotEmpty()) {
                Text(
                    text = placeholder,
                    style = if (mono) CrucibleType.code else CrucibleType.body,
                    color = c.textMuted,
                    maxLines = if (singleLine) 1 else 4,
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

/**
 * Select pill estilo Desktop (.select-trigger).
 */
@Composable
fun DnaDropdown(
    label: String? = null,
    options: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    leadingIcon: (@Composable () -> Unit)? = null,
) {
    val c = LocalCrucibleColors.current
    var expanded by remember { mutableStateOf(false) }
    val selectedLabel = options.firstOrNull { it.first == selected }?.second ?: selected
    val shape = RoundedCornerShape(CrucibleDimens.rPill)

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (!label.isNullOrBlank()) {
            Text(text = label, style = CrucibleType.caption, color = c.textSecondary)
        }
        Box {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(CrucibleDimens.controlH)
                    .clip(shape)
                    .background(c.field)
                    .border(1.dp, if (expanded) c.textMuted else Color.Transparent, shape)
                    .clickable { expanded = true }
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    leadingIcon?.invoke()
                    Text(
                        text = selectedLabel,
                        style = CrucibleType.body,
                        color = c.text,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Icon(
                    imageVector = Icons.Outlined.KeyboardArrowDown,
                    contentDescription = null,
                    tint = c.textMuted,
                    modifier = Modifier.size(18.dp),
                )
            }
            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                modifier = Modifier
                    .background(c.surface)
                    .border(1.dp, c.border, RoundedCornerShape(CrucibleDimens.rMd)),
            ) {
                options.forEach { (key, text) ->
                    val isSel = key == selected
                    DropdownMenuItem(
                        text = {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(
                                    text = text,
                                    style = CrucibleType.small.copy(fontWeight = if (isSel) FontWeight.Medium else FontWeight.Normal),
                                    color = if (isSel) c.text else c.textSecondary,
                                    modifier = Modifier.weight(1f),
                                )
                                if (isSel) {
                                    Spacer(Modifier.width(8.dp))
                                    Icon(Icons.Outlined.Check, contentDescription = null, tint = c.text, modifier = Modifier.size(16.dp))
                                }
                            }
                        },
                        onClick = {
                            expanded = false
                            onSelect(key)
                        },
                    )
                }
            }
        }
    }
}

/**
 * Linha de preferência estilo Crucible Desktop (.pref-row): card interno arredondado `field` com switch monocromático.
 */
@Composable
fun DnaSwitchRow(
    title: String,
    subtitle: String? = null,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    indented: Boolean = false,
) {
    val c = LocalCrucibleColors.current
    val shape = RoundedCornerShape(CrucibleDimens.rMd)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(start = if (indented) 16.dp else 0.dp)
            .alpha(if (enabled) 1f else 0.48f)
            .clip(shape)
            .background(c.field)
            .clickable(enabled = enabled) { onCheckedChange(!checked) }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(text = title, style = CrucibleType.body.copy(fontWeight = FontWeight.Medium), color = c.text)
            if (!subtitle.isNullOrBlank()) {
                Text(text = subtitle, style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal), color = c.textMuted)
            }
        }
        Switch(
            checked = checked,
            enabled = enabled,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = c.onPrimary,
                checkedTrackColor = c.primary,
                uncheckedThumbColor = c.surface,
                uncheckedTrackColor = c.borderStrong,
                uncheckedBorderColor = Color.Transparent,
                checkedBorderColor = Color.Transparent,
            ),
        )
    }
}

/**
 * Ilha flutuante de ações estilo Crucible Desktop (.dock — Opção D).
 */
data class DockAction(
    val icon: ImageVector,
    val contentDescription: String,
    val active: Boolean = false,
    val danger: Boolean = false,
    val armed: Boolean = false,
    val enabled: Boolean = true,
    val onClick: () -> Unit,
)

@Composable
fun FloatingActionDock(
    actions: List<DockAction>,
    modifier: Modifier = Modifier,
) {
    val c = LocalCrucibleColors.current
    val pill = RoundedCornerShape(CrucibleDimens.rPill)
    Row(
        modifier = modifier
            .clip(pill)
            .background(c.dock)
            .border(1.dp, c.dockLine, pill)
            .padding(6.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        actions.forEach { act ->
            val bg = when {
                act.armed -> c.danger
                act.active -> c.fieldHover
                else -> c.field
            }
            val fg = when {
                !act.enabled -> c.textMuted.copy(alpha = 0.45f)
                act.armed -> Color.White
                act.danger -> c.danger
                else -> c.text
            }
            Box(
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .background(bg)
                    .let { if (act.active) it.border(1.dp, c.borderStrong, CircleShape) else it }
                    .clickable(enabled = act.enabled, onClick = act.onClick),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = act.icon,
                    contentDescription = act.contentDescription,
                    tint = fg,
                    modifier = Modifier.size(19.dp),
                )
            }
        }
    }
}
