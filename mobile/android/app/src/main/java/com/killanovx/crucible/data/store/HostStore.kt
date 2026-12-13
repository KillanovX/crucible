package com.killanovx.crucible.data.store

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.killanovx.crucible.data.crypto.E2eCrypto
import com.killanovx.crucible.data.model.HostProfile
import com.killanovx.crucible.data.model.ThemePreference
import com.killanovx.crucible.data.model.TransportPreference
import com.killanovx.crucible.data.model.UiPrefs
import kotlinx.serialization.encodeToString
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Armazenamento criptografado em Android Keystore (AES-256-GCM) para tokens, chaves E2E e hosts pareados,
 * além das preferências locais do app (tema, rota de rede, notificações, auto-update e fallback de UiPrefs).
 */
class HostStore(context: Context) {
    private val prefs = context.getSharedPreferences("crucible_secure_store", Context.MODE_PRIVATE)
    private val json = E2eCrypto.json

    companion object {
        private const val KEY_ALIAS = "crucible_host_store_aes_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val PREF_HOSTS_ENC = "hosts_enc"
        private const val PREF_ACTIVE_HOST = "active_host_id"
        private const val PREF_TRANSPORT = "transport_pref"
        private const val PREF_THEME = "theme_pref"
        private const val PREF_NOTIFY_FINISH = "notify_finish"
        private const val PREF_BG_MONITOR = "bg_monitor"
        private const val PREF_AUTO_CHECK_UPDATES = "auto_check_updates"
        private const val PREF_UI_PREFS_JSON = "ui_prefs_json"
    }

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    private fun encryptBlob(plain: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val ct = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        val ivB64 = Base64.getEncoder().encodeToString(cipher.iv)
        val ctB64 = Base64.getEncoder().encodeToString(ct)
        return "$ivB64.$ctB64"
    }

    private fun decryptBlob(blob: String): String? {
        val parts = blob.split('.')
        if (parts.size != 2) return null
        return try {
            val iv = Base64.getDecoder().decode(parts[0])
            val ct = Base64.getDecoder().decode(parts[1])
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(ct), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    fun listHosts(): List<HostProfile> {
        val enc = prefs.getString(PREF_HOSTS_ENC, null) ?: return emptyList()
        val raw = decryptBlob(enc) ?: return emptyList()
        return try {
            json.decodeFromString<List<HostProfile>>(raw)
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun saveHosts(hosts: List<HostProfile>) {
        val raw = json.encodeToString(hosts)
        prefs.edit().putString(PREF_HOSTS_ENC, encryptBlob(raw)).apply()
    }

    fun upsertHost(profile: HostProfile) {
        val next = listHosts().filterNot { it.hostId == profile.hostId } + profile
        saveHosts(next)
        setActiveHostId(profile.hostId)
    }

    fun removeHost(hostId: String) {
        val next = listHosts().filterNot { it.hostId == hostId }
        saveHosts(next)
        if (getActiveHostId() == hostId) {
            setActiveHostId(next.firstOrNull()?.hostId)
        }
    }

    fun getActiveHostId(): String? = prefs.getString(PREF_ACTIVE_HOST, null)

    fun setActiveHostId(hostId: String?) {
        prefs.edit().apply {
            if (hostId == null) remove(PREF_ACTIVE_HOST) else putString(PREF_ACTIVE_HOST, hostId)
        }.apply()
    }

    fun getActiveHost(): HostProfile? {
        val hosts = listHosts()
        val id = getActiveHostId()
        return hosts.firstOrNull { it.hostId == id } ?: hosts.firstOrNull()
    }

    fun getTransportPref(): TransportPreference {
        val id = prefs.getString(PREF_TRANSPORT, TransportPreference.AUTO.id)
        return TransportPreference.entries.firstOrNull { it.id == id } ?: TransportPreference.AUTO
    }

    fun setTransportPref(pref: TransportPreference) {
        prefs.edit().putString(PREF_TRANSPORT, pref.id).apply()
    }

    fun getThemePref(): ThemePreference {
        val id = prefs.getString(PREF_THEME, ThemePreference.DARK.id)
        return ThemePreference.entries.firstOrNull { it.id == id } ?: ThemePreference.DARK
    }

    fun setThemePref(pref: ThemePreference) {
        prefs.edit().putString(PREF_THEME, pref.id).apply()
    }

    fun getNotifyOnFinish(): Boolean = prefs.getBoolean(PREF_NOTIFY_FINISH, true)
    fun setNotifyOnFinish(enabled: Boolean) = prefs.edit().putBoolean(PREF_NOTIFY_FINISH, enabled).apply()

    fun getBgMonitor(): Boolean = prefs.getBoolean(PREF_BG_MONITOR, true)
    fun setBgMonitor(enabled: Boolean) = prefs.edit().putBoolean(PREF_BG_MONITOR, enabled).apply()

    fun getAutoCheckUpdates(): Boolean = prefs.getBoolean(PREF_AUTO_CHECK_UPDATES, true)
    fun setAutoCheckUpdates(enabled: Boolean) = prefs.edit().putBoolean(PREF_AUTO_CHECK_UPDATES, enabled).apply()

    fun getUiPrefs(): UiPrefs {
        val raw = prefs.getString(PREF_UI_PREFS_JSON, null) ?: return UiPrefs()
        return runCatching { json.decodeFromString<UiPrefs>(raw) }.getOrDefault(UiPrefs())
    }

    fun setUiPrefs(uiPrefs: UiPrefs) {
        prefs.edit().putString(PREF_UI_PREFS_JSON, json.encodeToString(uiPrefs)).apply()
    }
}
