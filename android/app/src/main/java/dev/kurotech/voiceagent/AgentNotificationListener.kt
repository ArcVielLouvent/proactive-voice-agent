package dev.kurotech.voiceagent

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import dev.kurotech.voiceagent.net.ApiClient
import java.util.concurrent.Executors

/**
 * Pembaca notifikasi (FR-CAP-06). Hanya teks TERSAMAR yang keluar dari HP; isi tidak pernah dicatat.
 * Belum ada antrean offline (UC-36): bila pengiriman gagal, notifikasi yang sama dicoba lagi saat diperbarui.
 */
class AgentNotificationListener : NotificationListenerService() {
    private val recent = RecentRefs()
    private val sender = Executors.newSingleThreadExecutor()

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        // FR-CAP-09: hanya aplikasi yang diizinkan pengguna; selain itu diabaikan TANPA dibaca isinya
        if (sbn.packageName == packageName) return
        val store = SharedPrefsStore(this)
        if (!AgentSettings(store).allowlist.isAllowed(sbn.packageName)) return
        // ringkasan grup dan notifikasi berjalan bukan pesan
        if (sbn.isOngoing || (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        val token = store.getString("token", "")
        if (token.isEmpty()) return // belum masuk: tidak ada yang dikirim
        val extras = sbn.notification.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty()
        val item = NotificationCapture.prepare(sbn.packageName, title, text, sbn.postTime) ?: return
        if (!recent.firstTime(item.externalRef)) return
        val url = store.getString("server_url", "http://10.0.2.2:8080")
        sender.execute {
            try {
                ApiClient(url, token).capture(item.maskedText, item.externalRef)
            } catch (e: Exception) {
                recent.forget(item.externalRef)
                Log.w("CAPTURE", "gagal mengirim: ${e::class.java.simpleName}")
            }
        }
    }

    override fun onDestroy() {
        sender.shutdown()
        super.onDestroy()
    }
}
