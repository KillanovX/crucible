package com.killanovx.crucible.service

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat

/**
 * Serviço leve em primeiro plano ativado automaticamente enquanto há benchmarks rodando no PC,
 * garantindo recebimento de logs e notificação instantânea ao finalizar mesmo com a tela apagada.
 */
class CrucibleMonitorService : Service() {
    companion object {
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_SUBTITLE = "subtitle"

        fun startOrUpdate(context: Context, title: String, subtitle: String) {
            val intent = Intent(context, CrucibleMonitorService::class.java).apply {
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_SUBTITLE, subtitle)
            }
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (_: Exception) {
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, CrucibleMonitorService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        NotificationHelper.ensureChannels(this)
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Crucible conectado"
        val subtitle = intent?.getStringExtra(EXTRA_SUBTITLE) ?: "Acompanhando benchmarks em andamento"
        val notification = NotificationHelper.buildActiveNotification(this, title, subtitle)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NotificationHelper.ACTIVE_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(NotificationHelper.ACTIVE_NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            stopSelf()
        }
        return START_NOT_STICKY
    }
}
