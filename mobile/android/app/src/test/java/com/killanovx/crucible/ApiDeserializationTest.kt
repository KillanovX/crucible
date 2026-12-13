package com.killanovx.crucible

import com.killanovx.crucible.data.crypto.E2eCrypto
import com.killanovx.crucible.data.model.CloudStatus
import com.killanovx.crucible.data.model.ConfigResponse
import com.killanovx.crucible.data.model.EstimateResponse
import com.killanovx.crucible.data.model.HistoryResponse
import com.killanovx.crucible.data.model.PromptItem
import com.killanovx.crucible.data.model.QuotaParser
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.StorageStats
import com.killanovx.crucible.data.model.SuiteDetail
import com.killanovx.crucible.data.model.TimelineResponse
import com.killanovx.crucible.data.model.UiPrefs
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Testes de desserialização contra payloads JSON reais emitidos pelo server.js do Crucible.
 * Garante que o crash de `$.instances[0].preview` (objeto vs string) e todas as demais rotas funcionem sem falhas.
 */
class ApiDeserializationTest {
    private val json = E2eCrypto.json

    @Test
    fun runDetail_withObjectPreviewAndFullFields_parsesCleanly() {
        val raw = """
            {
              "id": "2026-12-13_0509-crie-index.html-com-titulo-tes",
              "prompt": "Crie index.html com titulo teste",
              "rules": "# Benchmark workspace rules",
              "settings": {
                "permissions": "full",
                "timeoutMin": 2,
                "schedule": "parallel",
                "measureQuota": false,
                "repeats": 1,
                "maxParallel": 2
              },
              "createdAt": "2026-12-13T05:09:10.285Z",
              "instances": [
                {
                  "id": "fake-fake-1-default-pure",
                  "group": "fake-fake-1-default-pure",
                  "slot": 0,
                  "rep": 1,
                  "repTotal": 1,
                  "provider": "fake",
                  "providerLabel": "Fake CLI",
                  "model": "fake-1",
                  "modelLabel": "Fake 1",
                  "effort": "high",
                  "mode": "pure",
                  "skills": [],
                  "isolation": "strict",
                  "isolationVerified": true,
                  "leaks": [],
                  "cliVersion": "v22.23.5",
                  "status": "done",
                  "blindLabel": "Modelo A",
                  "blindOrder": 0,
                  "startedAt": "2026-12-13T05:09:10.312Z",
                  "endedAt": "2026-12-13T05:09:10.433Z",
                  "durationMs": 121,
                  "tokensIn": 220,
                  "tokensOut": 60,
                  "costEstimate": null,
                  "costUsd": 0.01,
                  "turns": 2,
                  "outputs": [
                    { "path": "index.html", "kind": "html", "size": 85 }
                  ],
                  "entry": "index.html",
                  "fileCount": 1,
                  "preview": { "kind": "html", "path": "index.html" },
                  "askedQuestion": false,
                  "toolStats": {
                    "calls": 1,
                    "errors": 0,
                    "toolMs": 0,
                    "firstWriteMs": 111,
                    "totalMs": 115
                  },
                  "verify": {
                    "status": "done",
                    "passed": 3,
                    "total": 4,
                    "checks": [
                      { "name": "Carrega sem erros", "pass": true },
                      { "name": "Botão CTA visível", "pass": false, "detail": "Fora da dobra" }
                    ]
                  }
                },
                {
                  "id": "legacy-preview-string",
                  "provider": "claude",
                  "model": "claude-sonnet-5-5",
                  "status": "done",
                  "preview": "app.html"
                },
                {
                  "id": "null-preview",
                  "provider": "codex",
                  "model": "gpt-6-astra",
                  "status": "running",
                  "preview": null
                }
              ],
              "workspaceBytes": 5402,
              "finishedAt": "2026-12-13T05:09:10.438Z"
            }
        """.trimIndent()

        val detail = json.decodeFromString<RunDetail>(raw)
        assertEquals(3, detail.instances.size)

        val first = detail.instances[0]
        assertEquals("index.html", first.previewPath())
        assertEquals("html", first.previewKind())
        assertEquals("index.html", first.primaryPreviewPath())
        assertEquals(1, first.toolStats?.calls)
        assertEquals(3, first.verify?.passed)
        assertEquals(4, first.verify?.total)
        assertEquals(2, first.verify?.checks?.size)

        val second = detail.instances[1]
        assertEquals("app.html", second.previewPath())
        assertEquals("app.html", second.primaryPreviewPath())

        val third = detail.instances[2]
        assertNull(third.previewPath())
        assertTrue(third.isActive())
    }

