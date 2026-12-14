package com.killanovx.crucible

import com.killanovx.crucible.util.Formatters
import org.junit.Assert.assertEquals
import org.junit.Test

class FormattersTest {
    @Test
    fun matchesCrucibleDecimalCommaAndRoundingRules() {
        // Arredonda o total antes de separar unidades (sem "1m60s")
        assertEquals("1m00s", Formatters.fmtDur(59_600L))
        assertEquals("2m00s", Formatters.fmtDur(119_600L))
        assertEquals("4m12s", Formatters.fmtDur(252_000L))
        assertEquals("—", Formatters.fmtDur(null))

        // Tokens: 999,96k vira 1,00M
        assertEquals("1,00M", Formatters.fmtTok(999_960L))
        assertEquals("1,24M", Formatters.fmtTok(1_240_000L))
        assertEquals("63,3k", Formatters.fmtTok(63_300L))
        assertEquals("512", Formatters.fmtTok(512L))

        // Dólares com vírgula decimal
        assertEquals("$0,0045", Formatters.fmtUsd(0.0045))
        assertEquals("$0,125", Formatters.fmtUsd(0.125))
        assertEquals("$1,00", Formatters.fmtUsd(0.9996))
        assertEquals("$2,91", Formatters.fmtUsd(2.91))

        // Bytes e porcentagem
        assertEquals("1,0 MB", Formatters.fmtBytes(1_048_570L))
        assertEquals("41%", Formatters.fmtPct(0.41))
        assertEquals("Modelo A", Formatters.blindLetter(0))
        assertEquals("Modelo AA", Formatters.blindLetter(26))

        // Modo de exibição de cota (% livre vs % usada)
        assertEquals("75% livre", Formatters.fmtQuotaLabel(0.75, "free"))
        assertEquals("25% usada", Formatters.fmtQuotaLabel(0.75, "used"))
        assertEquals("74% usada", Formatters.fmtQuotaLabel(0.256, "used"))
        assertEquals("—", Formatters.fmtQuotaLabel(null, "used"))
        assertEquals(0.75, Formatters.quotaDisplayFraction(0.75, "free") ?: -1.0, 1e-6)
        assertEquals(0.25, Formatters.quotaDisplayFraction(0.75, "used") ?: -1.0, 1e-6)
    }
}
