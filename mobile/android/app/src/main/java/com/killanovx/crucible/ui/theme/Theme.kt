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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.killanovx.crucible.data.model.ThemePreference

/**
 * Tokens exatos do DNA de Design v1.3 do Crucible ("Monocromo" — design/DNA.md).
 */
@Immutable
data class CrucibleColors(
    val bg: Color,
    val surface: Color,
    val elevated: Color,
    val border: Color,
    val borderStrong: Color,
    val text: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val primary: Color,
    val onPrimary: Color,
    val primarySubtle: Color,
    val field: Color,
    val fieldHover: Color,
    val success: Color,
    val warning: Color,
    val danger: Color,
    val isDark: Boolean,
)

val LightCrucibleColors = CrucibleColors(
    bg = Color(0xFFFFFFFF),
    surface = Color(0xFFFFFFFF),
    elevated = Color(0xFFF7F7F7),
    border = Color(0xFFE6E6E6),
    borderStrong = Color(0xFF8C8C8C),
    text = Color(0xFF111111),
    textSecondary = Color(0xFF474747),
    textMuted = Color(0xFF6B6B6B),
    primary = Color(0xFF111111),
    onPrimary = Color(0xFFFFFFFF),
    primarySubtle = Color(0xFFF2F2F2),
    field = Color(0xFFF2F2F2),
    fieldHover = Color(0xFFEDEDED),
    success = Color(0xFF17784C),
    warning = Color(0xFF8C5E00),
    danger = Color(0xFFCA2A30),
    isDark = false,
)

val DarkCrucibleColors = CrucibleColors(
    bg = Color(0xFF0A0A0A),
    surface = Color(0xFF0F0F0F),
    elevated = Color(0xFF171717),
    border = Color(0xFF262626),
    borderStrong = Color(0xFF666666),
    text = Color(0xFFEDEDED),
    textSecondary = Color(0xFFA3A3A3),
    textMuted = Color(0xFF858585),
    primary = Color(0xFFEDEDED),
    onPrimary = Color(0xFF0A0A0A),
    primarySubtle = Color(0xFF1C1C1C),
    field = Color(0xFF1A1A1A),
    fieldHover = Color(0xFF1E1E1E),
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
    val rSm = 4.dp
    val rMd = 8.dp
    val rLg = 12.dp
    val controlH = 40.dp
}

object CrucibleType {
    val mono = FontFamily.Monospace
    val sans = FontFamily.SansSerif

    val h1 = TextStyle(fontFamily = sans, fontSize = 24.sp, lineHeight = 32.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.48).sp)
    val h2 = TextStyle(fontFamily = sans, fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.16).sp)
    val h3 = TextStyle(fontFamily = sans, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
    val body = TextStyle(fontFamily = sans, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal)
    val small = TextStyle(fontFamily = sans, fontSize = 13.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal)
    val caption = TextStyle(fontFamily = sans, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium)
    val metricValue = TextStyle(fontFamily = mono, fontSize = 24.sp, lineHeight = 32.sp, fontWeight = FontWeight.Medium, fontFeatureSettings = "tnum")
    val numBody = TextStyle(fontFamily = mono, fontSize = 13.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal, fontFeatureSettings = "tnum")
    val numCaption = TextStyle(fontFamily = mono, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal, fontFeatureSettings = "tnum")
    val code = TextStyle(fontFamily = mono, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal)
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
