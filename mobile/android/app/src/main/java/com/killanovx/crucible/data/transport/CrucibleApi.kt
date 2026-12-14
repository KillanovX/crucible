package com.killanovx.crucible.data.transport

import com.killanovx.crucible.data.crypto.E2eCrypto
import com.killanovx.crucible.data.model.ArenaGlobalResponse
import com.killanovx.crucible.data.model.ArenaStateResponse
import com.killanovx.crucible.data.model.ArenaVoteRequest
import com.killanovx.crucible.data.model.CloudStatus
import com.killanovx.crucible.data.model.ConfigResponse
import com.killanovx.crucible.data.model.CreatePresetRequest
import com.killanovx.crucible.data.model.CreateRunRequest
import com.killanovx.crucible.data.model.CreateSuiteRequest
import com.killanovx.crucible.data.model.DiffFileResponse
import com.killanovx.crucible.data.model.DiffManifestResponse
import com.killanovx.crucible.data.model.EstimateResponse
import com.killanovx.crucible.data.model.FileEntry
import com.killanovx.crucible.data.model.FoldersResponse
import com.killanovx.crucible.data.model.GitDiffResponse
import com.killanovx.crucible.data.model.HistoryResponse
import com.killanovx.crucible.data.model.HistoryRow
import com.killanovx.crucible.data.model.PresetInfo
import com.killanovx.crucible.data.model.PresetsResponse
import com.killanovx.crucible.data.model.PricingSyncResponse
import com.killanovx.crucible.data.model.PromptItem
import com.killanovx.crucible.data.model.QuickRunPresetRequest
import com.killanovx.crucible.data.model.QuickRunPresetResponse
import com.killanovx.crucible.data.model.RateRequest
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunSummary
import com.killanovx.crucible.data.model.SearchResponse
import com.killanovx.crucible.data.model.ShareInfo
import com.killanovx.crucible.data.model.ShareRequest
import com.killanovx.crucible.data.model.ShareVotesResponse
import com.killanovx.crucible.data.model.StorageStats
import com.killanovx.crucible.data.model.SuiteDetail
import com.killanovx.crucible.data.model.SuiteSummary
import com.killanovx.crucible.data.model.TagsResponse
import com.killanovx.crucible.data.model.TagsUpdateResponse
import com.killanovx.crucible.data.model.TimelineResponse
import com.killanovx.crucible.data.model.UiPrefs
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.net.URLEncoder

class ApiException(val status: Int, override val message: String) : Exception(message)

/**
 * Cliente REST tipado do Crucible sobre o CrucibleTransport (funciona igual no Wi-Fi local e no 5G via Relay E2E).
 */
class CrucibleApi(private val transport: CrucibleTransport) {
    private val json = E2eCrypto.json

    private fun enc(seg: String): String = URLEncoder.encode(seg, "UTF-8").replace("+", "%20")

    private suspend inline fun <reified T> getJson(path: String): T {
        val resp = transport.request("GET", path)
        checkOk(resp)
        return json.decodeFromString(resp.bodyUtf8())
    }

    private suspend inline fun <reified Req, reified Res> postJson(path: String, body: Req): Res {
        val resp = transport.request("POST", path, json.encodeToString(body))
        checkOk(resp)
        return json.decodeFromString(resp.bodyUtf8())
    }

    private suspend fun postRaw(path: String, jsonBody: String = "{}"): TransportResponse {
        val resp = transport.request("POST", path, jsonBody)
        checkOk(resp)
        return resp
    }

    private suspend fun putRaw(path: String, jsonBody: String = "{}"): TransportResponse {
        val resp = transport.request("PUT", path, jsonBody)
        checkOk(resp)
        return resp
    }

    private suspend fun patchRaw(path: String, jsonBody: String): TransportResponse {
        val resp = transport.request("PATCH", path, jsonBody)
        checkOk(resp)
        return resp
    }

    private suspend fun deleteRaw(path: String): TransportResponse {
        val resp = transport.request("DELETE", path, "{}")
        checkOk(resp)
        return resp
    }

