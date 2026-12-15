package com.killanovx.crucible.data.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

// ---------------- PAREAMENTO E HOSTS ----------------

@Serializable
data class PairingPayload(
    val v: Int = 1,
    val hostId: String,
    val hostName: String = "Meu PC",
    val platform: String = "win32",
    val offerId: String,
    val offerSecret: String,
    val e2eKey: String,
    val lan: List<String> = emptyList(),
    val relay: String = "",
)

@Serializable
data class PairCredentials(
    val deviceId: String,
    val deviceToken: String,
    val relayToken: String,
    val hostId: String,
    val hostName: String = "Meu PC",
    val platform: String = "win32",
    val lanUrls: List<String> = emptyList(),
    val relayUrl: String = "",
)

@Serializable
data class HostProfile(
    val hostId: String,
    val hostName: String,
    val platform: String = "win32",
    val deviceId: String,
    val deviceToken: String,
    val relayToken: String,
    val e2eKeyB64: String,
    val lanUrls: List<String> = emptyList(),
    val relayUrl: String = "",
    val pairedAt: String = "",
)

enum class TransportPreference(val id: String, val label: String) {
    AUTO("auto", "Automático (Wi-Fi local > Relay 5G)"),
    LAN_ONLY("lan", "Somente Wi-Fi local / Tailscale"),
    RELAY_ONLY("relay", "Forçar Relay (5G)"),
}

enum class ThemePreference(val id: String, val label: String) {
    SYSTEM("system", "Sistema"),
    LIGHT("light", "Claro"),
    DARK("dark", "Escuro"),
}

enum class ConnectionMode {
    DISCONNECTED,
    CONNECTING,
    LAN,
    RELAY,
    HOST_OFFLINE,
    REVOKED,
    ERROR,
}

data class ConnectionState(
    val mode: ConnectionMode = ConnectionMode.DISCONNECTED,
    val hostName: String = "",
    val activeEndpoint: String = "",
    val latencyMs: Long? = null,
    val error: String? = null,
) {
    val isConnected: Boolean get() = mode == ConnectionMode.LAN || mode == ConnectionMode.RELAY

    fun summaryText(): String = when (mode) {
        ConnectionMode.LAN -> "Conectado · Wi-Fi local${latencyMs?.let { " (${it}ms)" } ?: ""}"
        ConnectionMode.RELAY -> "Conectado · Relay 5G${latencyMs?.let { " (${it}ms)" } ?: ""}"
        ConnectionMode.CONNECTING -> "Conectando ao PC…"
        ConnectionMode.HOST_OFFLINE -> "PC offline no relay"
        ConnectionMode.REVOKED -> "Acesso revogado no PC"
        ConnectionMode.ERROR -> error ?: "Sem conexão"
        ConnectionMode.DISCONNECTED -> "Desconectado"
    }
}

// ---------------- PREFERÊNCIAS SINCRONIZADAS (mm.prefs) ----------------

@Serializable
data class UiPrefs(
    val previewRealtime: Boolean = true,
    val previewHover: Boolean = false,
    val runningGlyphAnim: Boolean = true,
    val showExperimental: Boolean = false,
    val blindHideTime: Boolean = false,
    val blindHideTokens: Boolean = false,
    val blindHideActivity: Boolean = false,
    val blindHideInspect: Boolean = false,
    val quotaDisplayMode: String = "free",
) {
    fun toJsonObject(): JsonObject = JsonObject(
        mapOf(
            "previewRealtime" to JsonPrimitive(previewRealtime),
            "previewHover" to JsonPrimitive(previewHover),
            "runningGlyphAnim" to JsonPrimitive(runningGlyphAnim),
            "showExperimental" to JsonPrimitive(showExperimental),
            "blindHideTime" to JsonPrimitive(blindHideTime),
            "blindHideTokens" to JsonPrimitive(blindHideTokens),
            "blindHideActivity" to JsonPrimitive(blindHideActivity),
            "blindHideInspect" to JsonPrimitive(blindHideInspect),
            "quotaDisplayMode" to JsonPrimitive(if (quotaDisplayMode == "used") "used" else "free"),
        )
    )

    companion object {
        fun fromSettingsMap(settings: Map<String, JsonElement>): UiPrefs {
            val obj = runCatching { settings["mm.prefs"]?.jsonObject }.getOrNull() ?: return UiPrefs()
            val modeRaw = runCatching { obj["quotaDisplayMode"]?.jsonPrimitive?.contentOrNull }.getOrNull()
            return UiPrefs(
                previewRealtime = obj["previewRealtime"]?.jsonPrimitive?.booleanOrNull ?: true,
                previewHover = obj["previewHover"]?.jsonPrimitive?.booleanOrNull ?: false,
                runningGlyphAnim = obj["runningGlyphAnim"]?.jsonPrimitive?.booleanOrNull ?: true,
                showExperimental = obj["showExperimental"]?.jsonPrimitive?.booleanOrNull ?: false,
                blindHideTime = obj["blindHideTime"]?.jsonPrimitive?.booleanOrNull ?: false,
                blindHideTokens = obj["blindHideTokens"]?.jsonPrimitive?.booleanOrNull ?: false,
                blindHideActivity = obj["blindHideActivity"]?.jsonPrimitive?.booleanOrNull ?: false,
                blindHideInspect = obj["blindHideInspect"]?.jsonPrimitive?.booleanOrNull ?: false,
                quotaDisplayMode = if (modeRaw == "used") "used" else "free",
            )
        }
    }
}

// ---------------- CONFIGURAÇÃO, PROVIDERS, STORAGE E CLOUD ----------------

