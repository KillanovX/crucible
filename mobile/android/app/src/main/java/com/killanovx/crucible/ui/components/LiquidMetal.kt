package com.killanovx.crucible.ui.components

import android.graphics.RuntimeShader
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

/**
 * Port fiel do shader WebGL2 Liquid Metal de public/metallic-button.js para AGSL (Android 13+ / API 33+).
 * Reproduz exatamente as faixas líquidas cromadas, simplex noise 2D e dispersão cromática vermelha/azul.
 */
private const val LIQUID_METAL_AGSL = """
uniform float2 u_resolution;
uniform float u_time;

const float TWO_PI = 6.28318530718;
const float PI = 3.14159265358979323846;

float2 rotate2d(float2 uv, float th) {
    float c = cos(th);
    float s = sin(th);
    return float2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
}

float3 permute(float3 x) {
    return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise(float2 v) {
    const float4 C = float4(
        0.211324865405187,
        0.366025403784439,
        -0.577350269189626,
        0.024390243902439
    );
    float2 i = floor(v + dot(v, C.yy));
    float2 x0 = v - i + dot(i, C.xx);
    float2 i1 = (x0.x > x0.y) ? float2(1.0, 0.0) : float2(0.0, 1.0);
    float4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    float3 p = permute(permute(i.y + float3(0.0, i1.y, 1.0)) + i.x + float3(0.0, i1.x, 1.0));
    float3 m = max(0.5 - float3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    float3 x = 2.0 * fract(p * C.www) - 1.0;
    float3 h = abs(x) - 0.5;
    float3 ox = floor(x + 0.5);
    float3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    float3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.y = a0.y * x12.x + h.y * x12.y;
    g.z = a0.z * x12.z + h.z * x12.w;
    return 130.0 * dot(m, g);
}

float getColorChanges(float c1, float c2, float stripe_p, float3 w, float blur, float bump) {
    float ch = mix(c2, c1, smoothstep(0.0, 2.0 * blur, stripe_p));

    float border = w.x;
    ch = mix(ch, c2, smoothstep(border, border + 2.0 * blur, stripe_p));

    border = w.x + 0.4 * (1.0 - bump) * w.y;
    ch = mix(ch, c1, smoothstep(border, border + 2.0 * blur, stripe_p));

    border = w.x + 0.5 * (1.0 - bump) * w.y;
    ch = mix(ch, c2, smoothstep(border, border + 2.0 * blur, stripe_p));

    border = w.x + w.y;
    ch = mix(ch, c1, smoothstep(border, border + 2.0 * blur, stripe_p));

    float gradient_t = (stripe_p - w.x - w.y) / max(w.z, 0.0001);
    float gradient = mix(c1, c2, smoothstep(0.0, 1.0, gradient_t));
    ch = mix(ch, gradient, smoothstep(border, border + 0.5 * blur, stripe_p));

    return ch;
}

half4 main(float2 fragCoord) {
    float2 res = max(u_resolution, float2(1.0, 1.0));
    float aspect = res.x / res.y;
    float safeScale = max(8.0, aspect * 1.55);

    // Equivalente a v_objectUV com u_fit=1, u_offset=(0.1,-0.1), u_origin=(0.5,0.5)
    float minDim = min(res.x, res.y);
    float2 objectWorldScale = res / minDim;
    float2 norm = (fragCoord / res) - float2(0.5, 0.5);
    // Inverte Y para alinhar coordenada OpenGL (origem inferior) vs Skia/AGSL (origem superior)
    norm.y = -norm.y;
    float2 objUV = (norm * objectWorldScale + float2(-0.1, -0.1)) / safeScale;

    float2 uv = objUV + float2(0.5, 0.5);
    uv.y = 1.0 - uv.y;

    float t = 0.3 * (u_time + 2.8);
    float cycleWidth = 4.0;

    float angle = (-45.0 + 70.0) * PI / 180.0;
    float2 rotatedUV = rotate2d(uv - float2(0.5, 0.5), angle) + float2(0.5, 0.5);

    float2 shapeUV = (uv - float2(0.5, 0.5)) * 0.67;
    float edge = pow(clamp(3.0 * length(shapeUV), 0.0, 1.0), 18.0);
    float opacity = 1.0 - smoothstep(0.86, 0.9, edge);
    edge = 1.2 * edge;

    float diagBLtoTR = rotatedUV.x - rotatedUV.y;
    float diagTLtoBR = rotatedUV.x + rotatedUV.y;

    float3 color1 = float3(0.98, 0.98, 1.0);
    float3 color2 = float3(0.1, 0.1, 0.1 + 0.1 * smoothstep(0.7, 1.3, diagTLtoBR));

    float2 grad_uv = uv - float2(0.5, 0.5);
    float dist = length(grad_uv + float2(0.0, 0.2 * diagBLtoTR));
    grad_uv = rotate2d(grad_uv, (0.25 - 0.2 * diagBLtoTR) * PI);
    float direction = grad_uv.x;

    float bump = 1.0 - pow(1.8 * dist, 1.2);
    bump *= pow(max(uv.y, 0.0001), 0.3);

    float thin_strip_1_ratio = 0.12 / cycleWidth * (1.0 - 0.4 * bump);
    float thin_strip_2_ratio = 0.07 / cycleWidth * (1.0 + 0.4 * bump);
    float wide_strip_ratio = 1.0 - thin_strip_1_ratio - thin_strip_2_ratio;

    float thin_strip_1_width = cycleWidth * thin_strip_1_ratio;
    float thin_strip_2_width = cycleWidth * thin_strip_2_ratio;

    float noise = snoise(uv - float2(t, t));

    direction += diagBLtoTR;
    float sEdge = smoothstep(0.0, 1.0, edge);
    direction -= 2.0 * noise * diagBLtoTR * (sEdge * (1.0 - sEdge));

    bump *= clamp(pow(max(uv.y, 0.0001), 0.1), 0.3, 1.0);
    direction *= (0.1 + (1.1 - edge) * bump);
    direction *= (0.4 + 0.6 * (1.0 - smoothstep(0.5, 1.0, edge)));
    direction += 0.18 * (smoothstep(0.1, 0.2, uv.y) * (1.0 - smoothstep(0.2, 0.4, uv.y)));
    direction += 0.03 * (smoothstep(0.1, 0.2, 1.0 - uv.y) * (1.0 - smoothstep(0.2, 0.4, 1.0 - uv.y)));
    direction *= (0.5 + 0.5 * pow(max(uv.y, 0.0001), 2.0));
    direction *= cycleWidth;
    direction -= t;

    float colorDispersion = clamp(1.0 - bump, 0.0, 1.0);
    float dispersionRed = colorDispersion + 0.03 * bump * noise
        + 5.0 * (smoothstep(-0.1, 0.2, uv.y) * (1.0 - smoothstep(0.1, 0.5, uv.y)))
              * (smoothstep(0.4, 0.6, bump) * (1.0 - smoothstep(0.4, 1.0, bump)))
        - diagBLtoTR;
    float dispersionBlue = colorDispersion * 1.3
        + (smoothstep(0.0, 0.4, uv.y) * (1.0 - smoothstep(0.1, 0.8, uv.y)))
          * (smoothstep(0.4, 0.6, bump) * (1.0 - smoothstep(0.4, 0.8, bump)))
        - 0.2 * edge;

    dispersionRed *= (0.3 / 20.0);
    dispersionBlue *= (0.3 / 20.0);

    float blur = 0.5 / 15.0 + 0.014;
    float3 w = float3(thin_strip_1_width, thin_strip_2_width, wide_strip_ratio);
    w.y -= 0.02 * smoothstep(0.0, 1.0, edge + bump);

    float r = getColorChanges(color1.r, color2.r, fract(direction + dispersionRed), w, blur, bump);
    float g = getColorChanges(color1.g, color2.g, fract(direction), w, blur, bump);
    float b = getColorChanges(color1.b, color2.b, fract(direction - dispersionBlue), w, blur, bump);

    float3 color = float3(r, g, b) * opacity;
    return half4(color, 1.0);
}
"""