    private fun checkOk(resp: TransportResponse) {
        if (resp.status in 200..299) return
        val errMsg = try {
            val obj = json.parseToJsonElement(resp.bodyUtf8()).jsonObject
            obj["error"]?.jsonPrimitive?.contentOrNull
        } catch (_: Exception) {
            null
        }
        throw ApiException(resp.status, errMsg ?: "O servidor respondeu HTTP ${resp.status}.")
    }

    suspend fun getConfig(): ConfigResponse = getJson("/api/config")
    suspend fun getPrompts(): List<PromptItem> = getJson("/api/prompts")
    suspend fun getQuota(): JsonObject = getJson("/api/quota")
    suspend fun getRuns(): List<RunSummary> = getJson("/api/runs")
    suspend fun getRun(runId: String): RunDetail = getJson("/api/runs/${enc(runId)}")
    suspend fun getSuites(): List<SuiteSummary> = getJson("/api/suites")
    suspend fun getSuite(suiteId: String): SuiteDetail = getJson("/api/suites/${enc(suiteId)}")
    suspend fun getFolders(): FoldersResponse = getJson("/api/folders")
    suspend fun getStorage(): StorageStats = getJson("/api/storage")
    suspend fun getCloudStatus(): CloudStatus = getJson("/api/cloud/status")
    suspend fun getSettings(): Map<String, JsonElement> = getJson("/api/settings")

    /**
     * GET /api/history retorna `{"rows": [...], "runs": [...]}` (aceita também array direto por segurança).
     */
    suspend fun getHistory(): HistoryResponse {
        val resp = transport.request("GET", "/api/history")
        checkOk(resp)
        val el = json.parseToJsonElement(resp.bodyUtf8())
        return when (el) {
            is JsonArray -> HistoryResponse(rows = json.decodeFromJsonElement<List<HistoryRow>>(el))
            else -> json.decodeFromJsonElement<HistoryResponse>(el)
        }
    }

    suspend fun patchUiPrefs(prefs: UiPrefs) {
        val body = JsonObject(mapOf("mm.prefs" to prefs.toJsonObject())).toString()
        patchRaw("/api/settings", body)
    }