@Serializable
data class ProviderModel(
    val id: String,
    val label: String = "",
    val efforts: List<String>? = null,
    val effortInModel: Boolean? = null,
) {
    fun displayLabel(): String = com.killanovx.crucible.util.Formatters.formatModelDisplayLabel(label, id)
}

@Serializable
data class ProviderInfo(
    val label: String = "",
    val command: String = "",
    val experimental: Boolean = false,
    val billing: String? = null,
    val note: String? = null,
    val effortInModel: Boolean = false,
    val models: List<ProviderModel> = emptyList(),
    val efforts: List<String> = emptyList(),
) {
    fun effortsFor(modelId: String): List<String> {
        val clean = modelId.trim()
        val base = clean.substringBefore('#')
        return models.firstOrNull { it.id == clean || it.id == base }?.efforts ?: efforts
    }
}

@Serializable
data class CliVersionInfo(
    val installed: String? = null,
    val tested: String? = null,
    val note: String? = null,
    val untested: Boolean = false,
)

@Serializable
data class BuildInfo(
    val version: String? = null,
    val shortSha: String? = null,
    val commitMessage: String? = null,
    val builtAt: String? = null,
)

@Serializable
data class PricingSyncInfo(
    val syncedAt: String? = null,
    val source: String? = null,
    val count: Int = 0,
)

@Serializable
data class PricingInfo(
    val sync: PricingSyncInfo? = null,
)

@Serializable
data class PricingSyncResponse(
    val pricing: PricingInfo? = null,
    val synced: PricingSyncInfo? = null,
)

@Serializable
data class ProviderSummary(
    val runs: Int = 0,
    val instances: Int = 0,
    val tokensIn: Long = 0,
    val tokensOut: Long = 0,
    val cost: Double = 0.0,
)

@Serializable
data class ConfigResponse(
    val providers: Map<String, ProviderInfo> = emptyMap(),
    val availability: Map<String, Boolean> = emptyMap(),
    val cliVersions: Map<String, CliVersionInfo> = emptyMap(),
    val quota: JsonObject = JsonObject(emptyMap()),
    val pricing: PricingInfo? = null,
    val providerSummary: Map<String, ProviderSummary> = emptyMap(),
    val rules: String = "",
    val isDesktop: Boolean = false,
    val buildInfo: BuildInfo? = null,
    val settings: Map<String, JsonElement> = emptyMap(),
)

@Serializable
data class StorageSizes(
    val db: Long = 0,
    val workspaces: Long = 0,
    val logs: Long = 0,
    val shares: Long = 0,
    val verify: Long = 0,
    val backups: Long = 0,
    val total: Long = 0,
)

@Serializable
data class StorageCounts(
    val runs: Int = 0,
    val purgedRuns: Int = 0,
    val runsWithWorkspace: Int = 0,
    val instances: Int = 0,
    val suites: Int = 0,
    val folders: Int = 0,
    val shares: Int = 0,
    val quotaLogs: Int = 0,
)

@Serializable
data class StorageStats(
    val dataDir: String = "",
    val dbPath: String = "",
    val isDesktop: Boolean = false,
    val sizes: StorageSizes = StorageSizes(),
    val counts: StorageCounts = StorageCounts(),
)

@Serializable
data class CloudStatus(
    val hasToken: Boolean = false,
    val accountId: String? = null,
    val accountName: String? = null,
    val projectName: String = "crucible-shares",
    val configured: Boolean = false,
    val baseUrl: String? = null,
)

@Serializable
data class PromptItem(
    val id: String,
    val title: String = "",
    val category: String = "",
    val type: String = "web",
    val difficulty: String = "",
    val prompt: String = "",
    val body: String = "",
    val checklist: List<String> = emptyList(),
    val verify: Boolean = false,
) {
    fun displayTitle(): String = title.ifBlank { id }
    fun effectivePrompt(): String = prompt.ifBlank { body }
}

// ---------------- RUNS, INSTÂNCIAS E SUÍTES ----------------

@Serializable
data class RunListInstance(
    val id: String,
    val status: String = "",
)

@Serializable
data class RunWinner(
    val provider: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val basis: String = "",
)

@Serializable
data class TagInfo(
    val id: String = "",
    val name: String = "",
    val count: Int = 0,
)

@Serializable
data class TagsResponse(
    val tags: List<TagInfo> = emptyList(),
)

@Serializable
data class TagsUpdateResponse(
    val tags: List<String> = emptyList(),
)

@Serializable
data class SearchResponse(
    val runs: List<RunSummary> = emptyList(),
    val suites: List<SuiteSummary> = emptyList(),
)

@Serializable
data class RunSummary(
    val id: String,
    val name: String? = null,
    val title: String? = null,
    val prompt: String = "",
    val createdAt: String = "",
    val suiteId: String? = null,
    val held: Boolean = false,
    val workspacePurged: Boolean = false,
    val instances: List<RunListInstance> = emptyList(),
    val tags: List<String> = emptyList(),
    val statusSummary: String? = null,
    val hasErrors: Boolean = false,
    val winner: RunWinner? = null,
) {
    fun displayName(): String = name?.takeIf { it.isNotBlank() }
        ?: title?.takeIf { it.isNotBlank() }
        ?: prompt.lineSequence().firstOrNull()?.take(64)?.ifBlank { id }
        ?: id

    val isRunning: Boolean get() = instances.any { it.status == "running" || it.status == "queued" }
    val doneCount: Int get() = instances.count { it.status == "done" }
    val failCount: Int get() = instances.count { it.status == "error" || it.status == "timeout" }
    val hasAnyError: Boolean get() = hasErrors || failCount > 0 || instances.any { it.status == "interrupted" }
}

