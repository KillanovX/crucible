package com.killanovx.crucible.data

import android.content.Context
import com.killanovx.crucible.data.model.ArenaGlobalResponse
import com.killanovx.crucible.data.model.ArenaStateResponse
import com.killanovx.crucible.data.model.ArenaVoteRequest
import com.killanovx.crucible.data.model.CloudStatus
import com.killanovx.crucible.data.model.ConfigResponse
import com.killanovx.crucible.data.model.ConnectionMode
import com.killanovx.crucible.data.model.ConnectionState
import com.killanovx.crucible.data.model.CreatePresetRequest
import com.killanovx.crucible.data.model.CreateRunRequest
import com.killanovx.crucible.data.model.CreateScheduleRequest
import com.killanovx.crucible.data.model.CreateSuiteRequest
import com.killanovx.crucible.data.model.DiffFileResponse
import com.killanovx.crucible.data.model.DiffManifestResponse
import com.killanovx.crucible.data.model.EstimateResponse
import com.killanovx.crucible.data.model.FileEntry
import com.killanovx.crucible.data.model.FolderInfo
import com.killanovx.crucible.data.model.GitDiffResponse
import com.killanovx.crucible.data.model.GitRepoInfo
import com.killanovx.crucible.data.model.GuardrailAlert
import com.killanovx.crucible.data.model.HistoryRow
import com.killanovx.crucible.data.model.HostProfile
import com.killanovx.crucible.data.model.PresetInfo
import com.killanovx.crucible.data.model.PricingSyncResponse
import com.killanovx.crucible.data.model.PromptItem
import com.killanovx.crucible.data.model.QuickRunPresetRequest
import com.killanovx.crucible.data.model.QuickRunPresetResponse
import com.killanovx.crucible.data.model.RateRequest
import com.killanovx.crucible.data.model.RealtimeEvent
import com.killanovx.crucible.data.model.RunDetail
import com.killanovx.crucible.data.model.RunListInstance
import com.killanovx.crucible.data.model.RunSummary
import com.killanovx.crucible.data.model.ScheduledJob
import com.killanovx.crucible.data.model.ShareInfo
import com.killanovx.crucible.data.model.ShareRequest
import com.killanovx.crucible.data.model.ShareVotesResponse
import com.killanovx.crucible.data.model.StorageStats
import com.killanovx.crucible.data.model.SuiteDetail
import com.killanovx.crucible.data.model.SuiteSummary
import com.killanovx.crucible.data.model.TagInfo
import com.killanovx.crucible.data.model.ThemePreference
import com.killanovx.crucible.data.model.TimelineResponse
import com.killanovx.crucible.data.model.TransportPreference
import com.killanovx.crucible.data.model.UiPrefs
import com.killanovx.crucible.data.store.HostStore
import com.killanovx.crucible.data.transport.CrucibleApi
import com.killanovx.crucible.data.transport.CrucibleTransport
import com.killanovx.crucible.data.transport.TransportResponse
import com.killanovx.crucible.data.updater.AndroidReleaseInfo
import com.killanovx.crucible.data.updater.AppUpdater
import com.killanovx.crucible.data.updater.InstallLaunchResult
import com.killanovx.crucible.data.updater.UpdateState
import com.killanovx.crucible.service.CrucibleMonitorService
import com.killanovx.crucible.service.NotificationHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/**
 * Repositório central reativo do Crucible Mobile.
 * Mantém estado sincronizado em tempo real via SSE (LAN) ou Relay E2E (5G),
 * preferências sincronizadas com o Desktop (`mm.prefs`), storage/cloud status,
 * notificações Android e atualizações via GitHub Releases.
 */
