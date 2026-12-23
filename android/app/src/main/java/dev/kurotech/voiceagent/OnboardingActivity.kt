package dev.kurotech.voiceagent

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import dev.kurotech.voiceagent.net.ApiClient

/**
 * Onboarding pilihan awal dan layar Pengaturan (mode `settings`). FR-ONB-01 sampai 03:
 * pengguna memilih Suara, draf balasan, dan aplikasi yang dibaca; semuanya dapat diubah kapan saja.
 */
class OnboardingActivity : Activity() {
    private lateinit var settings: AgentSettings

    // Paket aplikasi chat dan email yang umum; hanya yang terpasang yang ditampilkan.
    private val knownApps = listOf(
        "com.whatsapp" to "WhatsApp",
        "com.whatsapp.w4b" to "WhatsApp Business",
        "org.telegram.messenger" to "Telegram",
        "jp.naver.line.android" to "LINE",
        "com.google.android.gm" to "Gmail",
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        settings = AgentSettings(SharedPrefsStore(this))
        val settingsMode = intent.getBooleanExtra(EXTRA_SETTINGS_MODE, false)

        fun text(t: String, size: Float = 15f, bold: Boolean = false) = TextView(this).apply {
            text = t; textSize = size; setPadding(0, 16, 0, 8)
            if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
        }

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(40, 48, 40, 48) }
        root.addView(text(if (settingsMode) "Pengaturan" else "Selamat datang", 22f, true))
        root.addView(text(
            "Asisten ini menangkap janji dan tugas dari pesan dan email Anda, mengingatkan tepat waktu, " +
                "dan meminta persetujuan sebelum mengirim apa pun. Pilihan di bawah dapat diubah kapan saja di Pengaturan."))

        root.addView(text("Suara", 17f, true))
        val voice = Switch(this).apply { text = "Pakai suara (bicara dengan asisten)"; isChecked = settings.voiceEnabled }
        root.addView(voice)
        root.addView(text("Jika dimatikan, semua fitur tetap bisa dipakai lewat tombol dan layar, dan izin mikrofon tidak diminta."))

        root.addView(text("Balasan atas nama Anda", 17f, true))
        val reply = Switch(this).apply { text = "Izinkan asisten menyusun draf dan mengirim balasan"; isChecked = settings.replyDraftingEnabled }
        root.addView(reply)
        root.addView(text("Setiap balasan tetap harus Anda setujui dua kali, dan penerimanya diperiksa ulang terhadap pesan asal."))

        root.addView(text("Aplikasi yang boleh dibaca notifikasinya", 17f, true))
        root.addView(text("Notifikasi dari aplikasi yang tidak dipilih tidak dibaca sama sekali. Data pribadi disamarkan di HP ini sebelum dikirim ke server."))
        val allowed = settings.allowlist
        val boxes = mutableListOf<Pair<String, CheckBox>>()
        for ((pkg, label) in knownApps) {
            if (!isInstalled(pkg)) continue
            val cb = CheckBox(this).apply { text = label; isChecked = allowed.isAllowed(pkg) }
            boxes += pkg to cb
            root.addView(cb)
        }
        if (boxes.isEmpty()) root.addView(text("Belum ada aplikasi yang dikenali terpasang."))

        root.addView(Button(this).apply {
            text = if (settingsMode) "Simpan" else "Mulai"
            setOnClickListener {
                settings.voiceEnabled = voice.isChecked
                settings.replyDraftingEnabled = reply.isChecked
                var list = AppAllowlist.empty()
                for ((pkg, cb) in boxes) if (cb.isChecked) list = list.with(pkg)
                settings.allowlist = list
                settings.onboardingDone = true
                syncServer()
                // Izin hanya diminta bila relevan dengan pilihan (FR-ONB-02, FR-ONB-03)
                if (settings.needsMicrophonePermission() && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 3)
                }
                if (list.size() > 0) startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                if (!settingsMode) startActivity(Intent(this@OnboardingActivity, MainActivity::class.java))
                finish()
            }
        })

        setContentView(ScrollView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            addView(root)
        })
    }

    /** Bila sudah masuk, saklar ikut diterapkan di server; kegagalan diberitahukan, tidak disembunyikan. */
    private fun syncServer() {
        val store = SharedPrefsStore(this)
        val token = store.getString("token", "")
        if (token.isEmpty()) return
        val url = store.getString("server_url", "http://10.0.2.2:8080")
        val app = applicationContext
        val voice = settings.voiceEnabled
        val reply = settings.replyDraftingEnabled
        Thread {
            try {
                ApiClient(url, token).updateSettings(voice, reply)
            } catch (e: Exception) {
                Handler(Looper.getMainLooper()).post {
                    Toast.makeText(app, "Pengaturan tersimpan di HP, tetapi belum sampai ke server.", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    private fun isInstalled(pkg: String): Boolean =
        try { packageManager.getPackageInfo(pkg, 0); true } catch (e: PackageManager.NameNotFoundException) { false }

    companion object { const val EXTRA_SETTINGS_MODE = "settings_mode" }
}
