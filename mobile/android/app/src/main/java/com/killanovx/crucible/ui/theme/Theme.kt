package com.killanovx.crucible.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.killanovx.crucible.R
import com.killanovx.crucible.data.model.ThemePreference

/**
 * Tokens fiéis ao Crucible Desktop (public/styles.css — Bento Opção C + Ilha/Pills Opção D).
 */
@Immutable
data class CrucibleColors(
    val bg: Color,
    val surface: Color,
    val elevated: Color,
    val field: Color,
    val fieldHover: Color,
    val fieldDisabled: Color,
    val border: Color,
    val borderStrong: Color,
    val hatch: Color,
    val surfaceBorder: Color,
    val dock: Color,
    val dockLine: Color,
    val text: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val primary: Color,
    val onPrimary: Color,
    val primarySubtle: Color,
    val success: Color,
    val warning: Color,
    val danger: Color,
    val isDark: Boolean,
)

val LightCrucibleColors = CrucibleColors(
    bg = Color(0xFFF3F3F5),
    surface = Color(0xFFFFFFFF),
    elevated = Color(0xFFF8F8FA),
    field = Color(0xFFEEEEF1),
    fieldHover = Color(0xFFE5E5EA),
    fieldDisabled = Color(0xFFF3F3F6),
    border = Color(0xFFE4E4E8),
    borderStrong = Color(0xFF8E8E96),
    hatch = Color(0xFFDCDCE0),
    surfaceBorder = Color(0x12000000),
    dock = Color(0xEBFFFFFF),
    dockLine = Color(0x16000000),
    text = Color(0xFF111111),
    textSecondary = Color(0xFF474747),
    textMuted = Color(0xFF6B6B6B),
    primary = Color(0xFF111111),
    onPrimary = Color(0xFFFFFFFF),
    primarySubtle = Color(0xFFEEEEF1),
    success = Color(0xFF17784C),
    warning = Color(0xFF8C5E00),
    danger = Color(0xFFCA2A30),
    isDark = false,
)

val DarkCrucibleColors = CrucibleColors(
    bg = Color(0xFF09090B),
    surface = Color(0xFF131316),
    elevated = Color(0xFF1B1B1F),
    field = Color(0xFF1F1F24),
    fieldHover = Color(0xFF27272D),
    fieldDisabled = Color(0xFF17171B),
    border = Color(0xFF26262C),
    borderStrong = Color(0xFF52525B),
    hatch = Color(0xFF2E2E35),
    surfaceBorder = Color(0x12FFFFFF),
    dock = Color(0xEB18181C),
    dockLine = Color(0x1CFFFFFF),
    text = Color(0xFFEDEDED),
    textSecondary = Color(0xFFA8A8A8),
    textMuted = Color(0xFF8A8A8A),
    primary = Color(0xFFEDEDED),
    onPrimary = Color(0xFF0B0B0B),
    primarySubtle = Color(0xFF1F1F24),
    success = Color(0xFF3DD68C),
    warning = Color(0xFFE8B931),
    danger = Color(0xFFFF6369),
    isDark = true,
)

val LocalCrucibleColors = staticCompositionLocalOf { DarkCrucibleColors }

object CrucibleDimens {
    val s1 = 4.dp
    val s2 = 8.dp
    val s3 = 12.dp
    val s4 = 16.dp
    val s5 = 20.dp
    val s6 = 24.dp
    val s8 = 32.dp
    val rSm = 12.dp
    val rMd = 20.dp
    val rLg = 24.dp
    val rPill = 999.dp
    val controlH = 42.dp
}

val SoraFontFamily = FontFamily(
    Font(R.font.sora_regular, FontWeight.Normal),
    Font(R.font.sora_medium, FontWeight.Medium),
    Font(R.font.sora_semibold, FontWeight.SemiBold),
    Font(R.font.sora_semibold, FontWeight.Bold),
)

val GeistMonoFontFamily = FontFamily(
    Font(R.font.geist_mono_regular, FontWeight.Normal),
    Font(R.font.geist_mono_medium, FontWeight.Medium),
    Font(R.font.geist_mono_medium, FontWeight.SemiBold),
)

object CrucibleType {
    val sans = SoraFontFamily
    val mono = GeistMonoFontFamily

    val h1 = TextStyle(fontFamily = sans, fontSize = 26.sp, lineHeight = 32.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.6).sp)
    val h2 = TextStyle(fontFamily = sans, fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.25).sp)
    val h3 = TextStyle(fontFamily = sans, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.1).sp)
    val body = TextStyle(fontFamily = sans, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal)
    val small = TextStyle(fontFamily = sans, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Normal)
    val caption = TextStyle(fontFamily = sans, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium)
    val metricValue = TextStyle(fontFamily = mono, fontSize = 26.sp, lineHeight = 32.sp, fontWeight = FontWeight.Normal, letterSpacing = (-0.7).sp, fontFeatureSettings = "tnum")
    val numBody = TextStyle(fontFamily = mono, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Normal, fontFeatureSettings = "tnum")
    val numCaption = TextStyle(fontFamily = mono, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal, fontFeatureSettings = "tnum")
    val code = TextStyle(fontFamily = mono, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Normal)
}

@Composable
fun CrucibleTheme(
    themePreference: ThemePreference = ThemePreference.DARK,
    content: @Composable () -> Unit,
) {
    val dark = when (themePreference) {
        ThemePreference.DARK -> true
        ThemePreference.LIGHT -> false
        ThemePreference.SYSTEM -> isSystemInDarkTheme()
    }
    val colors = if (dark) DarkCrucibleColors else LightCrucibleColors
    val materialScheme = if (dark) {
        darkColorScheme(
            primary = colors.primary,
            onPrimary = colors.onPrimary,
            background = colors.bg,
            onBackground = colors.text,
            surface = colors.surface,
            onSurface = colors.text,
            surfaceVariant = colors.elevated,
            onSurfaceVariant = colors.textSecondary,
            outline = colors.border,
            error = colors.danger,
        )
    } else {
        lightColorScheme(
            primary = colors.primary,
            onPrimary = colors.onPrimary,
            background = colors.bg,
            onBackground = colors.text,
            surface = colors.surface,
            onSurface = colors.text,
            surfaceVariant = colors.elevated,
            onSurfaceVariant = colors.textSecondary,
            outline = colors.border,
            error = colors.danger,
        )
    }
    val materialType = Typography(
        headlineMedium = CrucibleType.h1,
        titleMedium = CrucibleType.h2,
        titleSmall = CrucibleType.h3,
        bodyMedium = CrucibleType.body,
        bodySmall = CrucibleType.small,
        labelMedium = CrucibleType.caption,
    )

    CompositionLocalProvider(LocalCrucibleColors provides colors) {
        MaterialTheme(
            colorScheme = materialScheme,
            typography = materialType,
            content = content,
        )
    }
}