class CrucibleRepository(context: Context) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val hostStore = HostStore(appContext)
    val transport = CrucibleTransport(appContext)
    val api = CrucibleApi(transport)
    val updater = AppUpdater(appContext)

    val connectionState: StateFlow<ConnectionState> = transport.connectionState
    val updateState: StateFlow<UpdateState> = updater.state
    val recentAndroidReleases: StateFlow<List<AndroidReleaseInfo>> = updater.recentReleases

    private val _hosts = MutableStateFlow(hostStore.listHosts())
    val hosts: StateFlow<List<HostProfile>> = _hosts.asStateFlow()

    private val _activeHost = MutableStateFlow(hostStore.getActiveHost())
    val activeHost: StateFlow<HostProfile?> = _activeHost.asStateFlow()

    private val _themePref = MutableStateFlow(hostStore.getThemePref())
    val themePref: StateFlow<ThemePreference> = _themePref.asStateFlow()

    private val _transportPref = MutableStateFlow(hostStore.getTransportPref())
    val transportPref: StateFlow<TransportPreference> = _transportPref.asStateFlow()

    private val _notifyOnFinish = MutableStateFlow(hostStore.getNotifyOnFinish())
    val notifyOnFinish: StateFlow<Boolean> = _notifyOnFinish.asStateFlow()

    private val _bgMonitor = MutableStateFlow(hostStore.getBgMonitor())
    val bgMonitor: StateFlow<Boolean> = _bgMonitor.asStateFlow()

    private val _autoCheckUpdates = MutableStateFlow(hostStore.getAutoCheckUpdates())
    val autoCheckUpdates: StateFlow<Boolean> = _autoCheckUpdates.asStateFlow()

    private val _uiPrefs = MutableStateFlow(hostStore.getUiPrefs())
    val uiPrefs: StateFlow<UiPrefs> = _uiPrefs.asStateFlow()

    private val _config = MutableStateFlow<ConfigResponse?>(null)
    val config: StateFlow<ConfigResponse?> = _config.asStateFlow()

    private val _storageStats = MutableStateFlow<StorageStats?>(null)
    val storageStats: StateFlow<StorageStats?> = _storageStats.asStateFlow()

    private val _cloudStatus = MutableStateFlow<CloudStatus?>(null)
    val cloudStatus: StateFlow<CloudStatus?> = _cloudStatus.asStateFlow()

    private val _prompts = MutableStateFlow<List<PromptItem>>(emptyList())
    val prompts: StateFlow<List<PromptItem>> = _prompts.asStateFlow()

    private val _quota = MutableStateFlow(JsonObject(emptyMap()))
    val quota: StateFlow<JsonObject> = _quota.asStateFlow()

    private val _runs = MutableStateFlow<List<RunSummary>>(emptyList())
    val runs: StateFlow<List<RunSummary>> = _runs.asStateFlow()

    private val _suites = MutableStateFlow<List<SuiteSummary>>(emptyList())
    val suites: StateFlow<List<SuiteSummary>> = _suites.asStateFlow()

    private val _folders = MutableStateFlow<List<FolderInfo>>(emptyList())
    val folders: StateFlow<List<FolderInfo>> = _folders.asStateFlow()

    private val _tags = MutableStateFlow<List<TagInfo>>(emptyList())
    val tags: StateFlow<List<TagInfo>> = _tags.asStateFlow()

    private val _history = MutableStateFlow<List<HistoryRow>>(emptyList())
    val history: StateFlow<List<HistoryRow>> = _history.asStateFlow()

    private val _runDetails = MutableStateFlow<Map<String, RunDetail>>(emptyMap())
    val runDetails: StateFlow<Map<String, RunDetail>> = _runDetails.asStateFlow()

    private val _suiteDetails = MutableStateFlow<Map<String, SuiteDetail>>(emptyMap())
    val suiteDetails: StateFlow<Map<String, SuiteDetail>> = _suiteDetails.asStateFlow()

    private val _arenaStates = MutableStateFlow<Map<String, ArenaStateResponse>>(emptyMap())
    val arenaStates: StateFlow<Map<String, ArenaStateResponse>> = _arenaStates.asStateFlow()

    private val _arenaLeaderboard = MutableStateFlow<ArenaGlobalResponse?>(null)
    val arenaLeaderboard: StateFlow<ArenaGlobalResponse?> = _arenaLeaderboard.asStateFlow()

    private val _gitRepos = MutableStateFlow<List<GitRepoInfo>>(emptyList())
    val gitRepos: StateFlow<List<GitRepoInfo>> = _gitRepos.asStateFlow()

    private val _schedules = MutableStateFlow<List<ScheduledJob>>(emptyList())
    val schedules: StateFlow<List<ScheduledJob>> = _schedules.asStateFlow()

    private val _presets = MutableStateFlow<List<PresetInfo>>(emptyList())
    val presets: StateFlow<List<PresetInfo>> = _presets.asStateFlow()

    // Últimas linhas de log ao vivo por "${runId}/${instId}"
    private val _liveLogs = MutableStateFlow<Map<String, List<String>>>(emptyMap())
    val liveLogs: StateFlow<Map<String, List<String>>> = _liveLogs.asStateFlow()

    private val _isRefreshing = MutableStateFlow(false)
    val isRefreshing: StateFlow<Boolean> = _isRefreshing.asStateFlow()

    // Pré-preenchimento ao clicar em "Reusar configuração" de um benchmark
    private val _reuseDraft = MutableStateFlow<RunDetail?>(null)
    val reuseDraft: StateFlow<RunDetail?> = _reuseDraft.asStateFlow()

    init {
        // Quando conectar (LAN ou Relay), sincroniza imediatamente o estado completo
        scope.launch {
            var wasConnected = false
            connectionState.collect { st ->
                if (st.isConnected && !wasConnected) {
                    wasConnected = true
                    refreshAll()
                    if (st.mode == ConnectionMode.RELAY) transport.measureRelayPing()
                } else if (!st.isConnected) {
                    wasConnected = false
                }
            }
        }

        // Consome eventos em tempo real do PC (LAN SSE ou Relay E2E)
        scope.launch {
            transport.events.collect { evt -> handleEvent(evt) }
        }

        // Conecta automaticamente se já houver PC pareado
        _activeHost.value?.let { host ->
            transport.connect(host, _transportPref.value)
        }

        // Verifica atualizações do app Android nas GitHub Releases ao abrir
        if (_autoCheckUpdates.value) {
            scope.launch { runCatching { updater.checkForUpdates() } }
        }
    }

    private fun handleEvent(evt: RealtimeEvent) {
        when (evt.type) {
            "instance" -> {
                val runId = evt.runId ?: return
                val inst = evt.instance ?: return
                _runDetails.update { map ->
                    val existing = map[runId] ?: return@update map
                    val updatedList = existing.instances.map { if (it.id == inst.id) inst else it }
                    map + (runId to existing.copy(instances = updatedList))
                }
                _runs.update { list ->
                    list.map { r ->
                        if (r.id != runId) r else r.copy(
                            instances = r.instances.map { if (it.id == inst.id) it.copy(status = inst.status) else it }
                        )
                    }
                }
                if (inst.status in setOf("done", "error", "cancelled", "timeout")) {
                    scope.launch { runCatching { refreshRunsAndSuites() } }
                }
                syncMonitorService()
            }

            "runs", "run" -> {
                scope.launch {
                    runCatching { refreshRunsAndSuites() }
                    evt.runId?.let { id ->
                        if (_runDetails.value.containsKey(id)) runCatching { loadRunDetail(id) }
                    }
                }
            }

            "folders" -> {
                scope.launch { runCatching { _folders.value = api.getFolders().folders } }
            }

            "tags" -> {
                scope.launch {
                    runCatching { _tags.value = api.getTags().tags }
                    runCatching { refreshRunsAndSuites() }
                }
            }

            "quota" -> {
                scope.launch { runCatching { _quota.value = api.getQuota() } }
            }

            "models", "reload" -> {
                scope.launch { runCatching { refreshAll() } }
            }

            "log" -> {
                val runId = evt.runId ?: return
                val instId = evt.instanceId ?: return
                val line = evt.line ?: return
                val key = "$runId/$instId"
                _liveLogs.update { map ->
                    val cur = map[key].orEmpty()
                    val next = if (cur.size >= 400) cur.drop(cur.size - 399) + line else cur + line
                    map + (key to next)
                }
            }

            "run_finished" -> {
                val runId = evt.runId ?: return
                if (_notifyOnFinish.value) {
                    NotificationHelper.notifyRunFinished(
                        appContext,
                        runId = runId,
                        name = evt.name.orEmpty(),
                        done = evt.done ?: 0,
                        failed = evt.failed ?: 0,
                        total = evt.total ?: 0,
                    )
                }
                scope.launch {
                    runCatching { refreshRunsAndSuites() }
                    if (_runDetails.value.containsKey(runId)) runCatching { loadRunDetail(runId) }
                }
            }

            "suite_finished" -> {
                val suiteId = evt.suiteId ?: return
                if (_notifyOnFinish.value) {
                    NotificationHelper.notifySuiteFinished(appContext, suiteId, evt.name.orEmpty())
                }
                scope.launch {
                    runCatching { refreshRunsAndSuites() }
                    if (_suiteDetails.value.containsKey(suiteId)) runCatching { loadSuiteDetail(suiteId) }
                }
            }

            "guardrail_alert" -> {
                val alert = evt.alert ?: return
                if (_notifyOnFinish.value || alert.severity == "danger") {
                    NotificationHelper.notifyGuardrailAlert(appContext, alert)
                }
                scope.launch {
                    runCatching { refreshRunsAndSuites() }
                    alert.runId?.let { id ->
                        if (_runDetails.value.containsKey(id)) runCatching { loadRunDetail(id) }
                    }
                    alert.suiteId?.let { sid ->
                        if (_suiteDetails.value.containsKey(sid)) runCatching { loadSuiteDetail(sid) }
                    }
                }
            }

            "arena" -> {
                val runId = evt.runId
                scope.launch {
                    if (runId != null && _arenaStates.value.containsKey(runId)) {
                        runCatching { loadRunArena(runId) }
                    }
                    runCatching { loadArenaLeaderboard() }
                }
            }

            "schedules", "schedule_started", "schedule_waiting", "schedule_paused", "schedule_done", "schedule_failed", "schedule_resumed" -> {
                if (evt.jobs != null) {
                    _schedules.value = evt.jobs
                } else {
                    scope.launch { runCatching { _schedules.value = api.listSchedules().jobs } }
                }
                scope.launch { runCatching { refreshRunsAndSuites() } }
            }

            "git_repos" -> {
                scope.launch { runCatching { _gitRepos.value = api.listGitRepos().repos } }
            }

            "presets" -> {
                scope.launch { runCatching { _presets.value = api.listPresets().presets } }
            }

            "active_changed" -> {
                syncMonitorService(evt.count)
            }
        }
    }

    private val monitorSyncLock = Any()

    private fun syncMonitorService(explicitActiveCount: Int? = null) {
        synchronized(monitorSyncLock) {
            val activeFromRuns = _runs.value
                .filter { it.isRunning }
                .associate { r ->
                    r.id to r.instances.count { it.status == "running" || it.status == "queued" }
                }
            val activeFromDetails = _runDetails.value.values
                .filter { it.isRunning }
                .associate { d ->
                    d.id to d.instances.count { it.isActive() }
                }
            val mergedIds = activeFromRuns.keys + activeFromDetails.keys
            val computedActiveCount = mergedIds.sumOf { id ->
                maxOf(activeFromRuns[id] ?: 0, activeFromDetails[id] ?: 0)
            }
            val activeCount = explicitActiveCount ?: computedActiveCount
            if (_bgMonitor.value && activeCount > 0 && connectionState.value.isConnected) {
                val first = _runs.value.firstOrNull { it.isRunning }?.displayName()
                    ?: _runDetails.value.values.firstOrNull { it.isRunning }?.displayName()
                    ?: "Benchmarks no PC"
                CrucibleMonitorService.startOrUpdate(
                    appContext,
                    title = "Crucible · $activeCount em execução",
                    subtitle = "$first · ${connectionState.value.summaryText()}",
                )
            } else {
                CrucibleMonitorService.stop(appContext)
            }
        }
    }

    // ---------------- HOSTS, PREFERÊNCIAS & ATUALIZAÇÕES ----------------

    suspend fun pairWithCode(code: String, deviceName: String? = null): HostProfile {
        val profile = transport.pairWithCode(code, deviceName)
        hostStore.upsertHost(profile)
        _hosts.value = hostStore.listHosts()
        _activeHost.value = profile
        transport.connect(profile, _transportPref.value)
        return profile
    }

    fun selectHost(hostId: String) {
        val host = _hosts.value.firstOrNull { it.hostId == hostId } ?: return
        hostStore.setActiveHostId(hostId)
        _activeHost.value = host
        clearCachedRemoteData()
        transport.connect(host, _transportPref.value)
    }

    fun removeHost(hostId: String) {
        val wasActive = _activeHost.value?.hostId == hostId
        hostStore.removeHost(hostId)
        _hosts.value = hostStore.listHosts()
        val next = hostStore.getActiveHost()
        _activeHost.value = next
        if (wasActive) {
            clearCachedRemoteData()
            CrucibleMonitorService.stop(appContext)
            if (next != null) transport.connect(next, _transportPref.value) else transport.disconnect()
        }
    }

    fun reconnectNow() {
        val host = _activeHost.value ?: return
        transport.connect(host, _transportPref.value)
    }

    fun setTransportPref(pref: TransportPreference) {
        hostStore.setTransportPref(pref)
        _transportPref.value = pref
        _activeHost.value?.let { transport.connect(it, pref) }
    }

    fun setThemePref(pref: ThemePreference) {
        hostStore.setThemePref(pref)
        _themePref.value = pref
    }

    fun setNotifyOnFinish(enabled: Boolean) {
        hostStore.setNotifyOnFinish(enabled)
        _notifyOnFinish.value = enabled
    }

    fun setBgMonitor(enabled: Boolean) {
        hostStore.setBgMonitor(enabled)
        _bgMonitor.value = enabled
        syncMonitorService()
    }

    fun setAutoCheckUpdates(enabled: Boolean) {
        hostStore.setAutoCheckUpdates(enabled)
        _autoCheckUpdates.value = enabled
    }

    fun updateUiPrefs(transform: (UiPrefs) -> UiPrefs) {
        val next = transform(_uiPrefs.value)
        _uiPrefs.value = next
        hostStore.setUiPrefs(next)
        if (connectionState.value.isConnected) {
            scope.launch { runCatching { api.patchUiPrefs(next) } }
        }
    }

    suspend fun checkAppUpdates(): UpdateState = updater.checkForUpdates()
    suspend fun downloadAppUpdate(release: AndroidReleaseInfo): UpdateState = updater.downloadUpdate(release)
    suspend fun installAppUpdate(
        apkPath: String,
        release: AndroidReleaseInfo? = null,
    ): InstallLaunchResult = updater.launchInstall(apkPath, release)

    fun setReuseDraft(run: RunDetail?) {
        _reuseDraft.value = run
    }

    private fun clearCachedRemoteData() {
        _config.value = null
        _storageStats.value = null
        _cloudStatus.value = null
        _prompts.value = emptyList()
        _quota.value = JsonObject(emptyMap())
        _runs.value = emptyList()
        _suites.value = emptyList()
        _folders.value = emptyList()
        _tags.value = emptyList()
        _history.value = emptyList()
        _runDetails.value = emptyMap()
        _suiteDetails.value = emptyMap()
        _gitRepos.value = emptyList()
        _schedules.value = emptyList()
        _presets.value = emptyList()
        _liveLogs.value = emptyMap()
    }

    // ---------------- CARREGAMENTO E AÇÕES ----------------

    suspend fun refreshAll() {
        if (!connectionState.value.isConnected) return
        _isRefreshing.value = true
        try {
            coroutineScope {
                val cfgDef = async { runCatching { api.getConfig() }.getOrNull() }
                val promptsDef = async { runCatching { api.getPrompts() }.getOrNull() }
                val runsDef = async { runCatching { refreshRunsAndSuites() } }
                val foldersDef = async { runCatching { api.getFolders() }.getOrNull() }
                val tagsDef = async { runCatching { api.getTags() }.getOrNull() }
                val gitDef = async { runCatching { api.listGitRepos() }.getOrNull() }
                val schedDef = async { runCatching { api.listSchedules() }.getOrNull() }
                val presetsDef = async { runCatching { api.listPresets() }.getOrNull() }

                cfgDef.await()?.let { cfg ->
                    _config.value = cfg
                    _quota.value = cfg.quota
                    if (cfg.settings.containsKey("mm.prefs")) {
                        val synced = UiPrefs.fromSettingsMap(cfg.settings)
                        _uiPrefs.value = synced
                        hostStore.setUiPrefs(synced)
                    }
                }
                promptsDef.await()?.let { _prompts.value = it }
                runsDef.await()
                foldersDef.await()?.let { _folders.value = it.folders }
                tagsDef.await()?.let { _tags.value = it.tags }
                gitDef.await()?.let { _gitRepos.value = it.repos }
                schedDef.await()?.let { _schedules.value = it.jobs }
                presetsDef.await()?.let { _presets.value = it.presets }
            }
        } finally {
            _isRefreshing.value = false
        }
    }

    suspend fun refreshSettingsData() {
        if (!connectionState.value.isConnected) return
        runCatching { api.getConfig() }.onSuccess { cfg ->
            _config.value = cfg
            _quota.value = cfg.quota
            if (cfg.settings.containsKey("mm.prefs")) {
                val synced = UiPrefs.fromSettingsMap(cfg.settings)
                _uiPrefs.value = synced
                hostStore.setUiPrefs(synced)
            }
        }
        runCatching { api.getStorage() }.onSuccess { _storageStats.value = it }
        runCatching { api.getCloudStatus() }.onSuccess { _cloudStatus.value = it }
    }

    suspend fun syncPricing(): PricingSyncResponse {
        val res = api.syncPricing()
        _config.update { cfg -> cfg?.copy(pricing = res.pricing ?: cfg.pricing) }
        return res
    }

    suspend fun refreshRunsAndSuites() {
        if (!connectionState.value.isConnected) return
        runCatching { api.getRuns() }.onSuccess { _runs.value = it }
        runCatching { api.getSuites() }.onSuccess { _suites.value = it }
        syncMonitorService()
    }

    suspend fun refreshHistory() {
        if (!connectionState.value.isConnected) return
        runCatching { api.getQuota() }.onSuccess { _quota.value = it }
        runCatching { api.getHistory() }.onSuccess { _history.value = it.rows }
    }

    suspend fun loadRunDetail(runId: String): RunDetail {
        val detail = api.getRun(runId)
        _runDetails.update { it + (runId to detail) }
        return detail
    }

    suspend fun loadSuiteDetail(suiteId: String): SuiteDetail {
        val detail = api.getSuite(suiteId)
        _suiteDetails.update { it + (suiteId to detail) }
        return detail
    }

    suspend fun loadLog(runId: String, instId: String): List<String> {
        val raw = api.getLog(runId, instId)
        val lines = if (raw.isBlank()) emptyList() else raw.lines()
        _liveLogs.update { it + ("$runId/$instId" to lines.takeLast(600)) }
        return lines
    }

    suspend fun loadTimeline(runId: String, instId: String): TimelineResponse = api.getTimeline(runId, instId)
    suspend fun loadFiles(runId: String, instId: String): List<FileEntry> = api.getFiles(runId, instId)
    suspend fun fetchPreviewAsset(runId: String, instId: String, relPath: String): TransportResponse =
        api.fetchRunFile(runId, instId, relPath)

    suspend fun estimate(req: CreateRunRequest): EstimateResponse = api.estimate(req)

    suspend fun createRun(req: CreateRunRequest): RunDetail {
        val run = api.createRun(req)
        _runDetails.update { it + (run.id to run) }
        val summary = RunSummary(
            id = run.id,
            name = run.name,
            title = run.title,
            prompt = run.prompt,
            createdAt = run.createdAt,
            suiteId = run.suiteId,
            held = run.held,
            workspacePurged = run.workspacePurged,
            instances = run.instances.map { RunListInstance(id = it.id, status = it.status) },
            tags = run.tags,
        )
        _runs.update { list -> listOf(summary) + list.filterNot { it.id == run.id } }
        runCatching { refreshRunsAndSuites() }
        return run
    }

    suspend fun createSuite(req: CreateSuiteRequest): SuiteDetail {
        val suite = api.createSuite(req)
        _suiteDetails.update { it + (suite.id to suite) }
        runCatching { refreshRunsAndSuites() }
        return suite
    }

    suspend fun cancelInstance(runId: String, instId: String) {
        api.cancelInstance(runId, instId)
        runCatching { loadRunDetail(runId) }
    }

    suspend fun retryInstance(runId: String, instId: String) {
        api.retryInstance(runId, instId)
        runCatching { loadRunDetail(runId) }
    }

    suspend fun rerunInstance(runId: String, instId: String) {
        api.rerunInstance(runId, instId)
        runCatching { loadRunDetail(runId) }
    }

    suspend fun verifyInstance(runId: String, instId: String) {
        api.verifyInstance(runId, instId)
        runCatching { loadRunDetail(runId) }
    }

    suspend fun rateInstance(runId: String, instId: String, req: RateRequest) {
        api.rateInstance(runId, instId, req)
        runCatching { loadRunDetail(runId) }
    }

    suspend fun renameRun(runId: String, name: String) {
        api.renameRun(runId, name)
        runCatching { loadRunDetail(runId); refreshRunsAndSuites() }
    }

    suspend fun resumeRun(runId: String, ignoreBudget: Boolean = false) {
        api.resumeRun(runId, ignoreBudget)
        runCatching { loadRunDetail(runId); refreshRunsAndSuites() }
    }

    suspend fun ackAlert(runId: String, alertId: String) {
        api.ackAlert(alertId)
        runCatching { loadRunDetail(runId); refreshRunsAndSuites() }
    }

    suspend fun loadRunArena(runId: String): ArenaStateResponse {
        val res = api.getRunArena(runId)
        _arenaStates.update { it + (runId to res) }
        return res
    }

    suspend fun submitArenaVote(runId: String, req: ArenaVoteRequest): ArenaStateResponse {
        val res = api.submitArenaVote(runId, req)
        _arenaStates.update { it + (runId to res) }
        return res
    }

    suspend fun deleteArenaVote(runId: String, voteId: String): ArenaStateResponse {
        val res = api.deleteArenaVote(runId, voteId)
        _arenaStates.update { it + (runId to res) }
        return res
    }

    suspend fun loadArenaLeaderboard(
        provider: String = "",
        category: String = "",
        period: String = "",
        tag: String = "",
    ): ArenaGlobalResponse {
        val res = api.getArenaLeaderboard(provider, category, period, tag)
        _arenaLeaderboard.value = res
        return res
    }

    suspend fun purgeRunWorkspace(runId: String) {
        api.purgeRunWorkspace(runId)
        runCatching { loadRunDetail(runId); refreshRunsAndSuites() }
    }

    suspend fun deleteRun(runId: String) {
        api.deleteRun(runId)
        _runDetails.update { it - runId }
        _arenaStates.update { it - runId }
        runCatching { refreshRunsAndSuites() }
    }

    suspend fun shareRun(runId: String, req: ShareRequest): ShareInfo {
        val share = api.shareRun(runId, req)
        runCatching { loadRunDetail(runId) }
        return share
    }

    suspend fun cancelSuite(suiteId: String) {
        api.cancelSuite(suiteId)
        runCatching { loadSuiteDetail(suiteId); refreshRunsAndSuites() }
    }

    suspend fun resumeSuite(suiteId: String, ignoreBudget: Boolean = false) {
        api.resumeSuite(suiteId, ignoreBudget)
        runCatching { loadSuiteDetail(suiteId); refreshRunsAndSuites() }
    }

    suspend fun deleteSuite(suiteId: String) {
        api.deleteSuite(suiteId)
        _suiteDetails.update { it - suiteId }
        runCatching { refreshRunsAndSuites() }
    }

    suspend fun recheckProviders() {
        api.recheckProviders()
        refreshAll()
    }

    suspend fun setRunTags(runId: String, tags: List<String>) {
        api.setRunTags(runId, tags)
        runCatching { _tags.value = api.getTags().tags }
        runCatching { loadRunDetail(runId); refreshRunsAndSuites() }
    }

    suspend fun setSuiteTags(suiteId: String, tags: List<String>) {
        api.setSuiteTags(suiteId, tags)
        runCatching { _tags.value = api.getTags().tags }
        runCatching { loadSuiteDetail(suiteId); refreshRunsAndSuites() }
    }

    suspend fun createSchedule(req: CreateScheduleRequest): ScheduledJob {
        val job = api.createSchedule(req)
        runCatching { _schedules.value = api.listSchedules().jobs }
        return job
    }

    suspend fun pauseSchedule(id: String) {
        api.pauseSchedule(id)
        runCatching { _schedules.value = api.listSchedules().jobs }
    }

    suspend fun resumeSchedule(id: String) {
        api.resumeSchedule(id)
        runCatching { _schedules.value = api.listSchedules().jobs }
    }

    suspend fun runScheduleNow(id: String) {
        api.runScheduleNow(id)
        runCatching { _schedules.value = api.listSchedules().jobs; refreshRunsAndSuites() }
    }

    suspend fun cancelSchedule(id: String) {
        api.cancelSchedule(id)
        runCatching { _schedules.value = api.listSchedules().jobs; refreshRunsAndSuites() }
    }

    suspend fun deleteSchedule(id: String) {
        api.deleteSchedule(id)
        runCatching { _schedules.value = api.listSchedules().jobs }
    }

    // ---------------- ONDA 5: PRESETS, DIFF, RELATÓRIO E SHARES ----------------

    suspend fun refreshPresets(): List<PresetInfo> {
        val list = api.listPresets().presets
        _presets.value = list
        return list
    }

    suspend fun createPreset(req: CreatePresetRequest): PresetInfo {
        val preset = api.createPreset(req)
        runCatching { refreshPresets() }
        return preset
    }

    suspend fun deletePreset(presetId: String) {
        api.deletePreset(presetId)
        runCatching { refreshPresets() }
    }

    suspend fun quickRunPreset(presetId: String, req: QuickRunPresetRequest): QuickRunPresetResponse {
        val res = api.quickRunPreset(presetId, req)
        res.run?.let { r -> _runDetails.update { it + (r.id to r) } }
        res.suite?.let { s -> _suiteDetails.update { it + (s.id to s) } }
        runCatching { refreshRunsAndSuites() }
        runCatching { refreshPresets() }
        return res
    }

    suspend fun getRunDiffManifest(
        runId: String,
        a: String,
        b: String,
        onlyChanged: Boolean = false,
    ): DiffManifestResponse = api.getRunDiffManifest(runId, a, b, onlyChanged)

    suspend fun getRunDiffFile(
        runId: String,
        a: String,
        b: String,
        file: String,
    ): DiffFileResponse = api.getRunDiffFile(runId, a, b, file)

    suspend fun getGitDiff(runId: String, instId: String): GitDiffResponse =
        api.getGitDiff(runId, instId)

    suspend fun fetchReportMarkdown(runId: String, blind: Boolean): String =
        api.getReportMarkdown(runId, blind)

    suspend fun getShareVotes(runId: String, shareId: String): ShareVotesResponse =
        api.getShareVotes(runId, shareId)

    suspend fun revokeShare(runId: String, shareId: String): ShareInfo {
        val updated = api.revokeShare(runId, shareId)
        runCatching { loadRunDetail(runId) }
        return updated
    }
}