@Serializable
data class PromptRef(
    val id: String? = null,
    val title: String? = null,
    val category: String? = null,
    val type: String? = null,
    val checklist: List<String> = emptyList(),
    val verify: Boolean = false,
)

@Serializable
data class GitRepoSettings(
    val repoId: String? = null,
    val repoName: String? = null,
    val branch: String? = null,
    val ref: String = "HEAD",
    val baseSha: String? = null,
    val shortSha: String? = null,
    val includeDirty: Boolean = false,
    val rulesStrategy: String = "preserve_repo",
    val verifyCmd: String? = null,
)

@Serializable
data class RunSettings(
    val permissions: String = "full",
    val timeoutMin: Int = 20,
    val repeats: Int = 1,
    val schedule: String = "parallel",
    val maxParallel: Int = 4,
    val measureQuota: Boolean = true,
    val holdReason: String? = null,
    val holdMessage: String? = null,
    val ignoreBudget: Boolean = false,
    val gitRepo: GitRepoSettings? = null,
)

@Serializable
data class InstanceOutput(
    val kind: String = "",
    val path: String = "",
    val size: Long? = null,
    val label: String? = null,
)

@Serializable
data class VerifyCheck(
    val name: String = "",
    val pass: Boolean = false,
    val detail: String? = null,
)

@Serializable
data class VerifyResult(
    val status: String = "",
    val passed: Int = 0,
    val total: Int = 0,
    val error: String? = null,
    val checks: List<VerifyCheck> = emptyList(),
)

@Serializable
data class UsageTokens(
    val input: Long = 0,
    val cacheRead: Long = 0,
    val cacheWrite5m: Long = 0,
    val cacheWrite1h: Long = 0,
    val output: Long = 0,
    val thinking: Long = 0,
    val calls: Int = 0,
)

@Serializable
data class ToolStats(
    val calls: Int = 0,
    val errors: Int = 0,
    val toolMs: Long = 0,
    val firstWriteMs: Long? = null,
    val totalMs: Long = 0,
)

