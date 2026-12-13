package com.killanovx.crucible.data.crypto

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

@Serializable
data class EncryptedEnvelope(
    val iv: String,
    val ct: String,
)

/**
 * Criptografia ponta a ponta AES-256-GCM 100% compatível com lib/remote-crypto.js no PC.
 * - IV: 12 bytes aleatórios (base64 padrão)
 * - Tag: 128 bits concatenada ao final do ciphertext (padrão GCM do Java/Android e Node)
 */
object E2eCrypto {
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128
    private val rng = SecureRandom()

    val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        encodeDefaults = true
        explicitNulls = false
    }

    fun decodeKey(keyStr: String): ByteArray {
        val clean = keyStr.trim()
        val bytes = try {
            if (clean.contains('-') || clean.contains('_') || clean.length % 4 != 0) {
                Base64.getUrlDecoder().decode(clean)
            } else {
                Base64.getDecoder().decode(clean)
            }
        } catch (_: IllegalArgumentException) {
            Base64.getUrlDecoder().decode(clean)
        }
        require(bytes.size == 32) { "Chave E2E inválida (esperado 32 bytes, recebido ${bytes.size})." }
        return bytes
    }

    fun normalizeKeyToBase64(keyStr: String): String {
        return Base64.getEncoder().encodeToString(decodeKey(keyStr))
    }

    fun encryptString(plaintext: String, keyB64: String, aad: String = ""): EncryptedEnvelope {
        val key = decodeKey(keyB64)
        val iv = ByteArray(IV_BYTES).also { rng.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, iv))
        if (aad.isNotEmpty()) cipher.updateAAD(aad.toByteArray(Charsets.UTF_8))
        val ct = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        return EncryptedEnvelope(
            iv = Base64.getEncoder().encodeToString(iv),
            ct = Base64.getEncoder().encodeToString(ct),
        )
    }

    fun decryptString(ivB64: String, ctB64: String, keyB64: String, aad: String = ""): String {
        val key = decodeKey(keyB64)
        val iv = Base64.getDecoder().decode(ivB64)
        val ct = Base64.getDecoder().decode(ctB64)
        require(iv.size == IV_BYTES && ct.size >= 16) { "Envelope cifrado inválido ou truncado." }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, iv))
        if (aad.isNotEmpty()) cipher.updateAAD(aad.toByteArray(Charsets.UTF_8))
        return String(cipher.doFinal(ct), Charsets.UTF_8)
    }

    inline fun <reified T> encryptJson(value: T, keyB64: String, aad: String = ""): EncryptedEnvelope {
        return encryptString(json.encodeToString(value), keyB64, aad)
    }

    inline fun <reified T> decryptJson(ivB64: String, ctB64: String, keyB64: String, aad: String = ""): T {
        val plain = decryptString(ivB64, ctB64, keyB64, aad)
        return json.decodeFromString(plain)
    }

    fun decodeBase64UrlToUtf8(input: String): String {
        val trimmed = input.trim()
        val data = if (trimmed.startsWith("crucible://")) {
            val idx = trimmed.indexOf("d=")
            if (idx < 0) error("Código de pareamento inválido.")
            trimmed.substring(idx + 2).substringBefore('&')
        } else {
            trimmed
        }
        return String(Base64.getUrlDecoder().decode(data), Charsets.UTF_8)
    }
}
