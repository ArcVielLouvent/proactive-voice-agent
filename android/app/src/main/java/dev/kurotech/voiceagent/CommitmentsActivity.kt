package dev.kurotech.voiceagent

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import dev.kurotech.voiceagent.net.ApiClient
import dev.kurotech.voiceagent.net.ApiException
import dev.kurotech.voiceagent.net.Commitment
import dev.kurotech.voiceagent.net.DemoSession
import dev.kurotech.voiceagent.net.ServerMsg

/**
 * Buku Komitmen dua arah (FR-LED) dalam mode demo, dengan kartu persetujuan dua tahap (FR-APPR-06).
 * Seluruh data demo bersifat sintetis. Alamat server dapat diubah di layar ini.
 */
class CommitmentsActivity : Activity() {
    private lateinit var store: KeyValueStore
    private lateinit var content: LinearLayout
    private var session: DemoSession? = null
    private var commitments: List<Commitment> = emptyList()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SharedPrefsStore(this)
        content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 40, 32, 40) }
        setContentView(ScrollView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            addView(content)
        })
        render()
    }

    private fun serverUrl() = store.getString("server_url", "http://10.0.2.2:8080")
    private fun api() = ApiClient(serverUrl(), store.getString("token", ""))
    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()

    private fun <T> bg(work: () -> T, done: (T) -> Unit) {
        Thread {
            try {
                val r = work()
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
        val s = session
        if (s == null) {
            content.addView(label("Alamat server (emulator: 10.0.2.2 mengarah ke komputer pengembang)"))
            val url = EditText(this).apply { setText(serverUrl()); setSingleLine() }
            content.addView(url)
            content.addView(label("Pilih profil demo (data sintetis):", 16f, true))
            for ((id, name) in listOf("mahasiswa" to "Mahasiswa", "karyawan" to "Karyawan", "founder" to "Founder startup", "freelancer" to "Freelancer")) {
                content.addView(Button(this).apply {
                    text = name
                    setOnClickListener {
                        store.putString("server_url", url.text.toString().trim())
                        store.putString("token", "")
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
            setOnClickListener { store.putString("token", ""); session = null; commitments = emptyList(); render() }
        })
        content.addView(Button(this).apply { text = "Muat ulang komitmen"; setOnClickListener { refresh() } })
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
            toast(if (created.isEmpty()) "Sudah pernah ditangkap." else "${created.size} usulan komitmen. Setujui untuk menjadikannya tugas.")
            refresh()
        }

    private fun decide(id: String, approve: Boolean) = bg({ api().decideCommitment(id, approve) }) { refresh() }

    private fun reply(sourceId: String) {
        val input = EditText(this).apply { setText("Baik, terima kasih. Akan saya kerjakan sesuai tenggat.") }
        AlertDialog.Builder(this).setTitle("Isi balasan").setView(input)
            .setPositiveButton("Lanjut") { _, _ ->
                bg({ api().proposeReply(sourceId, input.text.toString()) }) { handle(listOf(it)) }
            }.setNegativeButton("Batal", null).show()
    }

    private fun handle(msgs: List<ServerMsg>) {
        for (m in msgs) when (m) {
            is ServerMsg.ApprovalRequest -> showApproval(m)
            is ServerMsg.ActionResult -> toast(when (m.status) {
                "EXECUTED" -> "Terkirim."
                "REJECTED" -> "Dibatalkan, tidak ada yang dikirim."
                "EXPIRED" -> "Kedaluwarsa, tidak ada yang dikirim."
                "FAILED" -> "Gagal mengirim."
                else -> m.status
            })
            is ServerMsg.Sentence -> toast(m.text)
            is ServerMsg.Error -> toast(m.message)
            is ServerMsg.Unknown -> Unit
        }
    }

    private fun showApproval(r: ServerMsg.ApprovalRequest) {
        val final = r.readback.startsWith("Konfirmasi akhir")
        AlertDialog.Builder(this)
            .setTitle(if (final) "Konfirmasi akhir" else "Setujui balasan?")
            .setMessage(r.readback)
            .setCancelable(false)
            .setPositiveButton(if (final) "Setujui dan kirim" else "Setujui") { _, _ -> sendDecision(r.actionId, "approve") }
            .setNegativeButton("Tolak") { _, _ -> sendDecision(r.actionId, "reject") }
            .show()
    }

    // Konfirmasi lewat ketukan di layar (channel "popup"): valid untuk tahap pertama dan wajib untuk tahap akhir.
    private fun sendDecision(actionId: String, decision: String) =
        bg({ api().decideAction(actionId, "popup", decision) }) { handle(it) }
}
