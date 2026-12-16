package com.killanovx.crucible.service

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Serviço leve em primeiro plano ativado automaticamente enquanto há benchmarks rodando no PC,
 * garantindo recebimento de logs e notificação instantânea ao finalizar mesmo com a tela apagada.
 */
class CrucibleMonitorService : Service() {
    companion object {
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_SUBTITLE = "subtitle"

        private val stateLock = Any()
        @Volatile private var isForeground: Boolean = false
        @Volatile private var startRequested: Boolean = false
        @Volatile private var pendingStop: Boolean = false
        @Volatile private var lastTitle: String = ""
        @Volatile private var lastSubtitle: String = ""

        fun startOrUpdate(context: Context, title: String, subtitle: String) {
            val appCtx = context.applicationContext
            val alreadyForeground: Boolean
            val unchanged: Boolean
            synchronized(stateLock) {
                pendingStop = false
                alreadyForeground = isForeground
                unchanged = alreadyForeground && title == lastTitle && subtitle == lastSubtitle
                lastTitle = title
                lastSubtitle = subtitle
                if (unchanged) return
                if (!alreadyForeground) {
                    if (startRequested) return
                    startRequested = true
                }
            }

            if (alreadyForeground) {
                // Já está em primeiro plano: atualiza a notificação diretamente sem novo startForegroundService
                try {
                    NotificationHelper.ensureChannels(appCtx)
                    val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    nm?.notify(
                        NotificationHelper.ACTIVE_NOTIFICATION_ID,
                        NotificationHelper.buildActiveNotification(appCtx, title, subtitle),
                    )
                } catch (_: Exception) {
                }
                return
            }

            val intent = Intent(appCtx, CrucibleMonitorService::class.java).apply {
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_SUBTITLE, subtitle)
            }
            try {
                ContextCompat.startForegroundService(appCtx, intent)
            } catch (_: Exception) {
                synchronized(stateLock) {
                    startRequested = false
                    pendingStop = false
                }
            }
        }

        fun stop(context: Context) {
            val appCtx = context.applicationContext
            val shouldStopNow: Boolean
            synchronized(stateLock) {
                if (!isForeground && !startRequested) return
                if (!isForeground && startRequested) {
                    // startForegroundService ainda não concluiu onStartCommand -> adia o stop para depois do startForeground
                    // evitando ForegroundServiceDidNotStartInTimeException no Android 12–15!
                    pendingStop = true
                    return
                }
                pendingStop = false
                shouldStopNow = true
            }
            if (shouldStopNow) {
                try {
                    appCtx.stopService(Intent(appCtx, CrucibleMonitorService::class.java))
                } catch (_: Exception) {
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        NotificationHelper.ensureChannels(this)
        val title = intent?.getStringExtra(EXTRA_TITLE)
            ?: lastTitle.ifBlank { "Crucible conectado" }
        val subtitle = intent?.getStringExtra(EXTRA_SUBTITLE)
            ?: lastSubtitle.ifBlank { "Acompanhando benchmarks em andamento" }
        val notification = NotificationHelper.buildActiveNotification(this, title, subtitle)
        var startedFg = false
        try {
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            } else {
                0
            }
            ServiceCompat.startForeground(
                this,
                NotificationHelper.ACTIVE_NOTIFICATION_ID,
                notification,
                fgType,
            )
            startedFg = true
        } catch (_: Exception) {
            synchronized(stateLock) {
                isForeground = false
                startRequested = false
                pendingStop = false
            }
            stopSelf()
            return START_NOT_STICKY
        }

        val shouldStopImmediately: Boolean
        synchronized(stateLock) {
            isForeground = startedFg
            startRequested = false
            shouldStopImmediately = pendingStop
            if (shouldStopImmediately) {
                pendingStop = false
                isForeground = false
            }
        }
        if (shouldStopImmediately) {
            try {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            } catch (_: Exception) {
            }
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        synchronized(stateLock) {
            isForeground = false
            startRequested = false
            pendingStop = false
        }
        super.onDestroy()
    }
}
