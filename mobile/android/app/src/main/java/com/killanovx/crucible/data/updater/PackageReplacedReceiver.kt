package com.killanovx.crucible.data.updater

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.killanovx.crucible.BuildConfig
import com.killanovx.crucible.service.NotificationHelper

/**
 * Executado pelo Android após a substituição bem-sucedida do próprio pacote (`MY_PACKAGE_REPLACED`).
 * Limpa APKs em cache e exibe uma notificação discreta (sem iniciar Activity em background,
 * respeitando as restrições do Android 10+ / targetSdk 35).
 */
class PackageReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        AppUpdater.cleanupCachedApks(context)
        NotificationHelper.notifyUpdateInstalled(context, BuildConfig.VERSION_NAME)
    }
}
