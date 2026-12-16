package com.killanovx.crucible.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.killanovx.crucible.MainActivity
import com.killanovx.crucible.R
import com.killanovx.crucible.data.model.GuardrailAlert

object NotificationHelper {
    const val CHANNEL_EVENTS = "crucible_events"
    const val CHANNEL_ACTIVE = "crucible_active_runs"
    const val ACTIVE_NOTIFICATION_ID = 1001

    const val EXTRA_NAV_RUN_ID = "nav_run_id"
    const val EXTRA_NAV_SUITE_ID = "nav_suite_id"

    fun ensureChannels(context: Context) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val eventsChannel = NotificationChannel(
            CHANNEL_EVENTS,
            "Benchmarks concluídos",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifica quando um benchmark ou suíte terminar ou apresentar erro no PC."
        }
        val activeChannel = NotificationChannel(
            CHANNEL_ACTIVE,
            "Monitoramento ao vivo",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Mantém a conexão em segundo plano enquanto há benchmarks ativos no PC."
            setShowBadge(false)
        }
        nm.createNotificationChannel(eventsChannel)
        nm.createNotificationChannel(activeChannel)
    }

    fun canPostNotifications(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else true
    }

    fun buildActiveNotification(context: Context, title: String, subtitle: String): Notification {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(context, CHANNEL_ACTIVE)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pi)
            .build()
    }

    fun notifyRunFinished(context: Context, runId: String, name: String, done: Int, failed: Int, total: Int) {
        if (!canPostNotifications(context)) return
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_NAV_RUN_ID, runId)
        }
        val pi = PendingIntent.getActivity(
            context,
            runId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val title = if (failed > 0 && done == 0) "Benchmark falhou" else "Benchmark concluído"
        val body = buildString {
            append(name.ifBlank { "Benchmark" })
            append(" · $done/$total concluídas")
            if (failed > 0) append(", $failed com erro")
        }
        val n = NotificationCompat.Builder(context, CHANNEL_EVENTS)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(pi)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(runId.hashCode(), n)
        } catch (_: SecurityException) {
        }
    }

    fun notifySuiteFinished(context: Context, suiteId: String, name: String) {
        if (!canPostNotifications(context)) return
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_NAV_SUITE_ID, suiteId)
        }
        val pi = PendingIntent.getActivity(
            context,
            suiteId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(context, CHANNEL_EVENTS)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Suíte concluída")
            .setContentText(name.ifBlank { "Todos os prompts da suíte terminaram." })
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(pi)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(suiteId.hashCode(), n)
        } catch (_: SecurityException) {
        }
    }

    fun notifyGuardrailAlert(context: Context, alert: GuardrailAlert) {
        if (!canPostNotifications(context)) return
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            alert.runId?.let { putExtra(EXTRA_NAV_RUN_ID, it) }
        }
        val reqCode = alert.id.ifBlank { alert.runId ?: "guardrail" }.hashCode()
        val pi = PendingIntent.getActivity(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val title = if (alert.kind == "regression") "Regressão detectada" else "Alerta de orçamento e cota"
        val body = alert.message.ifBlank { "Um limite configurado foi atingido." }
        val n = NotificationCompat.Builder(context, CHANNEL_EVENTS)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(pi)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(reqCode, n)
        } catch (_: SecurityException) {
        }
    }

    fun notifyUpdateInstalled(context: Context, versionName: String) {
        if (!canPostNotifications(context)) return
        ensureChannels(context)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            context,
            UPDATE_INSTALLED_NOTIFICATION_ID,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL_EVENTS)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Crucible atualizado")
            .setContentText("Versão v$versionName instalada com sucesso. Toque para abrir.")
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(pi)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(UPDATE_INSTALLED_NOTIFICATION_ID, n)
        } catch (_: SecurityException) {
        }
    }

    private const val UPDATE_INSTALLED_NOTIFICATION_ID = 1002
}
