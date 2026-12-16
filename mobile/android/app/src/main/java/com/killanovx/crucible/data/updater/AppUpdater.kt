package com.killanovx.crucible.data.updater

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.killanovx.crucible.BuildConfig
import com.killanovx.crucible.data.crypto.E2eCrypto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

@Serializable
data class GithubReleaseAsset(
    val name: String = "",
    @SerialName("browser_download_url") val browserDownloadUrl: String = "",
    val size: Long = 0L,
)

@Serializable
data class GithubRelease(
    @SerialName("tag_name") val tagName: String = "",
    val name: String = "",
    val body: String = "",
    val draft: Boolean = false,
    val prerelease: Boolean = false,
    @SerialName("published_at") val publishedAt: String = "",
    @SerialName("html_url") val htmlUrl: String = "",
    val assets: List<GithubReleaseAsset> = emptyList(),
)

data class AndroidReleaseInfo(
    val tagName: String,
    val version: String,
    val title: String,
    val notes: String,
    val publishedAt: String,
    val htmlUrl: String,
    val apkName: String,
    val apkUrl: String,
    val apkSizeBytes: Long,
)

sealed interface ReleaseNoteBlock {
    data class Heading(val text: String) : ReleaseNoteBlock
    data class Bullet(val text: String, val nested: Boolean = false) : ReleaseNoteBlock
    data class Paragraph(val text: String) : ReleaseNoteBlock
}

sealed interface UpdateState {
    data object Idle : UpdateState
    data object Checking : UpdateState
    data class UpToDate(val checkedAtMs: Long, val currentRelease: AndroidReleaseInfo? = null) : UpdateState
    data class Available(val release: AndroidReleaseInfo) : UpdateState
    data class Downloading(
        val release: AndroidReleaseInfo,
        val progressPercent: Int,
        val bytesRead: Long,
        val totalBytes: Long,
    ) : UpdateState
    data class ReadyToInstall(
        val release: AndroidReleaseInfo,
        val apkPath: String,
        val notice: String? = null,
    ) : UpdateState
    data class Installing(
        val release: AndroidReleaseInfo,
        val apkPath: String,
        val awaitingUserConfirmation: Boolean = false,
    ) : UpdateState
    data class Error(val message: String) : UpdateState
}

sealed interface InstallLaunchResult {
    data object Launched : InstallLaunchResult
    data class NeedsUnknownSourcesPermission(val settingsIntent: Intent) : InstallLaunchResult
    data class Failed(val message: String) : InstallLaunchResult
}

sealed interface PackageInstallOutcome {
    data object PendingUserAction : PackageInstallOutcome
    data object Success : PackageInstallOutcome
    data class Aborted(val message: String) : PackageInstallOutcome
    data class Failure(val message: String) : PackageInstallOutcome
}

/**
 * Verificador e instalador de atualizações do app Android diretamente das GitHub Releases (`android-v*`)
 * utilizando `PackageInstaller.Session` nativo.
 */
class AppUpdater(context: Context) {
    private val appContext = context.applicationContext
    private val json = E2eCrypto.json

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val _state = MutableStateFlow<UpdateState>(UpdateState.Idle)
    val state: StateFlow<UpdateState> = _state.asStateFlow()

    private val _recentReleases = MutableStateFlow<List<AndroidReleaseInfo>>(emptyList())
    val recentReleases: StateFlow<List<AndroidReleaseInfo>> = _recentReleases.asStateFlow()

    @Volatile
    private var lastInstallRelease: AndroidReleaseInfo? = null

    @Volatile
    private var lastInstallApkPath: String? = null

    val currentVersion: String get() = BuildConfig.VERSION_NAME