/**
 * Superfície animada de Liquid Metal cromado usada nos botões metálicos e no botão central da barra inferior.
 * - Android 13+ (API 33+): executa o shader AGSL portado 1:1 do WebGL2 do Crucible Desktop.
 * - Android 8–12 (API 26–32): fallback animado fluido em Canvas com faixas cromadas rotativas e reflexo líquido.
 */
@Composable
fun LiquidMetalShell(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(CrucibleDimens.rPill),
    rimWidth: Dp = 2.5.dp,
    enabled: Boolean = true,
    content: @Composable BoxScope.() -> Unit,
) {
    val c = LocalCrucibleColors.current
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    var clickBoostToken by remember { mutableIntStateOf(0) }
    var shaderTime by remember { mutableFloatStateOf(0f) }

    // Relógio contínuo estilo requestAnimationFrame com idleSpeed = 0.6 e clickSpeed = 2.4 por 300ms
    LaunchedEffect(enabled) {
        if (!enabled) return@LaunchedEffect
        var lastNanos = 0L
        var boostUntilNanos = 0L
        var seenBoost = clickBoostToken
        while (true) {
            withFrameNanos { frameNanos ->
                if (clickBoostToken != seenBoost) {
                    seenBoost = clickBoostToken
                    boostUntilNanos = frameNanos + 300_000_000L
                }
                if (lastNanos != 0L) {
                    val dtSec = ((frameNanos - lastNanos) / 1_000_000_000f).coerceIn(0f, 0.1f)
                    val speed = if (frameNanos < boostUntilNanos) 2.4f else 0.6f
                    shaderTime += dtSec * speed
                }
                lastNanos = frameNanos
            }
        }
    }

    val pressScale by animateFloatAsState(
        targetValue = if (pressed && enabled) 0.97f else 1f,
        animationSpec = spring(dampingRatio = 0.55f, stiffness = 420f),
        label = "liquidMetalPress",
    )

    val outerStroke = if (c.isDark) Color(0x2BFFFFFF) else Color(0x4D000000)
    val darkFace = if (enabled) {
        Brush.verticalGradient(listOf(Color(0xFF202020), Color(0xFF000000)))
    } else {
        Brush.verticalGradient(listOf(Color(0xFF2A2A2E), Color(0xFF18181B)))
    }

    Box(
        modifier = modifier
            .graphicsLayer {
                scaleX = pressScale
                scaleY = pressScale
                translationY = if (pressed && enabled) 1.dp.toPx() else 0f
            }
            .alpha(if (enabled) 1f else 0.5f)
            .clip(shape)
            .border(0.75.dp, outerStroke, shape)
            .clickable(
                enabled = enabled,
                interactionSource = interactionSource,
                indication = null,
                onClick = {
                    clickBoostToken++
                    onClick()
                },
            ),
        contentAlignment = Alignment.Center,
        propagateMinConstraints = true,
    ) {
        // Camada 1: Aro Liquid Metal animado
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            LiquidMetalShaderBackground(timeSec = shaderTime, modifier = Modifier.matchParentSize())
        } else {
            LiquidMetalFallbackBackground(timeSec = shaderTime, modifier = Modifier.matchParentSize())
        }

        // Camada 2: Face escura recuada (revela o aro cromado de 2.5dp)
        // Sem matchParentSize(): participa da medição intrínseca para botões wrap-content (ex.: FlowRow)
        Box(
            modifier = Modifier
                .padding(rimWidth)
                .clip(shape)
                .background(darkFace)
                .border(0.5.dp, Color(0x22FFFFFF), shape),
            contentAlignment = Alignment.Center,
            content = content,
        )
    }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
