package com.killanovx.crucible.data.transport

import com.killanovx.crucible.data.crypto.E2eCrypto
import com.killanovx.crucible.data.model.CloudStatus
import com.killanovx.crucible.data.model.ConfigResponse
import com.killanovx.crucible.data.model.CreateRunRequest
import com.killanovx.crucible.data.model.CreateSuiteRequest
import com.killanovx.crucible.data.model.EstimateResponse
import com.killanovx.crucible.data.model.FileEntry
import com.killanovx.crucible.data.model.FoldersResponse
import com.killanovx.crucible.data.model.HistoryResponse
import com.killanovx.crucible.data.model.HistoryRow
import com.killanovx.crucible.data.model.PricingSyncResponse
import com.killanovx.crucible.data.model.PromptItem
import com.killanovx.crucible.data.model.RateRequest
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunSummary
import com.killanovx.crucible.data.model.ShareInfo
import com.killanovx.crucible.data.model.ShareRequest
import com.killanovx.crucible.data.model.StorageStats
import com.killanovx.crucible.data.model.SuiteDetail
import com.killanovx.crucible.data.model.SuiteSummary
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

    suspend fun resumeRun(runId: String) {
        postRaw("/api/runs/${enc(runId)}/resume")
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

    suspend fun resumeSuite(suiteId: String) {
        postRaw("/api/suites/${enc(suiteId)}/resume")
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
}