    suspend fun syncPricing(): PricingSyncResponse {
        val resp = postRaw("/api/pricing/sync")
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun getLog(runId: String, instId: String): String {
        val resp = transport.request("GET", "/api/runs/${enc(runId)}/${enc(instId)}/log")
        checkOk(resp)
        return resp.bodyUtf8()
    }

    suspend fun getTimeline(runId: String, instId: String): TimelineResponse =
        getJson("/api/runs/${enc(runId)}/${enc(instId)}/timeline")

    suspend fun getFiles(runId: String, instId: String): List<FileEntry> =
        getJson("/api/runs/${enc(runId)}/${enc(instId)}/files")

    suspend fun fetchRunFile(runId: String, instId: String, relativePath: String): TransportResponse {
        val clean = relativePath.trimStart('/').split('/').joinToString("/") { enc(it) }
        return transport.request("GET", "/runs/${enc(runId)}/${enc(instId)}/$clean")
    }

    suspend fun estimate(req: CreateRunRequest): EstimateResponse = postJson("/api/estimate", req)
    suspend fun createRun(req: CreateRunRequest): RunDetail = postJson("/api/runs", req)
    suspend fun createSuite(req: CreateSuiteRequest): SuiteDetail = postJson("/api/suites", req)

    suspend fun renameRun(runId: String, name: String) {
        postRaw("/api/runs/${enc(runId)}/rename", JsonObject(mapOf("name" to JsonPrimitive(name))).toString())
    }

    suspend fun resumeRun(runId: String, ignoreBudget: Boolean = false) {
        if (ignoreBudget) postRaw("/api/runs/${enc(runId)}/resume", """{"ignoreBudget":true}""")
        else postRaw("/api/runs/${enc(runId)}/resume")
    }

    suspend fun purgeRunWorkspace(runId: String) {
        postRaw("/api/runs/${enc(runId)}/purge-workspace")
    }

    suspend fun deleteRun(runId: String) {
        deleteRaw("/api/runs/${enc(runId)}")
    }

    suspend fun shareRun(runId: String, req: ShareRequest): ShareInfo =
        postJson("/api/runs/${enc(runId)}/share", req)

    suspend fun cancelInstance(runId: String, instId: String) {
        postRaw("/api/runs/${enc(runId)}/${enc(instId)}/cancel")
    }

    suspend fun retryInstance(runId: String, instId: String) {
        postRaw("/api/runs/${enc(runId)}/${enc(instId)}/retry")
    }

    suspend fun rerunInstance(runId: String, instId: String) {
        postRaw("/api/runs/${enc(runId)}/${enc(instId)}/rerun")
    }

    suspend fun verifyInstance(runId: String, instId: String) {
        postRaw("/api/runs/${enc(runId)}/${enc(instId)}/verify")
    }

    suspend fun rateInstance(runId: String, instId: String, req: RateRequest) {
        postRaw("/api/runs/${enc(runId)}/${enc(instId)}/rate", json.encodeToString(req))
    }

    suspend fun cancelSuite(suiteId: String) {
        postRaw("/api/suites/${enc(suiteId)}/cancel")
    }

    suspend fun resumeSuite(suiteId: String, ignoreBudget: Boolean = false) {
        if (ignoreBudget) postRaw("/api/suites/${enc(suiteId)}/resume", """{"ignoreBudget":true}""")
        else postRaw("/api/suites/${enc(suiteId)}/resume")
    }

    suspend fun renameSuite(suiteId: String, name: String) {
        postRaw("/api/suites/${enc(suiteId)}/rename", JsonObject(mapOf("name" to JsonPrimitive(name))).toString())
    }

    suspend fun deleteSuite(suiteId: String) {
        deleteRaw("/api/suites/${enc(suiteId)}")
    }

    suspend fun recheckProviders() {
        postRaw("/api/providers/recheck")
    }

    suspend fun getTags(): TagsResponse = getJson("/api/tags")

    suspend fun setRunTags(runId: String, tags: List<String>): TagsUpdateResponse {
        val body = JsonObject(mapOf("tags" to kotlinx.serialization.json.JsonArray(tags.map { JsonPrimitive(it) })))
        val resp = postRaw("/api/runs/${enc(runId)}/tags", body.toString())
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun setSuiteTags(suiteId: String, tags: List<String>): TagsUpdateResponse {
        val body = JsonObject(mapOf("tags" to kotlinx.serialization.json.JsonArray(tags.map { JsonPrimitive(it) })))
        val resp = postRaw("/api/suites/${enc(suiteId)}/tags", body.toString())
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun search(
        q: String = "",
        tag: String = "",
        status: String = "",
        winner: String = "",
        onlyErrors: Boolean = false,
    ): SearchResponse {
        val params = buildList {
            if (q.isNotBlank()) add("q=${enc(q)}")
            if (tag.isNotBlank()) add("tag=${enc(tag)}")
            if (status.isNotBlank()) add("status=${enc(status)}")
            if (winner.isNotBlank()) add("winner=${enc(winner)}")
            if (onlyErrors) add("onlyErrors=1")
        }.joinToString("&")
        val path = if (params.isEmpty()) "/api/search" else "/api/search?$params"
        return getJson(path)
    }

    suspend fun ackAlert(alertId: String) {
        postRaw("/api/alerts/${enc(alertId)}/ack")
    }

    suspend fun getRunArena(runId: String): ArenaStateResponse =
        getJson("/api/runs/${enc(runId)}/arena")

    suspend fun submitArenaVote(runId: String, req: ArenaVoteRequest): ArenaStateResponse =
        postJson("/api/runs/${enc(runId)}/arena/vote", req)

    suspend fun deleteArenaVote(runId: String, voteId: String): ArenaStateResponse {
        val resp = deleteRaw("/api/runs/${enc(runId)}/arena/votes/${enc(voteId)}")
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun getArenaLeaderboard(
        provider: String = "",
        category: String = "",
        period: String = "",
        tag: String = "",
    ): ArenaGlobalResponse {
        val params = buildList {
            if (provider.isNotBlank()) add("provider=${enc(provider)}")
            if (category.isNotBlank()) add("category=${enc(category)}")
            if (period.isNotBlank()) add("period=${enc(period)}")
            if (tag.isNotBlank()) add("tag=${enc(tag)}")
        }.joinToString("&")
        val path = if (params.isEmpty()) "/api/arena/leaderboard" else "/api/arena/leaderboard?$params"
        return getJson(path)
    }

    suspend fun listGitRepos(): com.killanovx.crucible.data.model.GitReposResponse =
        getJson("/api/git/repos")

    suspend fun listSchedules(): com.killanovx.crucible.data.model.SchedulesResponse =
        getJson("/api/schedules")

    suspend fun createSchedule(req: com.killanovx.crucible.data.model.CreateScheduleRequest): com.killanovx.crucible.data.model.ScheduledJob =
        postJson("/api/schedules", req)

    suspend fun pauseSchedule(id: String): com.killanovx.crucible.data.model.ScheduledJob {
        val resp = postRaw("/api/schedules/${enc(id)}/pause")
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun resumeSchedule(id: String): com.killanovx.crucible.data.model.ScheduledJob {
        val resp = postRaw("/api/schedules/${enc(id)}/resume")
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun runScheduleNow(id: String): com.killanovx.crucible.data.model.ScheduledJob {
        val resp = postRaw("/api/schedules/${enc(id)}/run-now")
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun cancelSchedule(id: String): com.killanovx.crucible.data.model.ScheduledJob {
        val resp = postRaw("/api/schedules/${enc(id)}/cancel")
        return json.decodeFromString(resp.bodyUtf8())
    }

    suspend fun deleteSchedule(id: String) {
        deleteRaw("/api/schedules/${enc(id)}")
    }

    // ---------------- ONDA 5: PRESETS, DIFF, RELATÓRIO E SHARES ----------------

    suspend fun listPresets(): PresetsResponse = getJson("/api/presets")

    suspend fun createPreset(req: CreatePresetRequest): PresetInfo = postJson("/api/presets", req)

    suspend fun deletePreset(presetId: String) {
        deleteRaw("/api/presets/${enc(presetId)}")
    }

    suspend fun quickRunPreset(presetId: String, req: QuickRunPresetRequest): QuickRunPresetResponse =
        postJson("/api/presets/${enc(presetId)}/quick-run", req)

    suspend fun getRunDiffManifest(
        runId: String,
        a: String,
        b: String,
        onlyChanged: Boolean = false,
    ): DiffManifestResponse {
        val onlyParam = if (onlyChanged) "&onlyChanged=1" else ""
        return getJson("/api/runs/${enc(runId)}/diff?a=${enc(a)}&b=${enc(b)}$onlyParam")
    }

    suspend fun getRunDiffFile(
        runId: String,
        a: String,
        b: String,
        file: String,
    ): DiffFileResponse =
        getJson("/api/runs/${enc(runId)}/diff?a=${enc(a)}&b=${enc(b)}&file=${enc(file)}")

    suspend fun getGitDiff(runId: String, instId: String): GitDiffResponse =
        getJson("/api/runs/${enc(runId)}/${enc(instId)}/git-diff")

    suspend fun getReportMarkdown(runId: String, blind: Boolean): String {
        val resp = transport.request("GET", "/api/runs/${enc(runId)}/report?format=md&blind=${if (blind) 1 else 0}")
        checkOk(resp)
        return resp.bodyUtf8()
    }

    suspend fun getShareVotes(runId: String, shareId: String): ShareVotesResponse =
        getJson("/api/runs/${enc(runId)}/shares/${enc(shareId)}/votes")

    suspend fun revokeShare(runId: String, shareId: String): ShareInfo {
        val resp = postRaw("/api/runs/${enc(runId)}/shares/${enc(shareId)}/revoke")
        return json.decodeFromString(resp.bodyUtf8())
    }
}