@Composable
private fun LiquidMetalShaderBackground(
    timeSec: Float,
    modifier: Modifier = Modifier,
) {
    val shader = remember { RuntimeShader(LIQUID_METAL_AGSL) }
    val brush = remember(shader) { ShaderBrush(shader) }
    Canvas(modifier = modifier.fillMaxSize()) {
        val w = max(1f, size.width)
        val h = max(1f, size.height)
        shader.setFloatUniform("u_resolution", w, h)
        shader.setFloatUniform("u_time", timeSec)
        drawRect(brush = brush)
    }
}

@Composable
private fun LiquidMetalFallbackBackground(
    timeSec: Float,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.fillMaxSize()) {
        val angle = (timeSec * 0.9f) % (2f * PI.toFloat())
        val dx = cos(angle) * size.width * 0.65f
        val dy = sin(angle) * size.height * 1.4f
        val cx = size.width * 0.5f
        val cy = size.height * 0.5f
        val brush = Brush.linearGradient(
            colors = listOf(
                Color(0xFF18181B),
                Color(0xFFE8E8F2),
                Color(0xFF3F3F46),
                Color(0xFFFFFFFF),
                Color(0xFF27272A),
                Color(0xFFD8D8E4),
                Color(0xFF141418),
            ),
            start = Offset(cx - dx, cy - dy),
            end = Offset(cx + dx, cy + dy),
        )
        drawRect(brush = brush)
    }
}
