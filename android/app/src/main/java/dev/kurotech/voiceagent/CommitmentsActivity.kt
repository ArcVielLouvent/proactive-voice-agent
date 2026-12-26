package dev.kurotech.voiceagent

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException as GmsApiException
import dev.kurotech.voiceagent.net.ApiClient
import dev.kurotech.voiceagent.net.ApiException
import dev.kurotech.voiceagent.net.Commitment
import dev.kurotech.voiceagent.net.DemoSession
import dev.kurotech.voiceagent.net.ServerMsg

/**
 * Buku Komitmen dua arah (FR-LED) untuk akun demo (data sintetis) atau akun Google,
 * dengan kartu persetujuan dua tahap (FR-APPR-06). Alamat server dapat diubah di layar ini.
 */
class CommitmentsActivity : Activity() {
    private lateinit var store: KeyValueStore
    private lateinit var content: LinearLayout
    private var session: DemoSession? = null
    private var commitments: List<Commitment> = emptyList()
    private var googleClientId: String? = null
    private var forcedConsent = false
    private val trace = ArrayDeque<String>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SharedPrefsStore(this)
        content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 40, 32, 40) }
        setContentView(ScrollView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            addView(content)
        })
        render()
        // tombol login hanya muncul bila server sudah punya kredensial Google
        bg({ api().googleClientId() }) { googleClientId = it; render() }
        if (isGoogle()) refresh()
    }

    private fun isGoogle() = store.getString("account", "") == "google" && store.getString("token", "").isNotEmpty()

    private fun signInGoogle(forceConsent: Boolean) {
        val clientId = googleClientId ?: return
        forcedConsent = forceConsent
        Identity.getAuthorizationClient(this).authorize(GoogleLogin.request(clientId, forceConsent))
            .addOnSuccessListener { result ->
                val pending = result.pendingIntent
                if (result.hasResolution() && pending != null) {
                    startIntentSenderForResult(pending.intentSender, REQUEST_GOOGLE, null, 0, 0, 0)
                } else {
                    finishGoogle(result.serverAuthCode)
                }
            }
            .addOnFailureListener { toast(googleError(it)) }
    }

    private fun googleError(e: Exception): String {
        val code = (e as? GmsApiException)?.statusCode
        return "Login Google gagal" + (if (code != null) " (kode $code)" else "") + "."
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_GOOGLE) return
        if (data == null) {
            toast("Login dibatalkan.")
            return
        }
        try {
            finishGoogle(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data).serverAuthCode)
        } catch (e: Exception) {
            toast(googleError(e))
        }
    }

    private fun finishGoogle(code: String?) {
        if (code == null) {
            toast("Google tidak memberikan kode otorisasi.")
            return
        }
        store.putString("token", "")
        bg({ ApiClient(serverUrl()).signInGoogle(code) }) { g ->
            if (!g.linked) {
                // server belum mendapat refresh token: minta persetujuan ulang sekali
                if (!forcedConsent) signInGoogle(true) else toast("Akun belum tersambung. Coba lagi.")
                return@bg
            }
            session = null
            commitments = emptyList()
            store.putString("account", "google")
            store.putString("email", g.email)
            store.putString("token", g.token)
            if (g.missing.isNotEmpty()) toast("Sebagian izin Gmail atau Kalender tidak dicentang; fiturnya tidak akan jalan.")
            val prefs = AgentSettings(store)
            bg({ api().updateSettings(prefs.voiceEnabled, prefs.replyDraftingEnabled) }) { render(); refresh() }
        }
    }

    private fun signOut() {
        store.putString("token", "")
        store.putString("account", "")
        session = null
        commitments = emptyList()
        render()
    }

    private fun renderGoogle() {
        content.addView(label("Masuk sebagai ${store.getString("email", "akun Google")}"))
        content.addView(label("Server membaca pengirim, subjek, dan cuplikan email serta kalender Anda. Balasan dan acara baru hanya dijalankan setelah Anda setujui. Data yang disamarkan diproses model AI gratis: pakai akun uji.", 13f))
        content.addView(Button(this).apply {
            text = "Periksa email baru"
            setOnClickListener {
                bg({ api().scanMail() }) { (read, proposed) ->
                    toast("$read email dibaca, $proposed usulan komitmen.")
                    refresh()
                }
            }
        })
        renderAgent()
        content.addView(Button(this).apply { text = "Muat ulang komitmen"; setOnClickListener { refresh() } })
        content.addView(Button(this).apply {
            text = "Putuskan Google dan keluar"
            setOnClickListener { bg({ api().disconnectGoogle() }) { signOut(); toast("Akun Google diputus.") } }
        })
        renderCommitments()
    }

    private fun showText(title: String, message: String) {
        AlertDialog.Builder(this).setTitle(title).setMessage(message).setPositiveButton("Tutup", null).show()
    }

    private fun serverUrl() = store.getString("server_url", BuildConfig.SERVER_URL)
    private fun api() = ApiClient(serverUrl(), store.getString("token", ""))
    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()

    private fun <T> bg(work: () -> T, done: (T) -> Unit) {
        Thread {
            try {
                val r = try {
                    work()
                } catch (e: ApiException) {
                    // token Google berumur 1 jam: perbarui diam-diam lalu ulangi sekali
                    if (e.code != 401 || store.getString("account", "") != "google" || !GoogleLogin.refreshToken(applicationContext, store)) throw e
                    work()
                }
                runOnUiThread { done(r) }
            } catch (e: ApiException) {
                runOnUiThread { toast("Server: ${e.message}") }
            } catch (e: Exception) {
                runOnUiThread { toast("Tidak dapat terhubung ke server. Periksa alamat dan jaringan.") }
            }
        }.start()
    }

    private fun label(t: String, size: Float = 15f, bold: Boolean = false) = TextView(this).apply {
        text = t; textSize = size; setPadding(0, 12, 0, 6)
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    }

    private fun render() {
        content.removeAllViews()
        content.addView(label("Buku Komitmen", 22f, true))
        if (isGoogle()) {
            renderGoogle()
            return
        }
        val s = session
        if (s == null) {
            if (googleClientId != null) {
                content.addView(Button(this).apply { text = "Masuk dengan Google"; setOnClickListener { signInGoogle(false) } })
            } else {
                content.addView(label("Login Google belum aktif di server ini.", 13f))
            }
            content.addView(label("Alamat server (biarkan bawaan, kecuali memakai server sendiri)"))
            val url = EditText(this).apply { setText(serverUrl()); setSingleLine() }
            content.addView(url)
            content.addView(label("Pilih profil demo (data sintetis):", 16f, true))
            for ((id, name) in listOf("mahasiswa" to "Mahasiswa", "karyawan" to "Karyawan", "founder" to "Founder startup", "freelancer" to "Freelancer")) {
                content.addView(Button(this).apply {
                    text = name
                    setOnClickListener {
                        store.putString("server_url", url.text.toString().trim())
                        store.putString("token", "")
                        store.putString("account", "")
                        bg({
                            val s = api().createDemoSession(id)
                            val prefs = AgentSettings(store)
                            ApiClient(serverUrl(), s.token).updateSettings(prefs.voiceEnabled, prefs.replyDraftingEnabled)
                            s
                        }) { session = it; store.putString("token", it.token); render(); refresh() }
                    }
                })
            }
            return
        }
        content.addView(label(s.banner, 13f, true))
        content.addView(label("Profil: ${s.label}"))
        content.addView(label("Notifikasi dari aplikasi yang Anda izinkan dikirim (tersamar) ke akun ini. Selama memakai akun demo, uji dengan pesan buatan."))
        content.addView(Button(this).apply {
            text = "Keluar dan hentikan pengiriman"
            setOnClickListener { signOut() }
        })
        content.addView(Button(this).apply { text = "Muat ulang komitmen"; setOnClickListener { refresh() } })
        renderAgent()
        content.addView(label("Pesan masuk", 17f, true))
        for (m in s.messages) {
            content.addView(label("${m.senderName}: ${m.snippet}"))
            content.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                addView(Button(context).apply { text = "Tangkap"; setOnClickListener { capture(m.maskedText, m.id) } })
                addView(Button(context).apply {
                    text = if (m.channel == "gmail") "Balas" else "Balas (belum untuk chat)"
                    isEnabled = m.channel == "gmail" && AgentSettings(store).replyDraftingEnabled
                    setOnClickListener { reply(m.id) }
                })
            })
        }
        if (!AgentSettings(store).replyDraftingEnabled) content.addView(label("Draf dan kirim balasan dimatikan di Pengaturan."))
        renderCommitments()
    }

    /** Perintah bebas dan jejak kerja agen: apa yang dipanggil, apa yang menunggu persetujuan, apa hasilnya. */
    private fun renderAgent() {
        content.addView(label("Tanya atau suruh Noters", 17f, true))
        val input = EditText(this).apply { hint = "Contoh: jadwalkan rapat besok jam 10"; setSingleLine() }
        content.addView(input)
        content.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(Button(context).apply {
                text = "Kirim perintah"
                setOnClickListener {
                    val command = input.text.toString().trim()
                    if (command.isNotEmpty()) {
                        note("Anda: $command")
                        bg({ api().command(command) }) { handle(it); refresh() }
                    }
                }
            })
            addView(Button(context).apply {
                text = "Daily Briefing"
                setOnClickListener { bg({ api().briefing() }) { note("Briefing: $it"); render(); showText("Daily Briefing", it) } }
            })
        })
        if (trace.isNotEmpty()) {
            content.addView(label("Jejak agen", 17f, true))
            for (line in trace) content.addView(label(line, 13f))
        }
    }

    private fun note(line: String) {
        trace.addFirst(line)
        while (trace.size > 6) trace.removeLast()
    }

    private fun renderCommitments() {
        for ((dir, title) in listOf("saya" to "Janji saya", "mereka" to "Janji mereka")) {
            content.addView(label(title, 17f, true))
            val rows = commitments.filter { it.direction == dir && it.status != "REJECTED" }
            if (rows.isEmpty()) content.addView(label("Belum ada."))
            for (c in rows) {
                content.addView(label("${c.title}" + (c.counterpart?.let { " ($it)" } ?: "") + (c.dueAt?.let { "\nTenggat: $it" } ?: "") + "\nStatus: ${c.status}"))
                if (c.status == "PROPOSED") {
                    content.addView(LinearLayout(this).apply {
                        orientation = LinearLayout.HORIZONTAL
                        addView(Button(context).apply { text = "Setujui"; setOnClickListener { decide(c.id, true) } })
                        addView(Button(context).apply { text = "Tolak"; setOnClickListener { decide(c.id, false) } })
                    })
                }
            }
        }
    }

    private fun refresh(): Unit = bg({ api().commitments() }) { commitments = it; render() }

    private fun capture(maskedText: String, ref: String) =
        bg({ api().capture(maskedText, ref) }) { created ->
            note("Disamarkan di HP, diekstrak model: " + (created.joinToString { it.title }.ifEmpty { "sudah pernah ditangkap" }))
            toast(if (created.isEmpty()) "Sudah pernah ditangkap." else "${created.size} usulan komitmen. Setujui untuk menjadikannya tugas.")
            refresh()
        }

    private fun decide(id: String, approve: Boolean) = bg({ api().decideCommitment(id, approve) }) {
        note(if (approve) "Anda menyetujui komitmen; tugas dibuat di database" else "Anda menolak usulan")
        refresh()
    }

    private fun reply(sourceId: String) {
        val input = EditText(this).apply { setText("Baik, terima kasih. Akan saya kerjakan sesuai tenggat.") }
        AlertDialog.Builder(this).setTitle("Isi balasan").setView(input)
            .setPositiveButton("Lanjut") { _, _ ->
                bg({ api().proposeReply(sourceId, input.text.toString()) }) { handle(listOf(it)) }
            }.setNegativeButton("Batal", null).show()
    }

    private fun handle(msgs: List<ServerMsg>) {
        for (m in msgs) when (m) {
            is ServerMsg.ApprovalRequest -> {
                note("Menunggu persetujuan Anda (${m.tier})")
                showApproval(m)
            }
            is ServerMsg.ActionResult -> toast(when (m.status) {
                "EXECUTED" -> "Sudah dijalankan."
                "REJECTED" -> "Dibatalkan, tidak ada yang dijalankan."
                "EXPIRED" -> "Kedaluwarsa, tidak ada yang dijalankan."
                "FAILED" -> "Gagal dijalankan."
                else -> m.status
            })
            is ServerMsg.Sentence -> note("Noters: ${m.text}")
            is ServerMsg.Trace -> note(m.text)
            is ServerMsg.Error -> toast(m.message)
            is ServerMsg.Unknown -> Unit
        }
        render()
    }

    private fun showApproval(r: ServerMsg.ApprovalRequest) {
        val final = r.readback.startsWith("Konfirmasi akhir")
        AlertDialog.Builder(this)
            .setTitle(if (final) "Konfirmasi akhir" else "Setujui?")
            .setMessage(r.readback)
            .setCancelable(false)
            .setPositiveButton(if (final) "Setujui dan jalankan" else "Setujui") { _, _ -> sendDecision(r.actionId, "approve") }
            .setNegativeButton("Tolak") { _, _ -> sendDecision(r.actionId, "reject") }
            .show()
    }

    // Konfirmasi lewat ketukan di layar (channel "popup"): valid untuk tahap pertama dan wajib untuk tahap akhir.
    private fun sendDecision(actionId: String, decision: String) =
        bg({ api().decideAction(actionId, "popup", decision) }) { handle(it) }

    private companion object {
        const val REQUEST_GOOGLE = 41
    }
}
