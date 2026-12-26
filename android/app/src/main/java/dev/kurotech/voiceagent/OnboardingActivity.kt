package dev.kurotech.voiceagent

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.Toast
import dev.kurotech.voiceagent.net.ApiClient
import dev.kurotech.voiceagent.ui.Palette
import dev.kurotech.voiceagent.ui.Weight
import dev.kurotech.voiceagent.ui.add
import dev.kurotech.voiceagent.ui.button
import dev.kurotech.voiceagent.ui.card
import dev.kurotech.voiceagent.ui.column
import dev.kurotech.voiceagent.ui.dp
import dev.kurotech.voiceagent.ui.font
import dev.kurotech.voiceagent.ui.text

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

        val root = column().apply { setPadding(dp(20), dp(28), dp(20), dp(28)) }
        root.add(text(if (settingsMode) "Pengaturan" else "Sebelum mulai", 28f, Weight.EXTRABOLD, Palette.INK))
        root.add(text("Noters mencatat janji dari pesan dan email, mengingatkan tepat waktu, dan meminta persetujuanmu sebelum melakukan apa pun. Semua pilihan bisa diubah kapan saja.", 14f, color = Palette.MUTED), top = 6)

        fun toggle(title: String, about: String, on: Boolean): Switch {
            val box = card(Palette.SURFACE, Palette.LINE)
            val sw = Switch(this).apply { text = title; isChecked = on; typeface = font(Weight.SEMIBOLD); textSize = 16f; setTextColor(Palette.INK) }
            box.add(sw)
            box.add(text(about, 13f, color = Palette.MUTED), top = 6)
            root.add(box, top = 14)
            return sw
        }
        val voice = toggle("Pakai suara", "Bila dimatikan, semua tetap bisa lewat layar dan izin mikrofon tidak diminta.", settings.voiceEnabled)
        val reply = toggle("Boleh menyusun balasan", "Setiap balasan tetap harus kamu setujui dua kali, dan penerimanya dicek ulang.", settings.replyDraftingEnabled)

        val apps = card(Palette.SURFACE, Palette.LINE)
        apps.add(text("Notifikasi yang boleh dibaca", 16f, Weight.SEMIBOLD, Palette.INK))
        apps.add(text("Aplikasi yang tidak dipilih tidak dibaca sama sekali. Data pribadi disamarkan di HP sebelum dikirim.", 13f, color = Palette.MUTED), top = 4)
        val allowed = settings.allowlist
        val boxes = mutableListOf<Pair<String, CheckBox>>()
        for ((pkg, label) in knownApps) {
            if (!isInstalled(pkg)) continue
            val cb = CheckBox(this).apply { text = label; isChecked = allowed.isAllowed(pkg); typeface = font(Weight.REGULAR) }
            boxes += pkg to cb
            apps.add(cb, top = 4)
        }
        if (boxes.isEmpty()) apps.add(text("Belum ada aplikasi chat atau email yang dikenali di HP ini.", 13f, color = Palette.MUTED), top = 8)
        root.add(apps, top = 14)

        root.add(button(if (settingsMode) "Simpan" else "Mulai") {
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
            if (!settingsMode) startActivity(Intent(this, HomeActivity::class.java))
            finish()
        }, top = 22)

        setContentView(ScrollView(this).apply { addView(root, LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT) })
    }

    /** Bila sudah masuk, saklar ikut diterapkan di server; kegagalan diberitahukan, tidak disembunyikan. */
    private fun syncServer() {
        val store = SharedPrefsStore(this)
        val token = store.getString("token", "")
        if (token.isEmpty()) return
        val url = store.getString("server_url", BuildConfig.SERVER_URL)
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