    suspend fun checkForUpdates(): UpdateState = withContext(Dispatchers.IO) {
        _state.value = UpdateState.Checking
        try {
            val req = Request.Builder()
                .url(RELEASES_API_URL)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "Crucible-Android/${BuildConfig.VERSION_NAME}")
                .get()
                .build()

            val rawBody = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val msg = if (resp.code == 403 || resp.code == 429) {
                        "Limite temporário da API do GitHub atingido. Tente novamente em alguns minutos."
                    } else {
                        "GitHub respondeu HTTP ${resp.code} ao buscar atualizações."
                    }
                    val err = UpdateState.Error(msg)
                    _state.value = err
                    return@withContext err
                }
                resp.body?.string().orEmpty()
            }

            val releases = json.decodeFromString<List<GithubRelease>>(rawBody)
            val allAndroid = listAndroidReleases(releases)
            _recentReleases.value = allAndroid.take(8)
            val candidate = selectLatestAndroidRelease(releases, BuildConfig.VERSION_NAME)
            val next = if (candidate != null) {
                val cachedApk = apkFileFor(candidate)
                if (cachedApk.exists() && (candidate.apkSizeBytes <= 0L || cachedApk.length() == candidate.apkSizeBytes)) {
                    UpdateState.ReadyToInstall(candidate, cachedApk.absolutePath)
                } else {
                    UpdateState.Available(candidate)
                }
            } else {
                val current = allAndroid.firstOrNull { compareSemver(it.version, BuildConfig.VERSION_NAME) == 0 }
                    ?: allAndroid.firstOrNull()
                UpdateState.UpToDate(System.currentTimeMillis(), current)
            }
            _state.value = next
            next
        } catch (e: Exception) {
            val err = UpdateState.Error(e.message ?: "Não foi possível verificar atualizações.")
            _state.value = err
            err
        }
    }

    suspend fun downloadUpdate(release: AndroidReleaseInfo): UpdateState = withContext(Dispatchers.IO) {
        _state.value = UpdateState.Downloading(release, 0, 0L, release.apkSizeBytes)
        val dir = updatesDir()
        dir.mkdirs()
        // Limpa APKs antigos antes de baixar o novo
        dir.listFiles()?.forEach { f ->
            if (f.name != apkFileName(release)) runCatching { f.delete() }
        }

        val targetFile = apkFileFor(release)
        val tempFile = File(dir, "${targetFile.name}.part")

        try {
            val req = Request.Builder()
                .url(release.apkUrl)
                .header("User-Agent", "Crucible-Android/${BuildConfig.VERSION_NAME}")
                .get()
                .build()

            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val err = UpdateState.Error("Falha ao baixar APK (HTTP ${resp.code}).")
                    _state.value = err
                    return@withContext err
                }
                val body = resp.body ?: run {
                    val err = UpdateState.Error("Resposta vazia ao baixar o APK.")
                    _state.value = err
                    return@withContext err
                }
                val total = body.contentLength().takeIf { it > 0L } ?: release.apkSizeBytes
                var readTotal = 0L
                var lastPct = -1
                val buffer = ByteArray(16 * 1024)

                body.byteStream().use { input ->
                    FileOutputStream(tempFile).use { output ->
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            output.write(buffer, 0, n)
                            readTotal += n
                            val pct = if (total > 0L) ((readTotal * 100L) / total).toInt().coerceIn(0, 100) else 0
                            if (pct != lastPct) {
                                lastPct = pct
                                _state.value = UpdateState.Downloading(release, pct, readTotal, total)
                            }
                        }
                        output.flush()
                    }
                }
            }

            if (targetFile.exists()) targetFile.delete()
            if (!tempFile.renameTo(targetFile)) {
                tempFile.copyTo(targetFile, overwrite = true)
                tempFile.delete()
            }

            val ready = UpdateState.ReadyToInstall(release, targetFile.absolutePath)
            _state.value = ready
            ready
        } catch (e: Exception) {
            runCatching { tempFile.delete() }
            val err = UpdateState.Error("Erro no download: ${e.message ?: "falha de rede"}")
            _state.value = err
            err
        }
    }

    suspend fun launchInstall(
        apkPath: String,
        release: AndroidReleaseInfo? = null,
    ): InstallLaunchResult = withContext(Dispatchers.IO) {
        val file = File(apkPath)
        if (!file.exists()) {
            return@withContext InstallLaunchResult.Failed("Arquivo de atualização não encontrado. Baixe novamente.")
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !appContext.packageManager.canRequestPackageInstalls()) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${appContext.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return@withContext InstallLaunchResult.NeedsUnknownSourcesPermission(intent)
        }

        val activeRelease = release ?: resolveCurrentRelease()
        lastInstallRelease = activeRelease
        lastInstallApkPath = apkPath
        if (activeRelease != null) {
            _state.value = UpdateState.Installing(
                release = activeRelease,
                apkPath = apkPath,
                awaitingUserConfirmation = false,
            )
        }

        var session: PackageInstaller.Session? = null
        try {
            val installer = appContext.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(appContext.packageName)
                val sizeBytes = file.length()
                if (sizeBytes > 0L) setSize(sizeBytes)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
            }

            val sessionId = installer.createSession(params)
            session = installer.openSession(sessionId)

            FileInputStream(file).use { input ->
                session.openWrite("crucible-update.apk", 0L, file.length()).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                    }
                    session.fsync(output)
                }
            }

            val callbackIntent = Intent(appContext, UpdateInstallReceiver::class.java).apply {
                action = ACTION_INSTALL_RESULT
                putExtra(EXTRA_APK_PATH, apkPath)
            }
            val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val statusPendingIntent = PendingIntent.getBroadcast(
                appContext,
                sessionId,
                callbackIntent,
                pendingFlags,
            )

            session.commit(statusPendingIntent.intentSender)
            InstallLaunchResult.Launched
        } catch (e: Exception) {
            runCatching { session?.abandon() }
            val msg = "Não foi possível preparar a instalação: ${e.message ?: "erro desconhecido"}"
            if (activeRelease != null && file.exists()) {
                _state.value = UpdateState.ReadyToInstall(activeRelease, apkPath, notice = msg)
            } else {
                _state.value = UpdateState.Error(msg)
            }
            InstallLaunchResult.Failed(msg)
        } finally {
            runCatching { session?.close() }
        }
    }

    internal fun onInstallPendingUserAction() {
        val current = _state.value
        if (current is UpdateState.Installing) {
            _state.value = current.copy(awaitingUserConfirmation = true)
        }
    }

    internal fun onInstallSucceeded(apkPath: String? = null) {
        if (!apkPath.isNullOrBlank()) {
            runCatching { File(apkPath).delete() }
        }
        cleanupCachedApks(appContext)
        _state.value = UpdateState.UpToDate(System.currentTimeMillis(), lastInstallRelease)
    }

    internal fun onInstallAborted(message: String = "Instalação cancelada.", apkPath: String? = null) {
        val release = resolveCurrentRelease()
        val path = apkPath ?: lastInstallApkPath
        if (release != null && !path.isNullOrBlank() && File(path).exists()) {
            _state.value = UpdateState.ReadyToInstall(release, path, notice = message)
        } else {
            _state.value = UpdateState.Error(message)
        }
    }

    internal fun onInstallFailed(status: Int, rawMessage: String? = null, apkPath: String? = null) {
        if (status == PackageInstaller.STATUS_FAILURE_INVALID) {
            val path = apkPath ?: lastInstallApkPath
            if (!path.isNullOrBlank()) runCatching { File(path).delete() }
        }
        val outcome = mapInstallStatus(status, rawMessage)
        val msg = when (outcome) {
            is PackageInstallOutcome.Failure -> outcome.message
            is PackageInstallOutcome.Aborted -> outcome.message
            else -> "Não foi possível concluir a instalação."
        }
        _state.value = UpdateState.Error(msg)
    }

    internal fun onInstallErrorMessage(message: String) {
        _state.value = UpdateState.Error(message)
    }

    private fun resolveCurrentRelease(): AndroidReleaseInfo? {
        return when (val st = _state.value) {
            is UpdateState.ReadyToInstall -> st.release
            is UpdateState.Installing -> st.release
            is UpdateState.Available -> st.release
            is UpdateState.Downloading -> st.release
            else -> lastInstallRelease
        }
    }

    private fun updatesDir(): File = updatesDirFor(appContext)
    private fun apkFileName(release: AndroidReleaseInfo): String = "Crucible-Android-v${release.version}.apk"
    private fun apkFileFor(release: AndroidReleaseInfo): File = File(updatesDir(), apkFileName(release))

    companion object {
        const val REPO_SLUG = "KillanovX/crucible"
        const val RELEASES_API_URL = "https://api.github.com/repos/$REPO_SLUG/releases?per_page=100"
        const val ANDROID_TAG_PREFIX = "android-v"
        const val ACTION_INSTALL_RESULT = "com.killanovx.crucible.ACTION_INSTALL_UPDATE_RESULT"
        const val EXTRA_APK_PATH = "extra_apk_path"

        fun updatesDirFor(context: Context): File = File(context.applicationContext.cacheDir, "updates")

        fun cleanupCachedApks(context: Context) {
            val dir = updatesDirFor(context)
            if (!dir.exists()) return
            dir.listFiles()?.forEach { f ->
                runCatching { f.delete() }
            }
        }

        /**
         * Mapeia o código de status retornado pelo `PackageInstaller` em um resultado amigável em português.
         */
        fun mapInstallStatus(status: Int, rawMessage: String? = null): PackageInstallOutcome {
            val detail = rawMessage?.trim()?.takeIf { it.isNotEmpty() }
            return when (status) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> PackageInstallOutcome.PendingUserAction
                PackageInstaller.STATUS_SUCCESS -> PackageInstallOutcome.Success
                PackageInstaller.STATUS_FAILURE_ABORTED -> PackageInstallOutcome.Aborted("Instalação cancelada.")
                PackageInstaller.STATUS_FAILURE_CONFLICT -> PackageInstallOutcome.Failure(
                    "Conflito de assinatura ou pacote incompatível com a versão instalada. Desinstale a versão anterior se veio de outra origem."
                )
                PackageInstaller.STATUS_FAILURE_STORAGE -> PackageInstallOutcome.Failure(
                    "Espaço insuficiente no dispositivo para instalar a atualização."
                )
                PackageInstaller.STATUS_FAILURE_INVALID -> PackageInstallOutcome.Failure(
                    "Arquivo APK inválido ou corrompido. Baixe a atualização novamente."
                )
                PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> PackageInstallOutcome.Failure(
                    "Esta atualização não é compatível com este dispositivo ou versão do Android."
                )
                PackageInstaller.STATUS_FAILURE_BLOCKED -> PackageInstallOutcome.Failure(
                    "Instalação bloqueada pelo sistema ou por política de segurança do dispositivo."
                )
                PackageInstaller.STATUS_FAILURE_TIMEOUT -> PackageInstallOutcome.Failure(
                    "Tempo limite excedido aguardando a instalação. Tente novamente."
                )
                else -> PackageInstallOutcome.Failure(
                    if (detail != null) "Falha na instalação: $detail"
                    else "Não foi possível concluir a instalação (código $status)."
                )
            }
        }

        /**
         * Extrai a versão numérica de uma tag (`android-v0.2.5` -> `0.2.5`, `v0.2.5` -> `0.2.5`).
         */
        fun normalizeVersion(raw: String): String {
            return raw.trim()
                .removePrefix(ANDROID_TAG_PREFIX)
                .removePrefix("v")
                .substringBefore('-')
                .substringBefore('+')
                .trim()
        }

        /**
         * Compara duas versões semver (`0.2.10` > `0.2.2`). Retorna >0 se `a > b`, <0 se `a < b`, 0 se iguais.
         */
        fun compareSemver(a: String, b: String): Int {
            val pa = normalizeVersion(a).split('.').map { it.toIntOrNull() ?: 0 }
            val pb = normalizeVersion(b).split('.').map { it.toIntOrNull() ?: 0 }
            val len = maxOf(pa.size, pb.size)
            for (i in 0 until len) {
                val va = pa.getOrElse(i) { 0 }
                val vb = pb.getOrElse(i) { 0 }
                if (va != vb) return va.compareTo(vb)
            }
            return 0
        }

        /**
         * Lista todas as releases Android publicadas (`android-v*` com asset `.apk`), ordenadas da mais recente para a mais antiga.
         */
        fun listAndroidReleases(releases: List<GithubRelease>): List<AndroidReleaseInfo> {
            return releases
                .filter { !it.draft && !it.prerelease && it.tagName.startsWith(ANDROID_TAG_PREFIX) }
                .mapNotNull { rel ->
                    val apk = rel.assets.firstOrNull { it.name.endsWith(".apk", ignoreCase = true) && it.browserDownloadUrl.isNotBlank() }
                        ?: return@mapNotNull null
                    val ver = normalizeVersion(rel.tagName)
                    if (ver.isBlank()) return@mapNotNull null
                    AndroidReleaseInfo(
                        tagName = rel.tagName,
                        version = ver,
                        title = rel.name.ifBlank { "Crucible Mobile v$ver" },
                        notes = rel.body.trim(),
                        publishedAt = rel.publishedAt,
                        htmlUrl = rel.htmlUrl,
                        apkName = apk.name,
                        apkUrl = apk.browserDownloadUrl,
                        apkSizeBytes = apk.size,
                    )
                }
                .sortedWith { x, y -> compareSemver(y.version, x.version) }
        }

        /**
         * Escolhe a release Android mais recente (`android-v*` com asset `.apk`) superior a `currentVersion`.
         */
        fun selectLatestAndroidRelease(
            releases: List<GithubRelease>,
            currentVersion: String,
        ): AndroidReleaseInfo? {
            val newest = listAndroidReleases(releases).firstOrNull() ?: return null
            return if (compareSemver(newest.version, currentVersion) > 0) newest else null
        }

        /**
         * Converte Markdown de release notes em blocos estruturados para exibição limpa na UI Compose.
         */
        fun parseReleaseNotes(raw: String): List<ReleaseNoteBlock> {
            if (raw.isBlank()) return emptyList()
            fun cleanInline(s: String): String = s
                .replace(Regex("\\*\\*([^*]+)\\*\\*"), "$1")
                .replace(Regex("`([^`]+)`"), "$1")
                .replace("→", ">")
                .trim()

            val out = mutableListOf<ReleaseNoteBlock>()
            for (rawLine in raw.lineSequence()) {
                val expanded = rawLine.replace("\t", "  ")
                val trimmed = expanded.trim()
                if (trimmed.isEmpty()) continue
                when {
                    trimmed.startsWith("#") -> {
                        val h = cleanInline(trimmed.dropWhile { it == '#' })
                        if (h.isNotEmpty()) out.add(ReleaseNoteBlock.Heading(h))
                    }
                    expanded.startsWith("  - ") || expanded.startsWith("  * ") -> {
                        val b = cleanInline(trimmed.drop(1))
                        if (b.isNotEmpty()) out.add(ReleaseNoteBlock.Bullet(b, nested = true))
                    }
                    trimmed.startsWith("- ") || trimmed.startsWith("* ") -> {
                        val b = cleanInline(trimmed.drop(1))
                        if (b.isNotEmpty()) out.add(ReleaseNoteBlock.Bullet(b, nested = false))
                    }
                    else -> {
                        val p = cleanInline(trimmed)
                        if (p.isNotEmpty()) out.add(ReleaseNoteBlock.Paragraph(p))
                    }
                }
            }
            return out
        }
    }
}