    @Test
    fun promptItem_readsPromptFieldFromLibrary() {
        val raw = """
            {
              "id": "01-pricing-card",
              "title": "Componente · Card de preço",
              "category": "Componente",
              "type": "web",
              "difficulty": "fácil",
              "prompt": "Build a single pricing card",
              "checklist": ["Item 1", "Item 2"],
              "verify": true
            }
        """.trimIndent()
        val item = json.decodeFromString<PromptItem>(raw)
        assertEquals("Build a single pricing card", item.effectivePrompt())
        assertTrue(item.verify)
        assertEquals(2, item.checklist.size)
    }

    @Test
    fun historyResponse_decodesObjectWrapperAndRowId() {
        val raw = """
            {
              "rows": [
                {
                  "runId": "r1",
                  "createdAt": "2026-12-13T05:09:10.508Z",
                  "prompt": "Build a pricing card",
                  "id": "fake-fake-1-default-pure",
                  "provider": "fake",
                  "providerLabel": "Fake CLI",
                  "model": "fake-1",
                  "modelLabel": "Fake 1",
                  "status": "done",
                  "durationMs": 135,
                  "tokensIn": 220,
                  "tokensOut": 60,
                  "costUsd": 0.01,
                  "promptTitle": "Componente · Card de preço",
                  "leaks": 0,
                  "toolCalls": 1
                }
              ],
              "runs": [{ "id": "r1", "count": 1 }]
            }
        """.trimIndent()
        val hist = json.decodeFromString<HistoryResponse>(raw)
        assertEquals(1, hist.rows.size)
        assertEquals("fake-fake-1-default-pure", hist.rows[0].effectiveInstanceId())
        assertEquals("Componente · Card de preço", hist.rows[0].displayRunName())
    }

    @Test
    fun timelineResponse_decodesServerEventsAndComputesModelMs() {
        val raw = """
            {
              "events": [
                { "ev": "turn-start", "turn": 0, "t": 1797138550318 },
                { "ev": "start", "id": "t1", "name": "Write", "cat": "escrita", "detail": "index.html", "turn": 0, "t": 1797138550429 },
                { "ev": "end", "id": "t1", "error": false, "turn": 0, "t": 1797138550439 },
                { "ev": "text", "detail": "Pronto.", "turn": 0, "t": 1797138550440 },
                { "ev": "turn-end", "code": 0, "turn": 0, "t": 1797138550445 }
              ],
              "summary": {
                "calls": 1,
                "errors": 0,
                "byCat": { "escrita": { "n": 1, "ms": 10 } },
                "toolMs": 10,
                "firstWriteMs": 111,
                "totalMs": 127
              }
            }
        """.trimIndent()
        val tl = json.decodeFromString<TimelineResponse>(raw)
        assertEquals(5, tl.events?.size)
        assertEquals("Write", tl.events?.get(1)?.name)
        assertEquals(117L, tl.summary?.effectiveModelMs())
    }

    @Test
    fun estimateResponse_decodesTotalCostAndClaudeFields() {
        val raw = """
            {
              "instances": [{ "provider": "claude", "cost": 0.14, "basis": "configuração", "n": 3 }],
              "totalCost": 0.14,
              "claudeCost": 0.14,
              "missing": 0,
              "hasClaude": true,
              "pp": 6.5,
              "current": 0.25,
              "resetsAt": 1797142150,
              "multiTurn": false
            }
        """.trimIndent()
        val est = json.decodeFromString<EstimateResponse>(raw)
        assertEquals(0.14, est.effectiveTotalCost() ?: 0.0, 0.0001)
        assertTrue(est.hasClaude)
        assertEquals(6.5, est.pp ?: 0.0, 0.001)
    }

