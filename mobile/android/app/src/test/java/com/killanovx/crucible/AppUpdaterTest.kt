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
}
