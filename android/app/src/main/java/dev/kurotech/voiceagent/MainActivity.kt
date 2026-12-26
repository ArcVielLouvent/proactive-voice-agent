package dev.kurotech.voiceagent

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Layar uji cepat (spike) untuk jalur pemicu dan panggilan (SRS 4.8, Lampiran D butir 8).
 * Hasil dibaca dari logcat: adb logcat -s SPIKE
 */
class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!AgentSettings(SharedPrefsStore(this)).onboardingDone) {
            startActivity(Intent(this, OnboardingActivity::class.java))
            finish()
            return
        }
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 48, 32, 32) }
        root.addView(TextView(this).apply {
            text = "Noters"
            textSize = 28f
        })
        fun add(label: String, onClick: () -> Unit) =
            root.addView(Button(this).apply { text = label; setOnClickListener { onClick() } })

        add("Buku Komitmen") { startActivity(Intent(this, CommitmentsActivity::class.java)) }
        add("Pengaturan (suara, balasan, aplikasi notifikasi)") {
            startActivity(Intent(this, OnboardingActivity::class.java).putExtra(OnboardingActivity.EXTRA_SETTINGS_MODE, true))
        }
        // alat uji perangkat disembunyikan dari pengguna biasa; layar Beranda menggantikan layar ini
        val first = root.childCount
        add("Alat uji perangkat") {
            for (i in first + 1 until root.childCount) root.getChildAt(i).visibility = android.view.View.VISIBLE
        }
        add("Minta izin mikrofon dan notifikasi") {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        add("A1: mulai layanan mikrofon latar depan") {
            startForegroundService(Intent(this, SpikeMicService::class.java))
        }
        add("A1 dari latar belakang: tunggu 15 detik lalu mulai (tekan Home segera)") {
            window.decorView.postDelayed({
                try { startForegroundService(Intent(this, SpikeMicService::class.java)) }
                catch (e: Exception) { android.util.Log.e("SPIKE", "A1-latar belakang DITOLAK: ${e::class.java.simpleName}") }
            }, 15_000)
        }
        add("A2: buka akses notifikasi (aktifkan Noters)") {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
        add("A3: notifikasi layar penuh (kunci layar, lalu tekan)") { fullScreenTest() }
        add("B: pilih asisten default") {
            startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
        }
        for (i in first + 1 until root.childCount) root.getChildAt(i).visibility = android.view.View.GONE
        setContentView(root)
    }

    private fun fullScreenTest() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("alert", "Peringatan", NotificationManager.IMPORTANCE_HIGH))
        val pi = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = android.app.Notification.Builder(this, "alert")
            .setContentTitle("Spike: notifikasi layar penuh")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setFullScreenIntent(pi, true)
            .build()
        window.decorView.postDelayed({ nm.notify(2, n) }, 10_000)
        android.util.Log.i("SPIKE", "A3 notifikasi layar penuh dijadwalkan 10 detik lagi")
    }
}