    @Test
    fun suiteDetail_computesBoardWhenServerOmitsBoard() {
        val raw = """
            {
              "id": "s1",
              "name": "Suite Audit",
              "createdAt": "2026-12-13T05:09:10.505Z",
              "promptIds": ["01-pricing-card"],
              "runIds": ["r1"],
              "runs": [
                {
                  "id": "r1",
                  "title": "Card de preço",
                  "createdAt": "2026-12-13T05:09:10.508Z",
                  "finishedAt": "2026-12-13T05:09:10.671Z",
                  "held": false,
                  "instances": [
                    {
                      "id": "i1",
                      "group": "claude-sonnet",
                      "status": "done",
                      "provider": "claude",
                      "providerLabel": "Claude Code",
                      "model": "claude-sonnet-5-5",
                      "modelLabel": "Sonnet 5.5",
                      "costUsd": 0.12,
                      "durationMs": 4200,
                      "score": 9.0
                    }
                  ]
                }
              ]
            }
        """.trimIndent()
        val suite = json.decodeFromString<SuiteDetail>(raw)
        assertEquals(1, suite.runs.size)
        assertEquals("Card de preço", suite.runs[0].displayName())
        val board = suite.effectiveBoard()
        assertEquals(1, board.size)
        assertEquals("Sonnet 5.5", board[0].modelLabel)
        assertEquals(9.0, board[0].avgScore ?: 0.0, 0.01)
    }

    @Test
    fun quotaParser_parsesNestedClaudeCodexAndAntigravityWindows() {
        val rawQuota = """
            {
              "claude": {
                "provider": "claude",
                "at": "2026-12-13T05:09:10.658Z",
                "windows": {
                  "five_hour": { "utilization": 0.2, "resetsAt": 1797142150 },
                  "seven_day": { "utilization": 0.65, "resetsAt": 1797542150 }
                }
              },
              "codex": {
                "planType": "Plus",
                "windows": {
                  "codex.primary": { "utilization": 0.4, "windowMins": 300, "resetsAt": 1797142150 }
                }
              },
              "antigravity": {
                "pools": {
                  "gemini-5h": { "remaining_fraction": 0.85 },
                  "gemini-weekly": { "remaining_fraction": 0.5 }
                }
              }
            }
        """.trimIndent()
        val quotaObj = json.decodeFromString<JsonObject>(rawQuota)
        val cards = QuotaParser.parseProviderCards(quotaObj)
        assertEquals(3, cards.size)

        val claude = cards.first { it.providerKey == "claude" }
        assertEquals(0.8, claude.remainingOuter ?: 0.0, 0.001)
        assertEquals(0.35, claude.remainingInner ?: 0.0, 0.001)
        assertEquals(2, claude.windows.size)

        val agy = cards.first { it.providerKey == "antigravity" }
        assertEquals(0.85, agy.remainingOuter ?: 0.0, 0.001)

        val codex = cards.first { it.providerKey == "codex" }
        assertEquals(0.6, codex.remainingOuter ?: 0.0, 0.001)
        assertEquals("Plano Plus", codex.footer)
    }

    @Test
    fun settingsStorageCloudAndConfigSync_decodeCleanly() {
        val cfgRaw = """
            {
              "providers": {},
              "availability": {},
              "pricing": { "sync": { "syncedAt": "2026-12-13T05:09:10.482Z", "source": "openrouter", "count": 854 } },
              "settings": {
                "mm.prefs": {
                  "previewRealtime": false,
                  "previewHover": true,
                  "runningGlyphAnim": false,
                  "showExperimental": true,
                  "blindHideTime": true,
                  "blindHideTokens": true,
                  "blindHideActivity": false,
                  "blindHideInspect": true
                }
              }
            }
        """.trimIndent()
        val cfg = json.decodeFromString<ConfigResponse>(cfgRaw)
        assertEquals(854, cfg.pricing?.sync?.count)
        val prefs = UiPrefs.fromSettingsMap(cfg.settings)
        assertFalse(prefs.previewRealtime)
        assertTrue(prefs.previewHover)
        assertTrue(prefs.showExperimental)
        assertTrue(prefs.blindHideInspect)

        val storage = json.decodeFromString<StorageStats>(
            """{"dataDir":"C:\\Crucible","sizes":{"db":1024,"workspaces":2048,"logs":512,"total":3584},"counts":{"runs":5,"purgedRuns":1}}"""
        )
        assertEquals(3584L, storage.sizes.total)
        assertEquals(5, storage.counts.runs)

        val cloud = json.decodeFromString<CloudStatus>(
            """{"hasToken":true,"accountName":"Flavio","projectName":"crucible-shares","configured":true,"baseUrl":"https://crucible-shares.pages.dev"}"""
        )
        assertNotNull(cloud.baseUrl)
        assertTrue(cloud.configured)
    }
}
