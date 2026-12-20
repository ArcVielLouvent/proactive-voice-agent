package dev.kurotech.voiceagent

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import dev.kurotech.voiceagent.privacy.PrivacyMasker

/**
 * Pembaca notifikasi (FR-CAP-06). Hanya meneruskan teks TERSAMAR; isi asli tidak dicatat.
 * Kerangka: pengiriman ke server dan ekstraksi komitmen dikerjakan pada Irisan 2.
 */
class AgentNotificationListener : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification) {
        // FR-CAP-09: hanya aplikasi yang diizinkan pengguna; selain itu diabaikan TANPA dibaca isinya
        if (sbn.packageName == packageName) return
        val allow = AppAllowlist.parse(getSharedPreferences("agent", MODE_PRIVATE).getString("allowlist", ""))
        if (!allow.isAllowed(sbn.packageName)) return
        val extras = sbn.notification.extras
        val text = extras.getCharSequence("android.text")?.toString().orEmpty()
        if (text.isBlank()) return
        val masked = PrivacyMasker.mask(text).masked
        // Spike A2: bukti bahwa isi pesan chat terbaca (panjangnya saja yang dicatat)
        Log.i("SPIKE", "A2 notifikasi dari ${sbn.packageName}: panjang=${masked.length} aksiBalas=${sbn.notification.actions?.size ?: 0}")
    }
}
