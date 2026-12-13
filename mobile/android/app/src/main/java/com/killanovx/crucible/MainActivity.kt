package com.killanovx.crucible

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color as AndroidColor
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.core.content.ContextCompat
import com.killanovx.crucible.data.model.ThemePreference
import com.killanovx.crucible.service.NotificationHelper
import com.killanovx.crucible.ui.CrucibleRoot
import com.killanovx.crucible.ui.theme.CrucibleTheme

class MainActivity : ComponentActivity() {
    private val pendingPairUri = mutableStateOf<String?>(null)
    private val pendingRunId = mutableStateOf<String?>(null)
    private val pendingSuiteId = mutableStateOf<String?>(null)

    private val notifPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleIncomingIntent(intent)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }

        val repo = (application as CrucibleApp).repository
        setContent {
            val themePref by repo.themePref.collectAsState()
            val isDark = when (themePref) {
                ThemePreference.DARK -> true
                ThemePreference.LIGHT -> false
                ThemePreference.SYSTEM -> isSystemInDarkTheme()
            }
            LaunchedEffect(isDark) {
                val style = if (isDark) {
                    SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                } else {
                    SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }
            CrucibleTheme(themePreference = themePref) {
                CrucibleRoot(
                    repo = repo,
                    pendingPairUri = pendingPairUri.value,
                    onPairUriConsumed = { pendingPairUri.value = null },
                    pendingRunId = pendingRunId.value,
                    onRunIdConsumed = { pendingRunId.value = null },
                    pendingSuiteId = pendingSuiteId.value,
                    onSuiteIdConsumed = { pendingSuiteId.value = null },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val data = intent.dataString
        if (!data.isNullOrBlank() && data.startsWith("crucible://pair")) {
            pendingPairUri.value = data
        }
        intent.getStringExtra(NotificationHelper.EXTRA_NAV_RUN_ID)?.let {
            if (it.isNotBlank()) pendingRunId.value = it
        }
        intent.getStringExtra(NotificationHelper.EXTRA_NAV_SUITE_ID)?.let {
            if (it.isNotBlank()) pendingSuiteId.value = it
        }
    }
}
