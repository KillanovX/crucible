package com.killanovx.crucible

import com.killanovx.crucible.data.updater.AppUpdater
import com.killanovx.crucible.data.updater.GithubRelease
import com.killanovx.crucible.data.updater.GithubReleaseAsset
import com.killanovx.crucible.data.updater.ReleaseNoteBlock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdaterTest {
    @Test
    fun compareSemver_ordersVersionsCorrectly() {
        assertTrue(AppUpdater.compareSemver("0.2.10", "0.2.2") > 0)
        assertTrue(AppUpdater.compareSemver("android-v0.3.0", "0.2.99") > 0)
        assertEquals(0, AppUpdater.compareSemver("android-v0.2.4", "0.2.4"))
        assertTrue(AppUpdater.compareSemver("0.2.1", "0.2.5") < 0)
    }

    @Test
    fun selectLatestAndroidRelease_ignoresDesktopDraftsAndNoApkAssets() {
        val releases = listOf(
            GithubRelease(
                tagName = "v0.2.99",
                name = "Crucible Desktop v0.2.99",
                assets = listOf(GithubReleaseAsset("Crucible-Setup-0.2.99.exe", "https://example.com/setup.exe", 50_000_000)),
            ),
            GithubRelease(
                tagName = "android-v0.2.9",
                draft = true,
                assets = listOf(GithubReleaseAsset("Crucible-Android-v0.2.9.apk", "https://example.com/draft.apk", 12_000_000)),
            ),
            GithubRelease(
                tagName = "android-v0.2.8",
                assets = listOf(GithubReleaseAsset("notes.txt", "https://example.com/notes.txt", 100)),
            ),
            GithubRelease(
                tagName = "android-v0.2.3",
                name = "Crucible Mobile v0.2.3",
                body = "Correções e visual Desktop",
                assets = listOf(GithubReleaseAsset("Crucible-Android-v0.2.3.apk", "https://example.com/v0.2.3.apk", 15_000_000)),
            ),
            GithubRelease(
                tagName = "android-v0.2.2",
                name = "Crucible Mobile v0.2.2",
                assets = listOf(GithubReleaseAsset("Crucible-Android-v0.2.2.apk", "https://example.com/v0.2.2.apk", 14_000_000)),
            ),
        )

        val picked = AppUpdater.selectLatestAndroidRelease(releases, currentVersion = "0.2.1")
        assertNotNull(picked)
        assertEquals("0.2.3", picked?.version)
        assertEquals("Crucible-Android-v0.2.3.apk", picked?.apkName)

        // Já atualizado
        assertNull(AppUpdater.selectLatestAndroidRelease(releases, currentVersion = "0.2.3"))
        assertNull(AppUpdater.selectLatestAndroidRelease(releases, currentVersion = "0.2.5"))
    }

    @Test
    fun `parseReleaseNotes structures markdown headings, bullets, nested items and paragraphs`() {
        val raw = """
            ### Novidades
            - **android:** Exibe release notes completas (`abc1234`)
              - Suporte a histórico de versões
            ### Correções
            * Ajuste na barra superior

            Build da branch `main` (`abc1234`).
        """.trimIndent()

        val blocks = AppUpdater.parseReleaseNotes(raw)
        assertTrue(blocks.any { it is ReleaseNoteBlock.Heading && it.text == "Novidades" })
        assertTrue(blocks.any { it is ReleaseNoteBlock.Bullet && !it.nested && it.text.contains("Exibe release notes completas") })
        assertTrue(blocks.any { it is ReleaseNoteBlock.Bullet && it.nested && it.text.contains("Suporte a histórico de versões") })
        assertTrue(blocks.any { it is ReleaseNoteBlock.Heading && it.text == "Correções" })
        assertTrue(blocks.any { it is ReleaseNoteBlock.Paragraph && it.text.contains("Build da branch") })
    }

    @Test
    fun `listAndroidReleases filters non-android and draft releases and sorts newest first`() {
        val apkAsset = GithubReleaseAsset("Crucible-Android-v0.2.7.apk", "https://example.com/a.apk", 1024L)
        val releases = listOf(
            GithubRelease(tagName = "v0.2.21", name = "Desktop", body = "desktop", draft = false, prerelease = false, htmlUrl = "", assets = listOf(apkAsset)),
            GithubRelease(tagName = "android-v0.2.8", name = "Draft", body = "draft", draft = true, prerelease = false, htmlUrl = "", assets = listOf(apkAsset)),
            GithubRelease(tagName = "android-v0.2.6", name = "v0.2.6", body = "old", draft = false, prerelease = false, htmlUrl = "https://example.com/6", assets = listOf(apkAsset)),
            GithubRelease(tagName = "android-v0.2.7", name = "v0.2.7", body = "new", draft = false, prerelease = false, htmlUrl = "https://example.com/7", assets = listOf(apkAsset)),
            GithubRelease(tagName = "android-v0.2.5", name = "NoApk", body = "no apk", draft = false, prerelease = false, htmlUrl = "", assets = emptyList()),
        )

        val listed = AppUpdater.listAndroidReleases(releases)
        assertEquals(2, listed.size)
        assertEquals("0.2.7", listed[0].version)
        assertEquals("0.2.6", listed[1].version)
    }

    @Test
    fun `mapInstallStatus handles pending user action, success, abort and failure codes`() {
        assertEquals(
            com.killanovx.crucible.data.updater.PackageInstallOutcome.PendingUserAction,
            AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_PENDING_USER_ACTION),
        )
        assertEquals(
            com.killanovx.crucible.data.updater.PackageInstallOutcome.Success,
            AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_SUCCESS),
        )

        val aborted = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_ABORTED)
        assertTrue(aborted is com.killanovx.crucible.data.updater.PackageInstallOutcome.Aborted)
        assertEquals(
            "Instalação cancelada.",
            (aborted as com.killanovx.crucible.data.updater.PackageInstallOutcome.Aborted).message,
        )

        val conflict = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_CONFLICT)
        assertTrue(conflict is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((conflict as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("assinatura", ignoreCase = true))

        val storage = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_STORAGE)
        assertTrue(storage is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((storage as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("Espaço insuficiente", ignoreCase = true))

        val invalid = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_INVALID)
        assertTrue(invalid is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((invalid as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("APK inválido", ignoreCase = true))

        val incompatible = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_INCOMPATIBLE)
        assertTrue(incompatible is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((incompatible as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("compatível", ignoreCase = true))

        val blocked = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_BLOCKED)
        assertTrue(blocked is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((blocked as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("bloqueada", ignoreCase = true))

        val timeout = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE_TIMEOUT)
        assertTrue(timeout is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((timeout as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("Tempo limite", ignoreCase = true))

        val genericWithDetail = AppUpdater.mapInstallStatus(
            android.content.pm.PackageInstaller.STATUS_FAILURE,
            "INSTALL_FAILED_VERIFICATION_FAILURE",
        )
        assertTrue(genericWithDetail is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((genericWithDetail as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("INSTALL_FAILED_VERIFICATION_FAILURE"))

        val genericNoDetail = AppUpdater.mapInstallStatus(android.content.pm.PackageInstaller.STATUS_FAILURE, null)
        assertTrue(genericNoDetail is com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure)
        assertTrue((genericNoDetail as com.killanovx.crucible.data.updater.PackageInstallOutcome.Failure).message.contains("código"))
    }
}
