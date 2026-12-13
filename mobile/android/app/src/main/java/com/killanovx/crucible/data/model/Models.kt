package com.killanovx.crucible.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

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

// ---------------- CONFIGURAÇÃO & PROVIDERS ----------------

@Serializable
data class ProviderModel(
    val id: String,
    val label: String = "",
) {
    fun displayLabel(): String = label.ifBlank { id }
}

@Serializable
data class ProviderInfo(
    val label: String = "",
    val command: String = "",
    val experimental: Boolean = false,
    val models: List<ProviderModel> = emptyList(),
    val efforts: List<String> = emptyList(),
)

@Serializable
data class CliVersionInfo(
    val installed: String? = null,
    val tested: String? = null,
    val untested: Boolean = false,
)

@Serializable
data class BuildInfo(
    val version: String? = null,
    val shortSha: String? = null,
)

@Serializable
data class ConfigResponse(
    val providers: Map<String, ProviderInfo> = emptyMap(),
    val availability: Map<String, Boolean> = emptyMap(),
    val cliVersions: Map<String, CliVersionInfo> = emptyMap(),
    val quota: JsonObject = JsonObject(emptyMap()),
    val rules: String = "",
    val isDesktop: Boolean = false,
    val buildInfo: BuildInfo? = null,
    val settings: Map<String, JsonElement> = emptyMap(),
)

@Serializable
data class PromptItem(
    val id: String,
    val title: String = "",
    val category: String = "",
    val type: String = "web",
    val body: String = "",
    val checklist: List<String> = emptyList(),
    val verify: Boolean = false,
) {
    fun displayTitle(): String = title.ifBlank { id }
}

// ---------------- RUNS, INSTÂNCIAS E SUÍTES ----------------

@Serializable
data class RunListInstance(
    val id: String,
    val status: String = "",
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
) {
    fun displayName(): String = name?.takeIf { it.isNotBlank() }
        ?: title?.takeIf { it.isNotBlank() }
        ?: prompt.lineSequence().firstOrNull()?.take(64)?.ifBlank { id }
        ?: id

    val isRunning: Boolean get() = instances.any { it.status == "running" || it.status == "queued" }
    val doneCount: Int get() = instances.count { it.status == "done" }
    val failCount: Int get() = instances.count { it.status == "error" || it.status == "timeout" }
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
data class RunSettings(
    val permissions: String = "full",
    val timeoutMin: Int = 20,
    val repeats: Int = 1,
    val schedule: String = "parallel",
    val maxParallel: Int = 4,
    val measureQuota: Boolean = true,
)

@Serializable
data class InstanceOutput(
    val kind: String = "",
    val path: String = "",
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
)

@Serializable
data class RunInstance(
    val id: String,
    val group: String = "",
    val rep: Int = 1,
    val repTotal: Int = 1,
    val provider: String = "",
    val providerLabel: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "pure",
    val status: String = "queued",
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
    val preview: String? = null,
    val outputs: List<InstanceOutput> = emptyList(),
    val verify: VerifyResult? = null,
    val fileCount: Int? = null,
    val isolation: String? = null,
    val isolationVerified: Boolean = false,
) {
    fun effectiveCost(): Double? = costUsd ?: costEstimate
    fun effectiveModelLabel(): String = modelLabel.ifBlank { model }
    fun effectiveProviderLabel(): String = providerLabel.ifBlank { provider }
    fun isActive(): Boolean = status == "queued" || status == "running"
    fun primaryPreviewPath(): String? = preview ?: entry ?: outputs.firstOrNull()?.path
}

@Serializable
data class ShareInfo(
    val id: String,
    val blind: Boolean = true,
    val voting: Boolean = false,
    val url: String? = null,
    val file: String? = null,
    val expiresAt: String? = null,
    val revoked: Boolean = false,
    val createdAt: String = "",
)

@Serializable
data class RunDetail(
    val id: String,
    val suiteId: String? = null,
    val name: String? = null,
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
) {
    fun displayName(): String = name?.takeIf { it.isNotBlank() }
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
)

@Serializable
data class SuiteBoardEntry(
    val key: String = "",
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
)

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
    val instId: String = "",
    val provider: String = "",
    val providerLabel: String = "",
    val model: String = "",
    val modelLabel: String = "",
    val effort: String = "",
    val mode: String = "",
    val status: String = "",
    val durationMs: Long? = null,
    val tokensIn: Long? = null,
    val tokensOut: Long? = null,
    val costUsd: Double? = null,
    val costEstimate: Double? = null,
    val score: Double? = null,
    val verifyPassed: Int? = null,
    val verifyTotal: Int? = null,
) {
    fun effectiveCost(): Double? = costUsd ?: costEstimate
    fun displayRunName(): String = runName?.takeIf { it.isNotBlank() }
        ?: promptTitle?.takeIf { it.isNotBlank() }
        ?: prompt.lineSequence().firstOrNull()?.take(48)
        ?: runId
}

@Serializable
data class TimelineEvent(
    val t: Long = 0,
    val dur: Long = 0,
    val kind: String = "",
    val name: String = "",
    val cat: String = "",
    val detail: String = "",
    val err: Boolean = false,
)

@Serializable
data class TimelineSummary(
    val totalMs: Long = 0,
    val toolMs: Long = 0,
    val modelMs: Long = 0,
    val calls: Int = 0,
    val errors: Int = 0,
)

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
)

@Serializable
data class CreateSuiteRequest(
    val name: String,
    val promptIds: List<String>,
    val followUps: List<String> = emptyList(),
    val rules: String? = null,
    val settings: RunSettings = RunSettings(),
    val instances: List<NewInstanceSpec>,
)

@Serializable
data class EstimateResponse(
    val costUsd: Double? = null,
    val durationMs: Long? = null,
    val samples: Int = 0,
    val claudeFiveHourPct: Double? = null,
    val text: String? = null,
)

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
)