@Serializable
data class RunInstance(
    val id: String,
    val group: String = "",
    val slot: Int? = null,
    val rep: Int = 1,
    val repTotal: Int = 1,
    val provider: String = "",
    val providerLabel: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "pure",
    val skills: List<String> = emptyList(),
    val variantLabel: String? = null,
    val status: String = "queued",
    val blindLabel: String? = null,
    val blindOrder: Int? = null,
    val billing: String? = null,
    val cliVersion: String? = null,
    val score: Double? = null,
    val notes: String = "",
    val checks: List<Boolean>? = null,
    val checkScore: Int? = null,
    val durationMs: Long? = null,
    val apiDurationMs: Long? = null,
    val turns: Int? = null,
    val turn: Int? = null,
    val turnTotal: Int? = null,
    val tokensIn: Long? = null,
    val tokensOut: Long? = null,
    val usage: UsageTokens? = null,
    val costUsd: Double? = null,
    val costEstimate: Double? = null,
    val startedAt: String? = null,
    val endedAt: String? = null,
    val entry: String? = null,
    // O servidor envia preview como objeto {"kind":"html","path":"index.html"} ou null (ou string em dados legados).
    val preview: JsonElement? = null,
    val outputs: List<InstanceOutput> = emptyList(),
    val verify: VerifyResult? = null,
    val toolStats: ToolStats? = null,
    val fileCount: Int? = null,
    val isolation: String? = null,
    val isolationVerified: Boolean = false,
    val leaks: List<JsonElement> = emptyList(),
    val askedQuestion: Boolean = false,
    val exitCode: Int? = null,
    val permissionDenials: Int? = null,
    val gitAppliedBranch: String? = null,
    val gitResult: JsonObject? = null,
) {
    fun effectiveCost(): Double? = costUsd ?: costEstimate
    fun isCostEstimated(): Boolean = costUsd == null && costEstimate != null
    fun effectiveModelLabel(): String = com.killanovx.crucible.util.Formatters.formatModelDisplayLabel(modelLabel, model)
    fun effectiveProviderLabel(): String = providerLabel.ifBlank { provider }
    fun isActive(): Boolean = status == "queued" || status == "running"

    fun previewPath(): String? {
        val p = preview ?: return null
        return when (p) {
            is JsonPrimitive -> p.contentOrNull?.takeIf { it.isNotBlank() }
            is JsonObject -> p["path"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
            else -> null
        }
    }

    fun previewKind(): String? {
        val p = preview ?: return null
        return when (p) {
            is JsonObject -> p["kind"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
            else -> null
        }
    }

    fun primaryPreviewPath(): String? =
        previewPath() ?: entry?.takeIf { it.isNotBlank() } ?: outputs.firstOrNull()?.path?.takeIf { it.isNotBlank() }

    fun primaryPreviewKind(): String? =
        previewKind() ?: outputs.firstOrNull()?.kind?.takeIf { it.isNotBlank() }
}

@Serializable
data class ShareInfo(
    val id: String = "",
    val blind: Boolean = true,
    val voting: Boolean = false,
    val url: String? = null,
    val file: String? = null,
    val expiresAt: String? = null,
    val revoked: Boolean = false,
    val createdAt: String = "",
    val mapping: Map<String, String> = emptyMap(),
)

@Serializable
data class RunDetail(
    val id: String,
    val suiteId: String? = null,
    val name: String? = null,
    val title: String? = null,
    val prompt: String = "",
    val promptId: String? = null,
    val promptRef: PromptRef? = null,
    val followUps: List<String> = emptyList(),
    val rules: String = "",
    val settings: RunSettings = RunSettings(),
    val createdAt: String = "",
    val finishedAt: String? = null,
    val held: Boolean = false,
    val workspacePurged: Boolean = false,
    val workspaceBytes: Long = 0,
    val instances: List<RunInstance> = emptyList(),
    val shares: List<ShareInfo> = emptyList(),
    val quota: JsonObject? = null,
    val tags: List<String> = emptyList(),
    val consistency: RunConsistency? = null,
    val alerts: List<GuardrailAlert> = emptyList(),
    val regressions: List<GuardrailAlert> = emptyList(),
) {
    fun displayName(): String = name?.takeIf { it.isNotBlank() }
        ?: title?.takeIf { it.isNotBlank() }
        ?: promptRef?.title?.takeIf { it.isNotBlank() }
        ?: prompt.lineSequence().firstOrNull()?.take(64)?.ifBlank { id }
        ?: id

    val isRunning: Boolean get() = instances.any { it.isActive() }
}

@Serializable
data class SuiteSummary(
    val id: String,
    val name: String = "",
    val createdAt: String = "",
    val count: Int = 0,
    val finished: Int = 0,
    val running: Boolean = false,
    val cancelled: Boolean = false,
    val runIds: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val hasErrors: Boolean = false,
)

@Serializable
data class SuiteBoardEntry(
    val key: String = "",
    val provider: String = "",
    val providerLabel: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "",
    val runs: Int = 0,
    val done: Int = 0,
    val avgDurationMs: Long? = null,
    val totalCostUsd: Double? = null,
    val avgScore: Double? = null,
    val verifyPassed: Int? = null,
    val verifyTotal: Int? = null,
)

@Serializable
data class SuiteDetail(
    val id: String,
    val name: String = "",
    val createdAt: String = "",
    val cancelledAt: String? = null,
    val promptIds: List<String> = emptyList(),
    val runIds: List<String> = emptyList(),
    val runs: List<RunDetail> = emptyList(),
    val board: List<SuiteBoardEntry> = emptyList(),
    val tags: List<String> = emptyList(),
) {
    /**
     * Calcula o placar por configuração a partir dos runs quando o servidor não envia `board` pré-calculado.
     */
    fun effectiveBoard(): List<SuiteBoardEntry> {
        if (board.isNotEmpty()) return board
        val allInsts = runs.flatMap { it.instances }
        if (allInsts.isEmpty()) return emptyList()
        return allInsts
            .groupBy { it.group.ifBlank { "${it.provider}/${it.model}/${it.effort}/${it.mode}" } }
            .entries
            .map { (key, list) ->
                val first = list.first()
                val durs = list.mapNotNull { it.durationMs }
                val costs = list.mapNotNull { it.effectiveCost() }
                val scores = list.mapNotNull { it.score }
                val vPassed = list.mapNotNull { it.verify?.takeIf { v -> v.total > 0 }?.passed }
                val vTotal = list.mapNotNull { it.verify?.takeIf { v -> v.total > 0 }?.total }
                SuiteBoardEntry(
                    key = key,
                    provider = first.provider,
                    providerLabel = first.effectiveProviderLabel(),
                    modelLabel = first.effectiveModelLabel(),
                    effort = first.effort,
                    mode = first.mode,
                    runs = list.size,
                    done = list.count { it.status == "done" },
                    avgDurationMs = if (durs.isEmpty()) null else durs.average().toLong(),
                    totalCostUsd = if (costs.isEmpty()) null else costs.sum(),
                    avgScore = if (scores.isEmpty()) null else scores.average(),
                    verifyPassed = if (vTotal.isEmpty()) null else vPassed.sum(),
                    verifyTotal = if (vTotal.isEmpty()) null else vTotal.sum(),
                )
            }
            .sortedWith(
                compareByDescending<SuiteBoardEntry> { it.avgScore ?: -1.0 }
                    .thenByDescending { it.verifyPassed ?: -1 }
                    .thenBy { it.totalCostUsd ?: Double.MAX_VALUE }
            )
    }
}

// ---------------- PASTAS, HISTÓRICO, TIMELINE, ARQUIVOS ----------------

@Serializable
data class FolderItemRef(
    val type: String,
    val id: String,
)

@Serializable
data class FolderInfo(
    val id: String,
    val name: String,
    val items: List<FolderItemRef> = emptyList(),
)

@Serializable
data class FoldersResponse(
    val folders: List<FolderInfo> = emptyList(),
)

@Serializable
data class HistoryRow(
    val runId: String = "",
    val runName: String? = null,
    val promptTitle: String? = null,
    val prompt: String = "",
    val promptId: String? = null,
    val category: String? = null,
    val createdAt: String = "",
    val id: String = "",
    val instId: String = "",
    val provider: String = "",
    val providerLabel: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "",
    val status: String = "",
    val durationMs: Long? = null,
    val turns: Int? = null,
    val tokensIn: Long? = null,
    val tokensOut: Long? = null,
    val costUsd: Double? = null,
    val costEstimate: Double? = null,
    val billing: String? = null,
    val score: Double? = null,
    val checkScore: Int? = null,
    val checkTotal: Int? = null,
    val verifyPassed: Int? = null,
    val verifyTotal: Int? = null,
    val toolCalls: Int? = null,
    val suiteId: String? = null,
    val tags: List<String> = emptyList(),
) {
    fun effectiveInstanceId(): String = id.ifBlank { instId }
    fun effectiveCost(): Double? = costUsd ?: costEstimate
    fun displayRunName(): String = runName?.takeIf { it.isNotBlank() }
        ?: promptTitle?.takeIf { it.isNotBlank() }
        ?: prompt.lineSequence().firstOrNull()?.take(48)
        ?: runId
}

@Serializable
data class HistoryResponse(
    val rows: List<HistoryRow> = emptyList(),
    val runs: List<JsonObject> = emptyList(),
)

@Serializable
data class TimelineEvent(
    val ev: String = "",
    val id: String? = null,
    val t: Long = 0,
    val dur: Long = 0,
    val turn: Int = 0,
    val kind: String = "",
    val name: String = "",
    val cat: String = "",
    val detail: String = "",
    val error: Boolean = false,
    val err: Boolean = false,
    val code: Int? = null,
) {
    fun isError(): Boolean = error || err || (code != null && code != 0)
}

@Serializable
data class TimelineCategoryStat(
    val n: Int = 0,
    val ms: Long = 0,
)

@Serializable
data class TimelineSummary(
    val totalMs: Long = 0,
    val toolMs: Long = 0,
    val modelMs: Long? = null,
    val firstWriteMs: Long? = null,
    val calls: Int = 0,
    val errors: Int = 0,
    val byCat: Map<String, TimelineCategoryStat> = emptyMap(),
) {
    fun effectiveModelMs(): Long = modelMs ?: (totalMs - toolMs).coerceAtLeast(0L)
}

@Serializable
data class TimelineResponse(
    val events: List<TimelineEvent>? = null,
    val summary: TimelineSummary? = null,
)

@Serializable
data class FileEntry(
    val path: String = "",
    val size: Long = 0,
)

// ---------------- CRIAÇÃO & ESTIMATIVA ----------------

@Serializable
data class NewInstanceSpec(
    val provider: String,
    val model: String,
    val effort: String = "",
    val mode: String = "pure",
    val skills: List<String> = emptyList(),
)

@Serializable
data class CreateRunRequest(
    val prompt: String,
    val promptId: String? = null,
    val followUps: List<String> = emptyList(),
    val rules: String? = null,
    val settings: RunSettings = RunSettings(),
    val instances: List<NewInstanceSpec>,
    val tags: List<String> = emptyList(),
)

@Serializable
data class CreateSuiteRequest(
    val name: String,
    val promptIds: List<String>,
    val followUps: List<String> = emptyList(),
    val rules: String? = null,
    val settings: RunSettings = RunSettings(),
    val instances: List<NewInstanceSpec>,
    val tags: List<String> = emptyList(),
)

@Serializable
data class EstimateInstanceItem(
    val provider: String = "",
    val cost: Double? = null,
    val basis: String? = null,
    val n: Int = 0,
)

@Serializable
data class EstimateResponse(
    val instances: List<EstimateInstanceItem> = emptyList(),
    val totalCost: Double? = null,
    val claudeCost: Double? = null,
    val missing: Int = 0,
    val hasClaude: Boolean = false,
    val pp: Double? = null,
    val current: Double? = null,
    val resetsAt: Long? = null,
    val multiTurn: Boolean = false,
    // Compatibilidade caso versão futura envie estes campos
    val costUsd: Double? = null,
    val durationMs: Long? = null,
) {
    fun effectiveTotalCost(): Double? = totalCost ?: costUsd
}

@Serializable
data class RateRequest(
    val score: Double? = null,
    val notes: String? = null,
    val checks: List<Boolean>? = null,
)

@Serializable
data class ShareRequest(
    val blind: Boolean = true,
    val includeLogs: Boolean = false,
    val publish: Boolean = true,
    val voting: Boolean = false,
    val days: Int = 7,
)

// ---------------- QUOTA STRUCTURADA (espelha providerRingHtml do Desktop) ----------------

data class QuotaWindowBar(
    val label: String,
    val remainingFraction: Double?, // 1.0 = 100% livre, 0.0 = 0% livre
    val note: String = "",
) {
    val usedFraction: Double? get() = remainingFraction?.let { (1.0 - it).coerceIn(0.0, 1.0) }
}

data class ProviderQuotaCard(
    val providerKey: String,
    val label: String,
    val remainingOuter: Double?, // janela principal (ex.: 5h)
    val remainingInner: Double?, // janela secundária (ex.: 7d)
    val windows: List<QuotaWindowBar>,
    val footer: String = "",
)

object QuotaParser {
    private val WINDOW_LABEL = mapOf(
        "five_hour" to "5 horas",
        "seven_day" to "7 dias",
        "seven_day_sonnet" to "7 dias · Sonnet",
        "seven_day_opus" to "7 dias · Opus",
        "seven_day_oauth_apps" to "7 dias · Apps",
    )

    private val AGY_POOL_LABEL = mapOf(
        "gemini-5h" to "Gemini · 5 horas",
        "gemini-weekly" to "Gemini · Semanal",
        "gemini-argon-wtu-weekly" to "Gemini Argon · Semanal",
        "3p-5h" to "Claude / GPT (3P) · 5 horas",
        "3p-weekly" to "Claude / GPT (3P) · Semanal",
    )

    fun parseProviderCards(
        quota: JsonObject,
        config: ConfigResponse? = null,
        formatReset: (Long?) -> String = { "" },
        formatCodexWindow: (Int?) -> String = { "Janela" },
    ): List<ProviderQuotaCard> {
        val out = mutableListOf<ProviderQuotaCard>()
        val order = listOf("claude", "antigravity", "codex", "opencode")

        for (key in order) {
            val hasQuota = quota.containsKey(key)
            val isAvail = config?.availability?.get(key) == true
            val hasSum = config?.providerSummary?.containsKey(key) == true
            if (!hasQuota && !isAvail && !hasSum) continue

            val label = config?.providers?.get(key)?.label?.ifBlank { key } ?: when (key) {
                "claude" -> "Claude Code"
                "antigravity" -> "Antigravity (agy)"
                "codex" -> "Codex CLI"
                "opencode" -> "OpenCode"
                else -> key
            }

            when (key) {
                "claude" -> {
                    val q = runCatching { quota["claude"]?.jsonObject }.getOrNull()
                    val windowsObj = runCatching { q?.get("windows")?.jsonObject }.getOrNull()
                    // Fallback para formato plano legado caso exista
                    val effectiveWindows = windowsObj ?: q
                    val w5 = runCatching { effectiveWindows?.get("five_hour")?.jsonObject }.getOrNull()
                    val w7 = runCatching { effectiveWindows?.get("seven_day")?.jsonObject }.getOrNull()
                    val remOuter = w5?.get("utilization")?.jsonPrimitive?.doubleOrNull?.let { (1.0 - it).coerceIn(0.0, 1.0) }
                    val remInner = w7?.get("utilization")?.jsonPrimitive?.doubleOrNull?.let { (1.0 - it).coerceIn(0.0, 1.0) }
                    val bars = mutableListOf<QuotaWindowBar>()
                    if (windowsObj != null) {
                        for ((wk, el) in windowsObj) {
                            val wObj = runCatching { el.jsonObject }.getOrNull() ?: continue
                            val util = wObj["utilization"]?.jsonPrimitive?.doubleOrNull ?: continue
                            val resets = wObj["resetsAt"]?.jsonPrimitive?.longOrNull
                            bars.add(
                                QuotaWindowBar(
                                    label = WINDOW_LABEL[wk] ?: wk,
                                    remainingFraction = (1.0 - util).coerceIn(0.0, 1.0),
                                    note = formatReset(resets),
                                )
                            )
                        }
                    } else {
                        if (remOuter != null) bars.add(QuotaWindowBar("5 horas", remOuter, formatReset(w5["resetsAt"]?.jsonPrimitive?.longOrNull)))
                        if (remInner != null) bars.add(QuotaWindowBar("7 dias", remInner, formatReset(w7["resetsAt"]?.jsonPrimitive?.longOrNull)))
                    }
                    out.add(ProviderQuotaCard(key, label, remOuter, remInner, bars))
                }

                "codex" -> {
                    val q = runCatching { quota["codex"]?.jsonObject }.getOrNull()
                    val windowsObj = runCatching { q?.get("windows")?.jsonObject }.getOrNull()
                    val bars = mutableListOf<QuotaWindowBar>()
                    var remOuter: Double? = null
                    var remInner: Double? = null
                    if (windowsObj != null && windowsObj.isNotEmpty()) {
                        val entries = windowsObj.entries.toList()
                        val main = runCatching { windowsObj["codex.primary"]?.jsonObject }.getOrNull()
                            ?: runCatching { entries.firstOrNull()?.value?.jsonObject }.getOrNull()
                        val second = runCatching { windowsObj["codex.secondary"]?.jsonObject }.getOrNull()
                            ?: entries.firstOrNull { runCatching { it.value.jsonObject }.getOrNull() != main }?.value?.let { runCatching { it.jsonObject }.getOrNull() }
                        remOuter = main?.get("utilization")?.jsonPrimitive?.doubleOrNull?.let { (1.0 - it).coerceIn(0.0, 1.0) }
                        remInner = second?.get("utilization")?.jsonPrimitive?.doubleOrNull?.let { (1.0 - it).coerceIn(0.0, 1.0) }
                        for ((_, el) in entries) {
                            val w = runCatching { el.jsonObject }.getOrNull() ?: continue
                            val u = w["utilization"]?.jsonPrimitive?.doubleOrNull ?: continue
                            val mins = w["windowMins"]?.jsonPrimitive?.intOrNull ?: w["windowMinutes"]?.jsonPrimitive?.intOrNull
                            val limitId = w["limitId"]?.jsonPrimitive?.contentOrNull
                            val limitName = w["limitName"]?.jsonPrimitive?.contentOrNull
                            val span = formatCodexWindow(mins)
                            val title = if (!limitId.isNullOrBlank() && limitId != "codex") "${limitName ?: limitId} · $span" else span
                            val resets = w["resetsAt"]?.jsonPrimitive?.longOrNull
                            bars.add(QuotaWindowBar(title, (1.0 - u).coerceIn(0.0, 1.0), formatReset(resets)))
                        }
                    }
                    val plan = q?.get("planType")?.jsonPrimitive?.contentOrNull
                    out.add(ProviderQuotaCard(key, label, remOuter, remInner, bars, footer = plan?.let { "Plano $it" }.orEmpty()))
                }

                "antigravity" -> {
                    val q = runCatching { quota["antigravity"]?.jsonObject }.getOrNull()
                    val pools = runCatching { q?.get("pools")?.jsonObject }.getOrNull()
                    val bars = mutableListOf<QuotaWindowBar>()
                    var remOuter: Double? = null
                    var remInner: Double? = null
                    if (pools != null) {
                        remOuter = runCatching { pools["gemini-5h"]?.jsonObject?.get("remaining_fraction")?.jsonPrimitive?.doubleOrNull }.getOrNull()
                        remInner = runCatching { pools["gemini-weekly"]?.jsonObject?.get("remaining_fraction")?.jsonPrimitive?.doubleOrNull }.getOrNull()
                        for ((poolId, el) in pools) {
                            val obj = runCatching { el.jsonObject }.getOrNull() ?: continue
                            val rem = obj["remaining_fraction"]?.jsonPrimitive?.doubleOrNull
                                ?: obj["utilization"]?.jsonPrimitive?.doubleOrNull?.let { 1.0 - it }
                                ?: continue
                            val note = obj["resetText"]?.jsonPrimitive?.contentOrNull
                                ?: obj["reset_time"]?.jsonPrimitive?.contentOrNull
                                ?: ""
                            bars.add(QuotaWindowBar(AGY_POOL_LABEL[poolId] ?: poolId, rem.coerceIn(0.0, 1.0), note))
                        }
                    }
                    out.add(ProviderQuotaCard(key, label, remOuter, remInner, bars))
                }

                else -> {
                    out.add(ProviderQuotaCard(key, label, null, null, emptyList()))
                }
            }
        }
        return out
    }
}

// ---------------- WAVE 3: GUARDRAILS, CONSISTÊNCIA & ARENA ----------------

@Serializable
data class GuardrailAlert(
    val id: String = "",
    val runId: String? = null,
    val suiteId: String? = null,
    val instanceId: String? = null,
    val kind: String = "",
    val severity: String = "warning",
    val metric: String? = null,
    val message: String = "",
    val acknowledged: Boolean = false,
    val createdAt: String = "",
)

@Serializable
data class WilsonCi(
    val low: Double = 0.0,
    val high: Double = 0.0,
)

@Serializable
data class MetricSummaryStats(
    val n: Int = 0,
    val mean: Double? = null,
    val median: Double? = null,
    val sd: Double? = null,
    val cv: Double? = null,
    val min: Double? = null,
    val max: Double? = null,
)

@Serializable
data class CheckFlakiness(
    val name: String = "",
    val results: List<String> = emptyList(),
    val passed: Int = 0,
    val total: Int = 0,
    val flaky: Boolean = false,
)

@Serializable
data class ConsistencyGroup(
    val group: String = "",
    val variantLabel: String? = null,
    val provider: String = "",
    val providerLabel: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "",
    val n: Int = 0,
    val doneCount: Int = 0,
    val passCount: Int = 0,
    val passBasis: String = "status",
    val passAt: Map<String, Double?> = emptyMap(),
    val passPow: Map<String, Double?> = emptyMap(),
    val ci95: WilsonCi = WilsonCi(),
    val duration: MetricSummaryStats = MetricSummaryStats(),
    val cost: MetricSummaryStats = MetricSummaryStats(),
    val score: MetricSummaryStats = MetricSummaryStats(),
    val checks: List<CheckFlakiness> = emptyList(),
)

@Serializable
data class RunConsistency(
    val hasRepeats: Boolean = false,
    val maxN: Int = 1,
    val groups: List<ConsistencyGroup> = emptyList(),
)

@Serializable
data class ArenaVote(
    val id: String = "",
    val runId: String = "",
    val instA: String = "",
    val instB: String = "",
    val winner: String = "",
    val blind: Boolean = true,
    val notes: String = "",
    val source: String = "local",
    val createdAt: String = "",
)

@Serializable
data class ArenaPair(
    val instA: String = "",
    val instB: String = "",
    val pairVotes: Int = 0,
    val totalPairs: Int = 0,
    val uniquePairsVoted: Int = 0,
)

@Serializable
data class ArenaProgress(
    val uniquePairsVoted: Int = 0,
    val totalPairs: Int = 0,
    val totalVotes: Int = 0,
)

@Serializable
data class ArenaLeaderboardEntry(
    val id: String = "",
    val blindOrder: Int? = null,
    val blindLabel: String? = null,
    val provider: String = "",
    val providerLabel: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "",
    val variantLabel: String? = null,
    val elo: Int = 1000,
    val eloLow: Int = 1000,
    val eloHigh: Int = 1000,
    val ciHalf: Int = 0,
    val battles: Int = 0,
    val wins: Int = 0,
    val ties: Int = 0,
    val losses: Int = 0,
    val bothBad: Int = 0,
    val winRate: Double? = null,
)

@Serializable
data class ArenaVoteRequest(
    val instA: String,
    val instB: String,
    val winner: String,
    val blind: Boolean = true,
    val notes: String = "",
)

@Serializable
data class ArenaStateResponse(
    val votes: List<ArenaVote> = emptyList(),
    val nextPair: ArenaPair? = null,
    val leaderboard: List<ArenaLeaderboardEntry> = emptyList(),
    val headToHead: JsonObject? = null,
    val progress: ArenaProgress = ArenaProgress(),
)

@Serializable
data class ArenaGlobalResponse(
    val leaderboard: List<ArenaLeaderboardEntry> = emptyList(),
    val headToHead: JsonObject? = null,
    val totalVotes: Int = 0,
)

// ---------------- ONDA 4: GIT WORKTREE E AGENDAMENTO ----------------

@Serializable
data class GitRepoInfo(
    val id: String = "",
    val name: String = "",
    val branch: String = "",
    val shortSha: String = "",
    val dirty: Boolean = false,
    val dirtyCount: Int = 0,
    val exists: Boolean = true,
)

@Serializable
data class GitReposResponse(
    val repos: List<GitRepoInfo> = emptyList(),
)

@Serializable
data class QuotaPolicy(
    val enabled: Boolean = true,
    val pauseAtPct: Int = 85,
    val resumeMarginMin: Int = 2,
)

@Serializable
data class ScheduledJob(
    val id: String = "",
    val title: String = "",
    val kind: String = "run",
    val scheduleKind: String = "on_quota_reset",
    val scheduledAt: String? = null,
    val windowStart: String? = null,
    val windowEnd: String? = null,
    val quotaPolicy: QuotaPolicy = QuotaPolicy(),
    val missedPolicy: String = "pause",
    val status: String = "pending",
    val nextCheckAt: String? = null,
    val resultRunId: String? = null,
    val resultSuiteId: String? = null,
    val lastError: String = "",
    val createdAt: String = "",
    val startedAt: String? = null,
    val finishedAt: String? = null,
)

@Serializable
data class SchedulesResponse(
    val jobs: List<ScheduledJob> = emptyList(),
)

@Serializable
data class SchedulePayload(
    val name: String? = null,
    val prompt: String = "",
    val promptId: String? = null,
    val promptIds: List<String> = emptyList(),
    val followUps: List<String> = emptyList(),
    val rules: String? = null,
    val settings: RunSettings = RunSettings(),
    val instances: List<NewInstanceSpec> = emptyList(),
    val tags: List<String> = emptyList(),
)

@Serializable
data class CreateScheduleRequest(
    val title: String = "",
    val kind: String = "run",
    val payload: SchedulePayload,
    val scheduleKind: String = "on_quota_reset",
    val scheduledAt: String? = null,
    val windowStart: String? = null,
    val windowEnd: String? = null,
    val quotaPolicy: QuotaPolicy = QuotaPolicy(),
    val missedPolicy: String = "pause",
)

// ---------------- ONDA 5: PRESETS, DIFF E SHARES ----------------

@Serializable
data class PresetInfo(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val instances: List<NewInstanceSpec> = emptyList(),
    val settings: RunSettings = RunSettings(),
    val rules: String? = null,
    val tags: List<String> = emptyList(),
    val isDefault: Boolean = false,
    val position: Int = 0,
    val usageCount: Int = 0,
    val lastUsedAt: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class PresetsResponse(
    val presets: List<PresetInfo> = emptyList(),
    val suggestions: List<PresetInfo> = emptyList(),
)

@Serializable
data class CreatePresetRequest(
    val name: String,
    val description: String = "",
    val instances: List<NewInstanceSpec>,
    val settings: RunSettings = RunSettings(),
    val rules: String? = null,
    val tags: List<String> = emptyList(),
    val isDefault: Boolean = false,
)

@Serializable
data class QuickRunPresetRequest(
    val promptId: String? = null,
    val prompt: String? = null,
    val promptIds: List<String>? = null,
    val name: String? = null,
    val followUps: List<String>? = null,
    val tags: List<String>? = null,
)

@Serializable
data class QuickRunPresetResponse(
    val kind: String = "run",
    val run: RunDetail? = null,
    val suite: SuiteDetail? = null,
)

@Serializable
data class DiffFileSummary(
    val path: String = "",
    val status: String = "changed",
    val added: Int = 0,
    val removed: Int = 0,
    val sizeA: Long = 0,
    val sizeB: Long = 0,
    val binary: Boolean = false,
    val tooLarge: Boolean = false,
)

@Serializable
data class DiffSummary(
    val changed: Int = 0,
    val onlyA: Int = 0,
    val onlyB: Int = 0,
    val same: Int = 0,
    val totalAdded: Int = 0,
    val totalRemoved: Int = 0,
)

@Serializable
data class DiffManifestResponse(
    val a: String = "",
    val b: String = "",
    val files: List<DiffFileSummary> = emptyList(),
    val summary: DiffSummary = DiffSummary(),
)

@Serializable
data class DiffLine(
    val type: String = "ctx",
    val lnA: Int? = null,
    val lnB: Int? = null,
    val text: String = "",
)

@Serializable
data class DiffHunk(
    val startA: Int = 1,
    val startB: Int = 1,
    val countA: Int = 0,
    val countB: Int = 0,
    val lines: List<DiffLine> = emptyList(),
)

@Serializable
data class DiffFileResponse(
    val path: String = "",
    val status: String = "changed",
    val added: Int = 0,
    val removed: Int = 0,
    val binary: Boolean = false,
    val tooLarge: Boolean = false,
    val hunks: List<DiffHunk> = emptyList(),
)

@Serializable
data class GitDiffFile(
    val path: String = "",
    val insertions: Int = 0,
    val deletions: Int = 0,
    val binary: Boolean = false,
    val tooLarge: Boolean = false,
)

@Serializable
data class GitDiffResponse(
    val patch: String = "",
    val files: List<GitDiffFile> = emptyList(),
    val baseSha: String? = null,
    val shortSha: String = "",
    val repoName: String = "",
    val branch: String = "",
    val appliedBranch: String? = null,
)

@Serializable
data class ShareVotesResponse(
    val total: Int = 0,
    val counts: Map<String, Int> = emptyMap(),
)

// ---------------- EVENTOS EM TEMPO REAL ----------------

@Serializable
data class RealtimeEvent(
    val type: String,
    val runId: String? = null,
    val suiteId: String? = null,
    val instanceId: String? = null,
    val instance: RunInstance? = null,
    val line: String? = null,
    val provider: String? = null,
    val quota: JsonElement? = null,
    val name: String? = null,
    val done: Int? = null,
    val failed: Int? = null,
    val total: Int? = null,
    val count: Int? = null,
    val alert: GuardrailAlert? = null,
    val jobs: List<ScheduledJob>? = null,
    val message: String? = null,
)
