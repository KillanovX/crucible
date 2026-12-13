package com.killanovx.crucible.data.transport

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import com.killanovx.crucible.data.crypto.E2eCrypto
import com.killanovx.crucible.data.model.ConnectionMode
import com.killanovx.crucible.data.model.ConnectionState
import com.killanovx.crucible.data.model.HostProfile
import com.killanovx.crucible.data.model.PairCredentials
import com.killanovx.crucible.data.model.PairingPayload
import com.killanovx.crucible.data.model.RealtimeEvent
import com.killanovx.crucible.data.model.TransportPreference
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import java.io.ByteArrayOutputStream
import java.time.Instant
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.min

data class TransportResponse(
    val status: Int,
    val headers: Map<String, String>,
    val body: ByteArray,
) {
    fun bodyUtf8(): String = String(body, Charsets.UTF_8)
    fun contentType(): String = headers.entries.firstOrNull { it.key.equals("content-type", true) }?.value
        ?: "application/octet-stream"
}

@Serializable
private data class PairLanReq(
    val offerId: String,
    val offerSecret: String,
    val deviceName: String,
    val deviceModel: String,
    val platform: String = "android",
)

@Serializable
private data class PairLanResp(
    val ok: Boolean = false,
    val iv: String? = null,
    val ct: String? = null,
    val error: String? = null,
)

@Serializable
private data class RelayReqMsg(
    val op: String = "req",
    val id: String,
    val method: String,
    val path: String,
    val headers: Map<String, String> = emptyMap(),
    val bodyB64: String? = null,
)

private class ChunkAssembly(
    val status: Int,
    val headers: Map<String, String>,
) {
    val stream = ByteArrayOutputStream()
}

/**
 * Motor de transporte duplo do Crucible Mobile:
 * - No Wi-Fi de casa (ou Tailscale): usa HTTP + SSE direto na LAN (latência mínima, previews instantâneos).
 * - Fora de casa no 5G (ou qualquer Wi-Fi externo): alterna automaticamente para WebSocket WSS no Relay
 *   com criptografia ponta a ponta AES-256-GCM (o relay nunca vê prompts, códigos, logs ou tokens).
 */
