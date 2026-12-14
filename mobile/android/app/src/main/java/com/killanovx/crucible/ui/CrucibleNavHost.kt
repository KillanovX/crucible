package com.killanovx.crucible.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.FormatListBulleted
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Computer
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.data.model.ConnectionMode
import com.killanovx.crucible.data.updater.UpdateState
import com.killanovx.crucible.ui.components.LiquidMetalShell
import com.killanovx.crucible.ui.screens.CompareSwipeScreen
import com.killanovx.crucible.ui.screens.ConnectionScreen
import com.killanovx.crucible.ui.screens.DiffScreen
import com.killanovx.crucible.ui.screens.FilesScreen
import com.killanovx.crucible.ui.screens.HistoryScreen
import com.killanovx.crucible.ui.screens.LiveLogScreen
import com.killanovx.crucible.ui.screens.NewBenchmarkScreen
import com.killanovx.crucible.ui.screens.PairingScreen
import com.killanovx.crucible.ui.screens.PreviewScreen
import com.killanovx.crucible.ui.screens.RunDetailScreen
import com.killanovx.crucible.ui.screens.RunsScreen
import com.killanovx.crucible.ui.screens.SettingsScreen
import com.killanovx.crucible.ui.screens.SuiteDetailScreen
import com.killanovx.crucible.ui.screens.TimelineScreen
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import java.net.URLDecoder
import java.net.URLEncoder

private data class BottomTab(
    val route: String,
    val label: String,
    val icon: ImageVector,
    val isCenterMetallic: Boolean = false,
)

private fun encArg(s: String): String = URLEncoder.encode(s, "UTF-8")
private fun decArg(s: String?): String = if (s == null) "" else URLDecoder.decode(s, "UTF-8")

