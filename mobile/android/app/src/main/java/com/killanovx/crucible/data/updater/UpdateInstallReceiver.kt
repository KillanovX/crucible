package com.killanovx.crucible.data.updater

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import com.killanovx.crucible.CrucibleApp

/**
 * Recebe o callback assíncrono de `PackageInstaller.Session.commit(...)` e atualiza o estado
 * do `AppUpdater` (incluindo confirmação compacta do sistema, cancelamento, sucesso e erros).
 */
class UpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val rawMessage = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        val apkPath = intent.getStringExtra(AppUpdater.EXTRA_APK_PATH)
        val updater = (context.applicationContext as? CrucibleApp)?.repository?.updater

        when (val outcome = AppUpdater.mapInstallStatus(status, rawMessage)) {
            is PackageInstallOutcome.PendingUserAction -> {
                updater?.onInstallPendingUserAction()
                val confirmIntent: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                if (confirmIntent != null) {
                    confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    runCatching { context.startActivity(confirmIntent) }
                        .onFailure { err ->
                            updater?.onInstallErrorMessage(
                                "Não foi possível abrir a confirmação de instalação: ${err.message ?: "erro desconhecido"}"
                            )
                        }
                } else {
                    updater?.onInstallErrorMessage(
                        "O sistema solicitou confirmação, mas não forneceu a tela de instalação."
                    )
                }
            }

            is PackageInstallOutcome.Success -> {
                AppUpdater.cleanupCachedApks(context)
                updater?.onInstallSucceeded(apkPath)
            }

            is PackageInstallOutcome.Aborted -> {
                updater?.onInstallAborted(outcome.message, apkPath)
            }

            is PackageInstallOutcome.Failure -> {
                updater?.onInstallFailed(status, rawMessage, apkPath)
            }
        }
    }
}