class CrucibleTransport(context: Context) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val json = E2eCrypto.json

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private val lanProbeClient = OkHttpClient.Builder()
        .connectTimeout(900, TimeUnit.MILLISECONDS)
        .readTimeout(900, TimeUnit.MILLISECONDS)
        .build()

    private val streamClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    private val _connectionState = MutableStateFlow(ConnectionState())
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    private val _events = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 256)
    val events: SharedFlow<RealtimeEvent> = _events.asSharedFlow()

    @Volatile private var currentHost: HostProfile? = null
    @Volatile private var transportPref: TransportPreference = TransportPreference.AUTO
    @Volatile private var activeLanUrl: String? = null
    @Volatile private var lanEventSource: EventSource? = null
    @Volatile private var relayWebSocket: WebSocket? = null
    @Volatile private var relayHostOnline: Boolean = false

    private val pendingRelayRequests = ConcurrentHashMap<String, CompletableDeferred<TransportResponse>>()
    private val chunkAssemblies = ConcurrentHashMap<String, ChunkAssembly>()
    private var connectJob: Job? = null
    private var pingJob: Job? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    init {
        registerNetworkWatcher()
    }

    private fun registerNetworkWatcher() {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                scheduleReconnectSoon(400)
            }

            override fun onLost(network: Network) {
                scheduleReconnectSoon(600)
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val hasWifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                val hasVpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                // Se voltou para o Wi-Fi de casa ou VPN enquanto estava no Relay, tenta promover para LAN direta!
                if ((hasWifi || hasVpn) && _connectionState.value.mode == ConnectionMode.RELAY && transportPref == TransportPreference.AUTO) {
                    scope.launch { tryPromoteToLan() }
                }
            }
        }
        networkCallback = cb
        try {
            cm.registerDefaultNetworkCallback(cb)
        } catch (_: Exception) {
        }
    }

    private fun scheduleReconnectSoon(delayMs: Long) {
        val host = currentHost ?: return
        if (_connectionState.value.mode == ConnectionMode.REVOKED) return
        scope.launch {
            delay(delayMs)
            if (currentHost?.hostId == host.hostId && !_connectionState.value.isConnected) {
                connect(host, transportPref)
            }
        }
    }

    // ---------------- PAREAMENTO (LAN OU RELAY 5G) ----------------

    suspend fun pairWithCode(uriOrCode: String, deviceNameOverride: String? = null): HostProfile = withContext(Dispatchers.IO) {
        val decodedJson = E2eCrypto.decodeBase64UrlToUtf8(uriOrCode)
        val payload = json.decodeFromString<PairingPayload>(decodedJson)
        val deviceModel = listOf(Build.MANUFACTURER, Build.MODEL)
            .filter { it.isNotBlank() }
            .distinct()
            .joinToString(" ")
            .ifBlank { "Android" }
        val deviceName = deviceNameOverride?.trim()?.takeIf { it.isNotBlank() } ?: deviceModel
        val e2eKeyB64 = E2eCrypto.normalizeKeyToBase64(payload.e2eKey)

        var lastError: String? = null

        // 1) Tenta pareamento rápido direto pela LAN / Tailscale
        for (lan in payload.lan) {
            try {
                val cleanLan = lan.trimEnd('/')
                val bodyStr = json.encodeToString(
                    PairLanReq(
                        offerId = payload.offerId,
                        offerSecret = payload.offerSecret,
                        deviceName = deviceName,
                        deviceModel = deviceModel,
                    )
                )
                val req = Request.Builder()
                    .url("$cleanLan/api/remote/pair/complete")
                    .post(bodyStr.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                val resp = lanProbeClient.newCall(req).execute()
                val raw = resp.body?.string().orEmpty()
                resp.close()
                val parsed = json.decodeFromString<PairLanResp>(raw)
                if (parsed.ok && parsed.iv != null && parsed.ct != null) {
                    val creds = E2eCrypto.decryptJson<PairCredentials>(parsed.iv, parsed.ct, e2eKeyB64, payload.offerId)
                    return@withContext credsToProfile(creds, payload, e2eKeyB64)
                } else if (!parsed.error.isNullOrBlank()) {
                    // Se o servidor respondeu com erro lógico (expirado/inválido), interrompe imediatamente
                    error(parsed.error)
                }
            } catch (e: Exception) {
                lastError = e.message
            }
        }

        // 2) Fallback: pareamento pelo Relay (funciona direto no 5G!)
        val relay = payload.relay.trimEnd('/')
        if (relay.isNotBlank()) {
            val creds = pairViaRelay(relay, payload, deviceName, deviceModel, e2eKeyB64)
            return@withContext credsToProfile(creds, payload, e2eKeyB64)
        }

        error(lastError ?: "Não foi possível alcançar o PC na rede local nem há relay configurado neste QR code.")
    }

    private suspend fun pairViaRelay(
        relayHttpUrl: String,
        payload: PairingPayload,
        deviceName: String,
        deviceModel: String,
        e2eKeyB64: String,
    ): PairCredentials {
        val wsUrl = "${httpToWs(relayHttpUrl)}/ws/pair/${payload.hostId}"
        val result = CompletableDeferred<PairCredentials>()
        val req = Request.Builder().url(wsUrl).build()

        val ws = streamClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val frame = JsonObject(
                    mapOf(
                        "t" to kotlinx.serialization.json.JsonPrimitive("pair_req"),
                        "offerId" to kotlinx.serialization.json.JsonPrimitive(payload.offerId),
                        "offerSecret" to kotlinx.serialization.json.JsonPrimitive(payload.offerSecret),
                        "deviceName" to kotlinx.serialization.json.JsonPrimitive(deviceName),
                        "deviceModel" to kotlinx.serialization.json.JsonPrimitive(deviceModel),
                        "platform" to kotlinx.serialization.json.JsonPrimitive("android"),
                    )
                )
                webSocket.send(frame.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val obj = json.parseToJsonElement(text).jsonObject
                    if (obj["t"]?.jsonPrimitive?.contentOrNull == "pair_reply") {
                        val ok = obj["ok"]?.jsonPrimitive?.booleanOrNull == true
                        if (ok) {
                            val iv = obj["iv"]?.jsonPrimitive?.contentOrNull ?: error("Resposta incompleta do PC.")
                            val ct = obj["ct"]?.jsonPrimitive?.contentOrNull ?: error("Resposta incompleta do PC.")
                            val creds = E2eCrypto.decryptJson<PairCredentials>(iv, ct, e2eKeyB64, payload.offerId)
                            result.complete(creds)
                        } else {
                            val err = obj["error"]?.jsonPrimitive?.contentOrNull ?: "Falha no pareamento via relay."
                            result.completeExceptionally(IllegalStateException(err))
                        }
                        webSocket.close(1000, "done")
                    }
                } catch (e: Exception) {
                    result.completeExceptionally(e)
                    webSocket.close(1011, "error")
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!result.isCompleted) {
                    result.completeExceptionally(IllegalStateException("Não foi possível conectar ao relay: ${t.message}"))
                }
            }
        })

        return try {
            withTimeout(15_000) { result.await() }
        } finally {
            try { ws.close(1000, "finished") } catch (_: Exception) {}
        }
    }

    private fun credsToProfile(creds: PairCredentials, payload: PairingPayload, e2eKeyB64: String): HostProfile {
        val mergedLan = (creds.lanUrls + payload.lan).map { it.trimEnd('/') }.filter { it.isNotBlank() }.distinct()
        val relay = creds.relayUrl.ifBlank { payload.relay }.trimEnd('/')
        return HostProfile(
            hostId = creds.hostId,
            hostName = creds.hostName.ifBlank { payload.hostName },
            platform = creds.platform.ifBlank { payload.platform },
            deviceId = creds.deviceId,
            deviceToken = creds.deviceToken,
            relayToken = creds.relayToken,
            e2eKeyB64 = e2eKeyB64,
            lanUrls = mergedLan,
            relayUrl = relay,
            pairedAt = Instant.now().toString(),
        )
    }

    // ---------------- CONEXÃO AUTOMÁTICA LAN <-> RELAY ----------------

    fun connect(host: HostProfile, pref: TransportPreference = transportPref) {
        currentHost = host
        transportPref = pref
        connectJob?.cancel()
        teardownActiveLinks()

        _connectionState.value = ConnectionState(
            mode = ConnectionMode.CONNECTING,
            hostName = host.hostName,
        )

        connectJob = scope.launch {
            var attempt = 0
            while (isActive && currentHost?.hostId == host.hostId) {
                // 1) Tenta LAN fast-path primeiro (Wi-Fi de casa ou Tailscale)
                if (pref != TransportPreference.RELAY_ONLY && host.lanUrls.isNotEmpty()) {
                    val found = probeLan(host)
                    if (found != null) {
                        openLanSse(host, found.first, found.second)
                        return@launch
                    }
                }

                // 2) Tenta Relay WSS (5G / qualquer rede)
                if (pref != TransportPreference.LAN_ONLY && host.relayUrl.isNotBlank()) {
                    openRelaySocket(host)
                    return@launch
                }

                // 3) Nenhum disponível ainda: aguarda com backoff exponencial
                val waitMs = min(15_000L, 1200L * (1 shl min(attempt, 4)))
                attempt++
                _connectionState.value = ConnectionState(
                    mode = ConnectionMode.ERROR,
                    hostName = host.hostName,
                    error = if (host.relayUrl.isBlank()) {
                        "PC não encontrado no Wi-Fi local (nenhum relay 5G configurado)."
                    } else {
                        "Aguardando conexão com ${host.hostName}…"
                    },
                )
                delay(waitMs)
            }
        }
    }

    fun disconnect() {
        currentHost = null
        connectJob?.cancel()
        teardownActiveLinks()
        _connectionState.value = ConnectionState(mode = ConnectionMode.DISCONNECTED)
    }

    private fun teardownActiveLinks() {
        pingJob?.cancel()
        pingJob = null
        activeLanUrl = null
        relayHostOnline = false
        try { lanEventSource?.cancel() } catch (_: Exception) {}
        lanEventSource = null
        try { relayWebSocket?.close(1000, "reconnect") } catch (_: Exception) {}
        relayWebSocket = null
        failPendingRelay("Conexão encerrada.")
    }

    private fun failPendingRelay(reason: String) {
        val entries = pendingRelayRequests.entries.toList()
        pendingRelayRequests.clear()
        chunkAssemblies.clear()
        for ((_, def) in entries) {
            if (!def.isCompleted) def.completeExceptionally(IllegalStateException(reason))
        }
    }

    private fun probeLan(host: HostProfile): Pair<String, Long>? {
        for (base in host.lanUrls) {
            val clean = base.trimEnd('/')
            val t0 = System.currentTimeMillis()
            try {
                val req = Request.Builder().url("$clean/api/remote/ping").get().build()
                lanProbeClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use
                    val raw = resp.body?.string().orEmpty()
                    val obj = json.parseToJsonElement(raw).jsonObject
                    if (obj["ok"]?.jsonPrimitive?.booleanOrNull == true &&
                        obj["hostId"]?.jsonPrimitive?.contentOrNull == host.hostId
                    ) {
                        val ms = (System.currentTimeMillis() - t0).coerceAtLeast(1)
                        return clean to ms
                    }
                }
            } catch (_: Exception) {
            }
        }
        return null
    }

    private suspend fun tryPromoteToLan() {
        val host = currentHost ?: return
        if (transportPref != TransportPreference.AUTO || host.lanUrls.isEmpty()) return
        val found = probeLan(host) ?: return
        if (_connectionState.value.mode == ConnectionMode.RELAY && currentHost?.hostId == host.hostId) {
            teardownActiveLinks()
            openLanSse(host, found.first, found.second)
        }
    }

    private fun openLanSse(host: HostProfile, lanUrl: String, latencyMs: Long) {
        activeLanUrl = lanUrl
        _connectionState.value = ConnectionState(
            mode = ConnectionMode.LAN,
            hostName = host.hostName,
            activeEndpoint = lanUrl,
            latencyMs = latencyMs,
        )

        val req = Request.Builder()
            .url("$lanUrl/api/events")
            .header("Authorization", "Bearer ${host.deviceToken}")
            .header("Accept", "text/event-stream")
            .build()

        val factory = EventSources.createFactory(streamClient)
        lanEventSource = factory.newEventSource(req, object : EventSourceListener() {
            override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                parseAndEmitEvent(data)
            }

            override fun onClosed(eventSource: EventSource) {
                if (activeLanUrl == lanUrl && currentHost?.hostId == host.hostId) {
                    scheduleReconnectSoon(1000)
                }
            }

            override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                if (response?.code == 401 || response?.code == 403) {
                    teardownActiveLinks()
                    _connectionState.value = ConnectionState(
                        mode = ConnectionMode.REVOKED,
                        hostName = host.hostName,
                        error = "Acesso revogado no PC.",
                    )
                    return
                }
                if (activeLanUrl == lanUrl && currentHost?.hostId == host.hostId) {
                    // LAN caiu (ex.: saiu do Wi-Fi de casa para o 5G!) -> reconecta imediatamente e cai no Relay!
                    connect(host, transportPref)
                }
            }
        })
    }

    private fun openRelaySocket(host: HostProfile) {
        val wsUrl = "${httpToWs(host.relayUrl)}/ws/client/${host.hostId}/${host.deviceId}"
        val req = Request.Builder().url(wsUrl).build()
        _connectionState.value = ConnectionState(
            mode = ConnectionMode.CONNECTING,
            hostName = host.hostName,
            activeEndpoint = host.relayUrl,
        )

        val ws = streamClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val auth = JsonObject(
                    mapOf(
                        "t" to kotlinx.serialization.json.JsonPrimitive("auth_client"),
                        "relayToken" to kotlinx.serialization.json.JsonPrimitive(host.relayToken),
                    )
                )
                webSocket.send(auth.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (text == "pong") return
                try {
                    val obj = json.parseToJsonElement(text).jsonObject
                    val t = obj["t"]?.jsonPrimitive?.contentOrNull ?: return
                    when (t) {
                        "client_ready" -> {
                            relayHostOnline = obj["hostOnline"]?.jsonPrimitive?.booleanOrNull == true
                            _connectionState.value = ConnectionState(
                                mode = if (relayHostOnline) ConnectionMode.RELAY else ConnectionMode.HOST_OFFLINE,
                                hostName = host.hostName,
                                activeEndpoint = host.relayUrl,
                            )
                            startRelayPing(webSocket, host)
                        }

                        "host_status" -> {
                            relayHostOnline = obj["online"]?.jsonPrimitive?.booleanOrNull == true
                            _connectionState.value = ConnectionState(
                                mode = if (relayHostOnline) ConnectionMode.RELAY else ConnectionMode.HOST_OFFLINE,
                                hostName = host.hostName,
                                activeEndpoint = host.relayUrl,
                            )
                            if (!relayHostOnline) failPendingRelay("O Crucible no PC ficou offline.")
                        }

                        "revoked", "auth_error" -> {
                            val err = obj["error"]?.jsonPrimitive?.contentOrNull ?: "Dispositivo revogado no PC."
                            teardownActiveLinks()
                            _connectionState.value = ConnectionState(
                                mode = ConnectionMode.REVOKED,
                                hostName = host.hostName,
                                error = err,
                            )
                        }

                        "host_offline" -> {
                            relayHostOnline = false
                            _connectionState.value = ConnectionState(
                                mode = ConnectionMode.HOST_OFFLINE,
                                hostName = host.hostName,
                                activeEndpoint = host.relayUrl,
                            )
                            failPendingRelay("O Crucible no PC está offline.")
                        }

                        "e2e" -> {
                            val iv = obj["iv"]?.jsonPrimitive?.contentOrNull ?: return
                            val ct = obj["ct"]?.jsonPrimitive?.contentOrNull ?: return
                            handleRelayDecrypted(host, iv, ct)
                        }
                    }
                } catch (_: Exception) {
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (relayWebSocket !== webSocket) return
                failPendingRelay("Relay desconectado.")
                if (code == 4003) {
                    _connectionState.value = ConnectionState(
                        mode = ConnectionMode.REVOKED,
                        hostName = host.hostName,
                        error = "Acesso revogado no PC.",
                    )
                    return
                }
                scheduleReconnectSoon(2000)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (relayWebSocket !== webSocket) return
                failPendingRelay("Falha no relay: ${t.message}")
                _connectionState.value = ConnectionState(
                    mode = ConnectionMode.ERROR,
                    hostName = host.hostName,
                    error = "Sem conexão com o relay. Tentando reconectar…",
                )
                scheduleReconnectSoon(2500)
            }
        })
        relayWebSocket = ws
    }

    private fun startRelayPing(ws: WebSocket, host: HostProfile) {
        pingJob?.cancel()
        pingJob = scope.launch {
            while (isActive && relayWebSocket === ws) {
                delay(20_000)
                try {
                    ws.send("ping")
                } catch (_: Exception) {
                    break
                }
                // Periodicamente testa se o celular voltou ao Wi-Fi local para promover à LAN
                if (transportPref == TransportPreference.AUTO && host.lanUrls.isNotEmpty()) {
                    tryPromoteToLan()
                }
            }
        }
    }

    private fun handleRelayDecrypted(host: HostProfile, iv: String, ct: String) {
        val plain = try {
            E2eCrypto.decryptString(iv, ct, host.e2eKeyB64, host.deviceId)
        } catch (_: Exception) {
            return
        }
        val obj = try {
            json.parseToJsonElement(plain).jsonObject
        } catch (_: Exception) {
            return
        }
        when (obj["op"]?.jsonPrimitive?.contentOrNull) {
            "evt" -> {
                val evtObj = obj["event"]?.toString() ?: return
                parseAndEmitEvent(evtObj)
            }

            "res" -> {
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return
                val status = obj["status"]?.jsonPrimitive?.contentOrNull?.toIntOrNull() ?: 500
                val headers = parseHeaders(obj["headers"]?.jsonObject)
                val b64 = obj["bodyB64"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val bytes = if (b64.isEmpty()) ByteArray(0) else Base64.getDecoder().decode(b64)
                pendingRelayRequests.remove(id)?.complete(TransportResponse(status, headers, bytes))
            }

            "res_start" -> {
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return
                val status = obj["status"]?.jsonPrimitive?.contentOrNull?.toIntOrNull() ?: 200
                val headers = parseHeaders(obj["headers"]?.jsonObject)
                chunkAssemblies[id] = ChunkAssembly(status, headers)
            }

            "res_chunk" -> {
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return
                val asm = chunkAssemblies[id] ?: return
                val b64 = obj["dataB64"]?.jsonPrimitive?.contentOrNull.orEmpty()
                if (b64.isNotEmpty()) asm.stream.write(Base64.getDecoder().decode(b64))
            }

            "res_end" -> {
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return
                val asm = chunkAssemblies.remove(id) ?: return
                pendingRelayRequests.remove(id)?.complete(
                    TransportResponse(asm.status, asm.headers, asm.stream.toByteArray())
                )
            }

            "pong" -> {
                val ts = obj["ts"]?.jsonPrimitive?.contentOrNull?.toLongOrNull() ?: return
                val rtt = (System.currentTimeMillis() - ts).coerceAtLeast(1)
                val cur = _connectionState.value
                if (cur.mode == ConnectionMode.RELAY) {
                    _connectionState.value = cur.copy(latencyMs = rtt)
                }
            }
        }
    }

    private fun parseHeaders(obj: JsonObject?): Map<String, String> {
        if (obj == null) return emptyMap()
        return obj.mapValues { it.value.jsonPrimitive.contentOrNull.orEmpty() }
    }

    private fun parseAndEmitEvent(rawJson: String) {
        try {
            val evt = json.decodeFromString<RealtimeEvent>(rawJson)
            _events.tryEmit(evt)
        } catch (_: Exception) {
        }
    }

    // ---------------- ENVIO UNIFICADO (LAN OU RELAY E2E) ----------------

    suspend fun request(
        method: String,
        path: String,
        jsonBody: String? = null,
        timeoutMs: Long = 30_000L,
    ): TransportResponse = withContext(Dispatchers.IO) {
        val host = currentHost ?: error("Nenhum PC conectado.")
        val lan = activeLanUrl
        if (_connectionState.value.mode == ConnectionMode.LAN && lan != null) {
            return@withContext requestLan(host, lan, method, path, jsonBody)
        }
        val ws = relayWebSocket
        if (_connectionState.value.mode == ConnectionMode.RELAY && ws != null && relayHostOnline) {
            return@withContext requestRelay(host, ws, method, path, jsonBody, timeoutMs)
        }
        error(_connectionState.value.summaryText())
    }

    private fun requestLan(
        host: HostProfile,
        lanUrl: String,
        method: String,
        path: String,
        jsonBody: String?,
    ): TransportResponse {
        val upper = method.uppercase()
        val reqBuilder = Request.Builder()
            .url("$lanUrl$path")
            .header("Authorization", "Bearer ${host.deviceToken}")
        when (upper) {
            "GET" -> reqBuilder.get()
            "HEAD" -> reqBuilder.head()
            else -> {
                val body = (jsonBody ?: "{}").toRequestBody("application/json; charset=utf-8".toMediaType())
                reqBuilder.method(upper, body)
            }
        }
        httpClient.newCall(reqBuilder.build()).execute().use { resp ->
            if (resp.code == 401) {
                _connectionState.value = ConnectionState(
                    mode = ConnectionMode.REVOKED,
                    hostName = host.hostName,
                    error = "Acesso revogado no PC.",
                )
            }
            val headers = buildMap {
                resp.header("Content-Type")?.let { put("content-type", it) }
                resp.header("Cache-Control")?.let { put("cache-control", it) }
            }
            val bytes = resp.body?.bytes() ?: ByteArray(0)
            return TransportResponse(resp.code, headers, bytes)
        }
    }

    private suspend fun requestRelay(
        host: HostProfile,
        ws: WebSocket,
        method: String,
        path: String,
        jsonBody: String?,
        timeoutMs: Long,
    ): TransportResponse {
        val reqId = UUID.randomUUID().toString().replace("-", "").take(16)
        val deferred = CompletableDeferred<TransportResponse>()
        pendingRelayRequests[reqId] = deferred

        val upper = method.uppercase()
        val headers = if (upper != "GET" && upper != "HEAD") mapOf("content-type" to "application/json") else emptyMap()
        val bodyB64 = if (jsonBody != null && upper != "GET" && upper != "HEAD") {
            Base64.getEncoder().encodeToString(jsonBody.toByteArray(Charsets.UTF_8))
        } else null

        val inner = RelayReqMsg(id = reqId, method = upper, path = path, headers = headers, bodyB64 = bodyB64)
        val enc = E2eCrypto.encryptJson(inner, host.e2eKeyB64, host.deviceId)
        val outer = JsonObject(
            mapOf(
                "t" to kotlinx.serialization.json.JsonPrimitive("e2e"),
                "iv" to kotlinx.serialization.json.JsonPrimitive(enc.iv),
                "ct" to kotlinx.serialization.json.JsonPrimitive(enc.ct),
            )
        )
        if (!ws.send(outer.toString())) {
            pendingRelayRequests.remove(reqId)
            error("Não foi possível enviar pelo relay.")
        }

        return try {
            withTimeout(timeoutMs) { deferred.await() }
        } catch (e: Exception) {
            pendingRelayRequests.remove(reqId)
            chunkAssemblies.remove(reqId)
            throw e
        }
    }

    fun measureRelayPing() {
        val host = currentHost ?: return
        val ws = relayWebSocket ?: return
        if (_connectionState.value.mode != ConnectionMode.RELAY) return
        val inner = JsonObject(
            mapOf(
                "op" to kotlinx.serialization.json.JsonPrimitive("ping"),
                "ts" to kotlinx.serialization.json.JsonPrimitive(System.currentTimeMillis()),
            )
        )
        val enc = E2eCrypto.encryptString(inner.toString(), host.e2eKeyB64, host.deviceId)
        val outer = JsonObject(
            mapOf(
                "t" to kotlinx.serialization.json.JsonPrimitive("e2e"),
                "iv" to kotlinx.serialization.json.JsonPrimitive(enc.iv),
                "ct" to kotlinx.serialization.json.JsonPrimitive(enc.ct),
            )
        )
        ws.send(outer.toString())
    }

    private fun httpToWs(url: String): String {
        val clean = url.trimEnd('/')
        return when {
            clean.startsWith("https://", ignoreCase = true) -> "wss://" + clean.substring(8)
            clean.startsWith("http://", ignoreCase = true) -> "ws://" + clean.substring(7)
            else -> clean
        }
    }
}
