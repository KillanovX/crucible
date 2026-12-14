package com.killanovx.crucible.util

import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * Formatação oficial do Crucible (espelho fiel de public/format.js):
 * vírgula decimal (1,24M · $2,91 · 4m12s · 41%), arredondando o total antes de separar unidades.
 */
object Formatters {
    private val MONTHS = arrayOf("jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez")
    private fun dec(s: String): String = s.replace('.', ',')
    private fun pad2(n: Int): String = n.toString().padStart(2, '0')
    private fun fmtFixed(v: Double, places: Int): String = String.format(Locale.US, "%.${places}f", v)

    fun fmtDate(iso: String?): String {
        if (iso.isNullOrBlank()) return "—"
        return try {
            val zdt = ZonedDateTime.ofInstant(Instant.parse(iso), ZoneId.systemDefault())
            "${zdt.dayOfMonth} ${MONTHS[zdt.monthValue - 1]} ${zdt.year}"
        } catch (_: Exception) {
            iso.take(10)
        }
    }

    fun fmtDateTime(iso: String?): String {
        if (iso.isNullOrBlank()) return "—"
        return try {
            val zdt = ZonedDateTime.ofInstant(Instant.parse(iso), ZoneId.systemDefault())
            "${zdt.dayOfMonth} ${MONTHS[zdt.monthValue - 1]} ${zdt.year}, ${pad2(zdt.hour)}:${pad2(zdt.minute)}"
        } catch (_: Exception) {
            iso
        }
    }

    fun fmtDur(ms: Long?): String {
        if (ms == null) return "—"
        val s = (ms / 1000.0).roundToLong().toInt()
        return if (s < 60) "${s}s" else "${s / 60}m${pad2(s % 60)}s"
    }

    fun fmtElapsed(ms: Long): String {
        val t = (max(0L, ms) / 100.0).roundToLong().toInt()
        if (t < 600) return "${dec(fmtFixed(t / 10.0, 1))}s"
        val m = t / 600
        val r = t % 600
        return "${m}m ${pad2(r / 10)},${r % 10}s"
    }

    fun fmtClock(ms: Long): String {
        val s = max(0L, (ms / 1000.0).roundToLong()).toInt()
        return "${s / 60}:${pad2(s % 60)}"
    }

    fun fmtTok(n: Long?): String {
        if (n == null) return "—"
        val k = (n / 100.0).roundToLong() / 10.0
        if (n >= 999_950L || k >= 1000.0) return "${dec(fmtFixed(n / 1e6, 2))}M"
        if (n >= 1000L) return "${dec(fmtFixed(k, 1))}k"
        return n.toString()
    }

    fun fmtUsd(v: Double?): String {
        if (v == null) return "—"
        val f4 = fmtFixed(v, 4).toDouble()
        if (f4 < 0.01) return "$${dec(fmtFixed(v, 4))}"
        val f3 = fmtFixed(v, 3).toDouble()
        if (f3 < 1.0) return "$${dec(fmtFixed(v, 3))}"
        return "$${dec(fmtFixed(v, 2))}"
    }

    fun fmtPct(u: Double?): String {
        if (u == null) return "—"
        return "${(u * 100.0).roundToInt()}%"
    }

    fun fmtScore(x: Double?): String {
        if (x == null) return "—"
        return dec(fmtFixed(x, 1))
    }

    fun fmtReset(epochSec: Long?, nowMs: Long = System.currentTimeMillis()): String {
        if (epochSec == null || epochSec <= 0L) return ""
        val diff = epochSec * 1000L - nowMs
        if (diff <= 0L) return "Janela reiniciada"
        val totalMin = max(1, (diff / 60_000.0).roundToInt())
        val h = totalMin / 60
        val m = totalMin % 60
        return if (h >= 24) "Reinicia em ${h / 24}d ${h % 24}h" else "Reinicia em ${h}h${pad2(m)}"
    }

    fun fmtBytes(bytes: Long): String {
        if (bytes < 1024L) return "$bytes B"
        val units = listOf(
            Triple("KB", 1024.0, 1),
            Triple("MB", 1024.0 * 1024.0, 1),
            Triple("GB", 1024.0 * 1024.0 * 1024.0, 2),
        )
        for (i in units.indices) {
            val (u, size, places) = units[i]
            val v = fmtFixed(bytes / size, places).toDouble()
            if (i == units.lastIndex || v < 1024.0) return "${dec(fmtFixed(v, places))} $u"
        }
        return "$bytes B"
    }

    fun statusLabel(status: String?): String = when (status) {
        "queued" -> "Na fila"
        "running" -> "Rodando"
        "done" -> "Concluída"
        "error" -> "Erro"
        "timeout" -> "Tempo esgotado"
        "cancelled" -> "Cancelada"
        "interrupted" -> "Interrompida"
        else -> status ?: "—"
    }

    fun modeLabel(mode: String?): String = when (mode) {
        "pure" -> "Só o modelo"
        "skills" -> "Com skills"
        "full" -> "Livre"
        else -> mode ?: "—"
    }

    fun codexWindowLabel(mins: Int?): String {
        if (mins == null || mins <= 0) return "Janela"
        if (mins % 1440 == 0) return "${mins / 1440} ${if (mins == 1440) "dia" else "dias"}"
        if (mins % 60 == 0) return "${mins / 60} ${if (mins == 60) "hora" else "horas"}"
        return "$mins min"
    }

    fun blindLetter(index: Int): String {
        var n = index
        val sb = StringBuilder()
        do {
            sb.insert(0, ('A'.code + (n % 26)).toChar())
            n = floor(n / 26.0).toInt() - 1
        } while (n >= 0)
        return "Modelo $sb"
    }

    fun quotaDisplayFraction(remFrac: Double?, mode: String): Double? {
        if (remFrac == null || !remFrac.isFinite()) return null
        val clamped = remFrac.coerceIn(0.0, 1.0)
        return if (mode == "used") 1.0 - clamped else clamped
    }

    fun fmtQuotaLabel(remFrac: Double?, mode: String): String {
        val disp = quotaDisplayFraction(remFrac, mode) ?: return "—"
        val pct = (disp * 100.0).roundToInt()
        return if (mode == "used") "${pct}% usada" else "${pct}% livre"
    }
}