@Composable
fun CrucibleRoot(
    repo: CrucibleRepository,
    pendingPairUri: String?,
    onPairUriConsumed: () -> Unit,
    pendingRunId: String?,
    onRunIdConsumed: () -> Unit,
    pendingSuiteId: String?,
    onSuiteIdConsumed: () -> Unit,
) {
    val c = LocalCrucibleColors.current
    val activeHost by repo.activeHost.collectAsState()
    val connState by repo.connectionState.collectAsState()
    val updateState by repo.updateState.collectAsState()

    var showAddHostPairing by remember { mutableStateOf(false) }
    var deepLinkPairCode by remember { mutableStateOf<String?>(null) }
    var dismissedUpdateTag by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(pendingPairUri) {
        if (!pendingPairUri.isNullOrBlank()) {
            deepLinkPairCode = pendingPairUri
            showAddHostPairing = true
            onPairUriConsumed()
        }
    }

    if (activeHost == null || showAddHostPairing) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(c.bg)
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            PairingScreen(
                repo = repo,
                initialCode = deepLinkPairCode,
                canCancel = activeHost != null,
                onPaired = {
                    deepLinkPairCode = null
                    showAddHostPairing = false
                },
                onCancel = {
                    deepLinkPairCode = null
                    showAddHostPairing = false
                },
            )
        }
        return
    }

    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route

    LaunchedEffect(pendingRunId) {
        if (!pendingRunId.isNullOrBlank()) {
            nav.navigate("run/${encArg(pendingRunId)}") { launchSingleTop = true }
            onRunIdConsumed()
        }
    }

    LaunchedEffect(pendingSuiteId) {
        if (!pendingSuiteId.isNullOrBlank()) {
            nav.navigate("suite/${encArg(pendingSuiteId)}") { launchSingleTop = true }
            onSuiteIdConsumed()
        }
    }

    // 5 botões na barra inferior com "Novo" no centro (contorno Liquid Metal animado)
    val tabs = remember {
        listOf(
            BottomTab("runs", "Benchmarks", Icons.AutoMirrored.Outlined.FormatListBulleted),
            BottomTab("history", "Histórico", Icons.Outlined.BarChart),
            BottomTab("new", "Novo", Icons.Outlined.Add, isCenterMetallic = true),
            BottomTab("connection", "Conexão", Icons.Outlined.Computer),
            BottomTab("settings", "Config.", Icons.Outlined.Settings),
        )
    }
    val topLevelRoutes = remember { tabs.map { it.route }.toSet() }
    val isTopLevel = currentRoute in topLevelRoutes

    val availableRelease = when (val st = updateState) {
        is UpdateState.Available -> st.release
        is UpdateState.ReadyToInstall -> st.release
        else -> null
    }
    val hasUpdateBadge = availableRelease != null
    val showUpdateBanner = isTopLevel &&
        currentRoute != "settings" &&
        availableRelease != null &&
        dismissedUpdateTag != availableRelease.tagName

    val connectionDotColor = when (connState.mode) {
        ConnectionMode.LAN, ConnectionMode.RELAY -> c.success
        ConnectionMode.CONNECTING -> c.text
        ConnectionMode.HOST_OFFLINE -> c.warning
        ConnectionMode.REVOKED, ConnectionMode.ERROR -> c.danger
        ConnectionMode.DISCONNECTED -> c.textMuted
    }

    Scaffold(
        containerColor = c.bg,
        topBar = {
            Column(modifier = Modifier.fillMaxWidth().background(c.bg).statusBarsPadding()) {
                if (showUpdateBanner) {
                    val rel = availableRelease!!
                    val isReady = updateState is UpdateState.ReadyToInstall
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = CrucibleDimens.s4, vertical = 8.dp)
                            .clip(RoundedCornerShape(CrucibleDimens.rMd))
                            .background(c.surface)
                            .border(1.dp, c.borderStrong, RoundedCornerShape(CrucibleDimens.rMd))
                            .clickable {
                                nav.navigate("settings") {
                                    popUpTo("runs") { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Icon(Icons.Outlined.SystemUpdate, contentDescription = null, tint = c.text, modifier = Modifier.size(18.dp))
                            Column {
                                Text(
                                    text = if (isReady) "Atualização v${rel.version} pronta" else "Nova versão v${rel.version} disponível",
                                    style = CrucibleType.caption.copy(fontWeight = FontWeight.SemiBold),
                                    color = c.text,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = if (isReady) "Toque para ver novidades e instalar" else "Toque para ver novidades e atualizar",
                                    style = CrucibleType.caption.copy(fontWeight = FontWeight.Normal),
                                    color = c.textMuted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                        Icon(
                            imageVector = Icons.Outlined.Close,
                            contentDescription = "Dispensar aviso",
                            tint = c.textMuted,
                            modifier = Modifier
                                .size(18.dp)
                                .clickable { dismissedUpdateTag = rel.tagName },
                        )
                    }
                }
            }
        },
        bottomBar = {
            if (isTopLevel) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(c.bg)
                        .navigationBarsPadding()
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                ) {
                    val dockShape = RoundedCornerShape(CrucibleDimens.rPill)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(64.dp)
                            .clip(dockShape)
                            .background(c.dock)
                            .border(1.dp, c.dockLine, dockShape)
                            .padding(horizontal = 6.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        tabs.forEach { tab ->
                            val selected = currentRoute == tab.route
                            val navigateTab = {
                                nav.navigate(tab.route) {
                                    popUpTo("runs") { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            }

                            if (tab.isCenterMetallic) {
                                // Botão central "Novo benchmark" com aro Liquid Metal animado
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxHeight(),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    LiquidMetalShell(
                                        onClick = navigateTab,
                                        shape = CircleShape,
                                        rimWidth = 2.5.dp,
                                        modifier = Modifier.size(50.dp),
                                    ) {
                                        Icon(
                                            imageVector = tab.icon,
                                            contentDescription = "Novo benchmark",
                                            tint = Color(0xFFFAFAFA),
                                            modifier = Modifier.size(23.dp),
                                        )
                                    }
                                }
                            } else {
                                val badgeColor = when {
                                    tab.route == "settings" && hasUpdateBadge -> c.success
                                    tab.route == "connection" -> connectionDotColor
                                    else -> null
                                }
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxHeight()
                                        .clip(dockShape)
                                        .background(if (selected) c.fieldHover else Color.Transparent)
                                        .clickable(onClick = navigateTab),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Column(
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        Box {
                                            Icon(
                                                imageVector = tab.icon,
                                                contentDescription = tab.label,
                                                tint = if (selected) c.text else c.textMuted,
                                                modifier = Modifier.size(19.dp),
                                            )
                                            if (badgeColor != null) {
                                                Box(
                                                    modifier = Modifier
                                                        .align(Alignment.TopEnd)
                                                        .size(7.dp)
                                                        .clip(CircleShape)
                                                        .background(badgeColor),
                                                )
                                            }
                                        }
                                        Text(
                                            text = tab.label,
                                            style = CrucibleType.caption.copy(
                                                fontSize = 10.5.sp,
                                                lineHeight = 14.sp,
                                                fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal,
                                            ),
                                            color = if (selected) c.text else c.textMuted,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
    ) { innerPadding ->
        NavHost(
            navController = nav,
            startDestination = "runs",
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .let { if (!isTopLevel) it.navigationBarsPadding() else it },
        ) {
            composable("runs") {
                RunsScreen(
                    repo = repo,
                    onOpenRun = { id -> nav.navigate("run/${encArg(id)}") },
                    onOpenSuite = { id -> nav.navigate("suite/${encArg(id)}") },
                    onNewBenchmark = {
                        nav.navigate("new") {
                            popUpTo("runs") { saveState = true }
                            launchSingleTop = true
                        }
                    },
                )
            }

            composable("new") {
                NewBenchmarkScreen(
                    repo = repo,
                    onRunCreated = { id -> nav.navigate("run/${encArg(id)}") },
                    onSuiteCreated = { id -> nav.navigate("suite/${encArg(id)}") },
                )
            }

            composable("history") {
                HistoryScreen(
                    repo = repo,
                    onOpenRun = { id -> nav.navigate("run/${encArg(id)}") },
                )
            }

            composable("connection") {
                ConnectionScreen(
                    repo = repo,
                    onPairAnother = { showAddHostPairing = true },
                )
            }

            composable("settings") {
                SettingsScreen(repo = repo)
            }

            composable(
                route = "run/{runId}",
                arguments = listOf(navArgument("runId") { type = NavType.StringType }),
            ) { entry ->
                val runId = decArg(entry.arguments?.getString("runId"))
                RunDetailScreen(
                    repo = repo,
                    runId = runId,
                    onBack = { nav.popBackStack() },
                    onOpenLog = { rId, iId, t -> nav.navigate("log/${encArg(rId)}/${encArg(iId)}/${encArg(t)}") },
                    onOpenTimeline = { rId, iId, t -> nav.navigate("timeline/${encArg(rId)}/${encArg(iId)}/${encArg(t)}") },
                    onOpenFiles = { rId, iId, t -> nav.navigate("files/${encArg(rId)}/${encArg(iId)}/${encArg(t)}") },
                    onOpenPreview = { rId, iId, path, t ->
                        nav.navigate("preview/${encArg(rId)}/${encArg(iId)}/${encArg(path)}/${encArg(t)}")
                    },
                    onOpenCompare = { rId, mode, blind ->
                        nav.navigate("compare/${encArg(rId)}?mode=$mode&blind=$blind")
                    },
                    onOpenDiff = { rId, blind ->
                        nav.navigate("diff/${encArg(rId)}?blind=$blind")
                    },
                    onReuseConfig = {
                        nav.navigate("new") {
                            popUpTo("runs") { saveState = true }
                            launchSingleTop = true
                        }
                    },
                )
            }

            composable(
                route = "compare/{runId}?mode={mode}&blind={blind}",
                arguments = listOf(
                    navArgument("runId") { type = NavType.StringType },
                    navArgument("mode") { type = NavType.StringType; defaultValue = "swipe" },
                    navArgument("blind") { type = NavType.BoolType; defaultValue = false },
                ),
            ) { entry ->
                val runId = decArg(entry.arguments?.getString("runId"))
                val mode = entry.arguments?.getString("mode") ?: "swipe"
                val blind = entry.arguments?.getBoolean("blind") ?: false
                CompareSwipeScreen(
                    repo = repo,
                    runId = runId,
                    initialMode = mode,
                    initialBlind = blind,
                    onOpenPreview = { rId, iId, path, t ->
                        nav.navigate("preview/${encArg(rId)}/${encArg(iId)}/${encArg(path)}/${encArg(t)}")
                    },
                    onBack = { nav.popBackStack() },
                )
            }

            composable(
                route = "diff/{runId}?blind={blind}",
                arguments = listOf(
                    navArgument("runId") { type = NavType.StringType },
                    navArgument("blind") { type = NavType.BoolType; defaultValue = false },
                ),
            ) { entry ->
                val runId = decArg(entry.arguments?.getString("runId"))
                val blind = entry.arguments?.getBoolean("blind") ?: false
                DiffScreen(
                    repo = repo,
                    runId = runId,
                    initialBlind = blind,
                    onBack = { nav.popBackStack() },
                )
            }

            composable(
                route = "suite/{suiteId}",
                arguments = listOf(navArgument("suiteId") { type = NavType.StringType }),
            ) { entry ->
                val suiteId = decArg(entry.arguments?.getString("suiteId"))
                SuiteDetailScreen(
                    repo = repo,
                    suiteId = suiteId,
                    onBack = { nav.popBackStack() },
                    onOpenRun = { id -> nav.navigate("run/${encArg(id)}") },
                )
            }

            composable(
                route = "log/{runId}/{instId}/{title}",
                arguments = listOf(
                    navArgument("runId") { type = NavType.StringType },
                    navArgument("instId") { type = NavType.StringType },
                    navArgument("title") { type = NavType.StringType },
                ),
            ) { entry ->
                LiveLogScreen(
                    repo = repo,
                    runId = decArg(entry.arguments?.getString("runId")),
                    instId = decArg(entry.arguments?.getString("instId")),
                    title = decArg(entry.arguments?.getString("title")),
                    onBack = { nav.popBackStack() },
                )
            }

            composable(
                route = "timeline/{runId}/{instId}/{title}",
                arguments = listOf(
                    navArgument("runId") { type = NavType.StringType },
                    navArgument("instId") { type = NavType.StringType },
                    navArgument("title") { type = NavType.StringType },
                ),
            ) { entry ->
                TimelineScreen(
                    repo = repo,
                    runId = decArg(entry.arguments?.getString("runId")),
                    instId = decArg(entry.arguments?.getString("instId")),
                    title = decArg(entry.arguments?.getString("title")),
                    onBack = { nav.popBackStack() },
                )
            }

            composable(
                route = "files/{runId}/{instId}/{title}",
                arguments = listOf(
                    navArgument("runId") { type = NavType.StringType },
                    navArgument("instId") { type = NavType.StringType },
                    navArgument("title") { type = NavType.StringType },
                ),
            ) { entry ->
                val rId = decArg(entry.arguments?.getString("runId"))
                val iId = decArg(entry.arguments?.getString("instId"))
                val t = decArg(entry.arguments?.getString("title"))
                FilesScreen(
                    repo = repo,
                    runId = rId,
                    instId = iId,
                    title = t,
                    onOpenPreview = { path -> nav.navigate("preview/${encArg(rId)}/${encArg(iId)}/${encArg(path)}/${encArg(t)}") },
                    onBack = { nav.popBackStack() },
                )
            }

            composable(
                route = "preview/{runId}/{instId}/{path}/{title}",
                arguments = listOf(
                    navArgument("runId") { type = NavType.StringType },
                    navArgument("instId") { type = NavType.StringType },
                    navArgument("path") { type = NavType.StringType },
                    navArgument("title") { type = NavType.StringType },
                ),
            ) { entry ->
                PreviewScreen(
                    repo = repo,
                    runId = decArg(entry.arguments?.getString("runId")),
                    instId = decArg(entry.arguments?.getString("instId")),
                    entryPath = decArg(entry.arguments?.getString("path")),
                    title = decArg(entry.arguments?.getString("title")),
                    onBack = { nav.popBackStack() },
                )
            }
        }
    }
}
