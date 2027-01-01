package dev.kurotech.voiceagent

import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.Window
import android.view.inputmethod.EditorInfo
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Toast
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException as GmsApiException
import dev.kurotech.voiceagent.net.ApiClient
import dev.kurotech.voiceagent.net.ApiException
import dev.kurotech.voiceagent.net.Commitment
import dev.kurotech.voiceagent.net.DemoSession
import dev.kurotech.voiceagent.net.Overview
import dev.kurotech.voiceagent.net.ServerMsg
import dev.kurotech.voiceagent.ui.CapacityRing
import dev.kurotech.voiceagent.ui.Kind
import dev.kurotech.voiceagent.ui.Palette
import dev.kurotech.voiceagent.ui.Weight
import dev.kurotech.voiceagent.ui.actions
import dev.kurotech.voiceagent.ui.add
import dev.kurotech.voiceagent.ui.button
import dev.kurotech.voiceagent.ui.card
import dev.kurotech.voiceagent.ui.column
import dev.kurotech.voiceagent.ui.dp
import dev.kurotech.voiceagent.ui.field
import dev.kurotech.voiceagent.ui.row
import dev.kurotech.voiceagent.ui.shape
import dev.kurotech.voiceagent.ui.tappableCard
import dev.kurotech.voiceagent.ui.text
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Layar utama Noters: Beranda, Janji, Tanya, Atur. Semua aksi tulis lewat lembar persetujuan (FR-APPR);
 * data demo bersifat sintetis.
 */
class HomeActivity : Activity() {
    private enum class Tab(val label: String, val icon: Int) {
        BERANDA("Beranda", R.drawable.ic_home),
        JANJI("Janji", R.drawable.ic_list),
        TANYA("Tanya", R.drawable.ic_chat),
        ATUR("Atur", R.drawable.ic_sliders),
    }

    private enum class Who { USER, AGENT, TRACE }

    private lateinit var store: KeyValueStore
    private lateinit var content: LinearLayout
    private lateinit var scroll: ScrollView
    private lateinit var composer: LinearLayout
    private lateinit var nav: LinearLayout

    private var tab = Tab.BERANDA
    private var voice: Voice? = null
    private lateinit var mic: android.widget.Button
    private var pending: ServerMsg.ApprovalRequest? = null
    private var sheetOpen: Dialog? = null
    private var shownTab: Tab? = null
    private var session: DemoSession? = null
    private var commitments: List<Commitment> = emptyList()
    private var overview: Overview? = null
    private var showTheirs = false
    private var busy = false
    private var googleClientId: String? = null
    private var forcedConsent = false
    private val log = ArrayDeque<Pair<Who, String>>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SharedPrefsStore(this)
        if (!AgentSettings(store).onboardingDone) {
            startActivity(Intent(this, OnboardingActivity::class.java))
            finish()
            return
        }
        content = column().apply { setPadding(dp(20), dp(20), dp(20), dp(24)) }
        scroll = ScrollView(this).apply { addView(content) }
        composer = row().apply { setPadding(dp(16), dp(8), dp(16), dp(8)) }
        buildComposer()
        mic = button(VoiceState.IDLE.label) {}
        voice = Voice(this, { state, partial ->
            mic.text = if (partial.isBlank()) state.label else partial
            mic.background = shape(when (state) { VoiceState.LISTENING -> Palette.DANGER_TEXT; VoiceState.SPEAKING -> Palette.INK; else -> Palette.PEN }, 28)
            mic.animate().scaleX(if (state == VoiceState.LISTENING) 1.03f else 1f).setDuration(200).start()
        }, ::heard)
        nav = row().apply { setBackgroundColor(Palette.SURFACE); setPadding(dp(8), dp(6), dp(8), dp(6)) }
        setContentView(column().apply {
            addView(scroll, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            add(mic.also { it.setOnClickListener { talk() } })
            add(composer)
            add(nav)
        })
        render()
        // tombol Google hanya muncul bila server sudah punya kredensial
        bg({ api().googleClientId() }, quiet = true) { googleClientId = it; render() }
        if (isGoogle()) refresh()
    }

    override fun onResume() {
        super.onResume()
        if (::content.isInitialized) render()
    }

    private fun isGoogle() = store.getString("account", "") == "google" && store.getString("token", "").isNotEmpty()
    private fun signedIn() = isGoogle() || session != null
    private fun serverUrl() = store.getString("server_url", BuildConfig.SERVER_URL)
    private fun api() = ApiClient(serverUrl(), store.getString("token", ""))
    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()

    private fun <T> bg(work: () -> T, quiet: Boolean = false, done: (T) -> Unit) {
        if (!quiet) setBusy(true)
        Thread {
            var failure: String? = null
            var value: Result<T>? = null
            try {
                value = Result.success(
                    try {
                        work()
                    } catch (e: ApiException) {
                        // token Google berumur 1 jam: perbarui diam-diam lalu ulangi sekali
                        if (e.code != 401 || store.getString("account", "") != "google" || !GoogleLogin.refreshToken(applicationContext, store)) throw e
                        work()
                    },
                )
            } catch (e: ApiException) {
                failure = "Server: ${e.message}"
            } catch (e: Exception) {
                failure = "Tidak dapat terhubung ke server. Periksa jaringan."
            }
            runOnUiThread {
                if (!quiet) setBusy(false)
                val r = value
                if (r != null) done(r.getOrThrow()) else if (!quiet) {
                    toast(failure ?: "Gagal.")
                    voice?.let { if (it.active) it.speak(failure ?: "Gagal.") }
                }
            }
        }.start()
    }

    private fun setBusy(value: Boolean) {
        busy = value
        if (::content.isInitialized) render()
    }

    // ------------------------------------------------------------------ masuk
    private fun startDemo(profile: String) {
        store.putString("token", "")
        store.putString("account", "")
        bg({
            val s = api().createDemoSession(profile)
            val prefs = AgentSettings(store)
            ApiClient(serverUrl(), s.token).updateSettings(prefs.voiceEnabled, prefs.replyDraftingEnabled)
            s
        }) {
            session = it
            store.putString("account", "demo")
            store.putString("token", it.token)
            tab = Tab.BERANDA
            render()
            refresh()
        }
    }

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
            tab = Tab.BERANDA
            val prefs = AgentSettings(store)
            bg({ api().updateSettings(prefs.voiceEnabled, prefs.replyDraftingEnabled) }) { render(); refresh() }
        }
    }

    private fun signOut() {
        store.putString("token", "")
        store.putString("account", "")
        session = null
        commitments = emptyList()
        overview = null
        log.clear()
        tab = Tab.BERANDA
        render()
    }

    // ------------------------------------------------------------------ suara
    private fun talk() {
        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.RECORD_AUDIO), 7)
        } else voice?.toggle()
    }

    private fun heard(words: String) {
        val r = pending ?: return send(words)
        val w = words.lowercase()
        val no = Regex("\\b(tolak|batal|jangan|tidak)\\b").containsMatchIn(w)
        val yes = Regex("\\b(setuju|setujui|lanjutkan)\\b").containsMatchIn(w)
        when {
            no -> answer(r, "voice", "reject")
            !yes -> voice?.speak("Ucapkan setuju atau tolak.")
            r.readback.startsWith("Konfirmasi akhir") -> voice?.speak("Konfirmasi akhir harus diketuk di layar.")
            else -> answer(r, "voice", "approve")
        }
    }

    private fun answer(r: ServerMsg.ApprovalRequest, channel: String, decision: String) {
        pending = null
        sheetOpen?.dismiss()
        bg({ api().decideAction(r.actionId, channel, decision) }) { handle(it); refresh() }
    }

    override fun onPause() { super.onPause(); voice?.stop() }

    override fun onDestroy() { voice?.release(); super.onDestroy() }

    // ------------------------------------------------------------------ aksi
    private fun refresh() {
        bg({ api().commitments() to api().overview() }, quiet = true) { (list, today) ->
            commitments = list
            overview = today
            render()
        }
    }

    private fun note(who: Who, line: String) {
        log.addLast(who to line)
        while (log.size > 30) log.removeFirst()
    }

    private fun capture(maskedText: String, ref: String) {
        bg({ api().capture(maskedText, ref) }) { created ->
            val titles = created.joinToString { it.title }
            note(Who.TRACE, if (created.isEmpty()) "Pesan ini sudah pernah dicatat" else "Disamarkan di HP, dibaca model: $titles")
            toast(if (created.isEmpty()) "Sudah pernah dicatat." else "Usulan baru. Setujui agar menjadi tugas.")
            scroll.post { scroll.scrollTo(0, 0) }
            refresh()
        }
    }

    private fun decide(id: String, approve: Boolean) {
        bg({ api().decideCommitment(id, approve) }) {
            note(Who.TRACE, if (approve) "Janji disetujui; tugas tersimpan di database" else "Usulan ditolak")
            toast(if (approve) "Dicatat sebagai tugas." else "Usulan ditolak.")
            refresh()
        }
    }

    private fun send(command: String) {
        if (command.isBlank()) return
        note(Who.USER, command)
        render()
        bg({ api().command(command) }) { handle(it); refresh() }
    }

    private fun briefing() {
        bg({ api().overview() }) {
            overview = it
            note(Who.AGENT, it.spoken)
            if (AgentSettings(store).voiceEnabled) voice?.speak(it.spoken)
            render()
            val (dialog, sheet) = bottomSheet()
            sheet.add(text("Ringkasan hari ini", 21f, Weight.EXTRABOLD, Palette.INK))
            sheet.add(text(it.spoken, 15f), top = 10)
            sheet.add(button("Tutup", Kind.SECONDARY) { dialog.dismiss() }, top = 20)
            show(dialog, sheet)
        }
    }

    private fun reply(sourceId: String) {
        val input = field("Isi balasan", "Baik, terima kasih. Akan saya kerjakan sesuai tenggat.")
        val box = column().apply { setPadding(dp(20), dp(8), dp(20), 0); add(input) }
        AlertDialog.Builder(this).setTitle("Isi balasan").setView(box)
            .setPositiveButton("Lanjut") { _, _ ->
                bg({ api().proposeReply(sourceId, input.text.toString()) }) { handle(listOf(it)) }
            }.setNegativeButton("Batal", null).show()
    }

    private fun handle(msgs: List<ServerMsg>) {
        for (m in msgs) when (m) {
            is ServerMsg.ApprovalRequest -> {
                note(Who.AGENT, m.readback)
                showApproval(m)
            }
            is ServerMsg.ActionResult -> {
                val result = when (m.status) {
                    "EXECUTED" -> "Sudah dijalankan."
                    "REJECTED" -> "Dibatalkan, tidak ada yang dijalankan."
                    "EXPIRED" -> "Kedaluwarsa, tidak ada yang dijalankan."
                    "FAILED" -> "Gagal dijalankan."
                    else -> m.status
                }
                note(Who.AGENT, result)
                toast(result)
            }
            is ServerMsg.Sentence -> note(Who.AGENT, m.text)
            is ServerMsg.Trace -> note(Who.TRACE, m.text)
            is ServerMsg.Error -> {
                note(Who.AGENT, m.message)
                toast(m.message)
            }
            is ServerMsg.Unknown -> Unit
        }
        val spoken = msgs.mapNotNull {
            when (it) {
                is ServerMsg.ApprovalRequest -> it.readback + ". Setuju atau tolak?"
                is ServerMsg.Sentence -> it.text
                is ServerMsg.Error -> it.message
                else -> null
            }
        }.joinToString(" ")
        voice?.let { if (it.active) it.speak(spoken.ifBlank { "Selesai." }) }
        render()
    }

    /** Lembar persetujuan dari bawah: isi read-back berasal dari server, bukan dari model. */
    private fun showApproval(r: ServerMsg.ApprovalRequest) {
        val final = r.readback.startsWith("Konfirmasi akhir")
        val (dialog, sheet) = bottomSheet()
        if (r.tier == "R3") {
            sheet.add(text("Menyangkut orang lain: perlu dua konfirmasi", 12f, Weight.SEMIBOLD, Palette.INK).apply {
                background = shape(Palette.STABILO, 8)
                setPadding(dp(10), dp(5), dp(10), dp(5))
            }, width = WRAP_CONTENT)
        }
        sheet.add(text(if (final) "Konfirmasi akhir" else "Perlu persetujuanmu", 21f, Weight.EXTRABOLD, Palette.INK), top = 10)
        sheet.add(text(r.readback.removePrefix("Konfirmasi akhir: "), 15f), top = 10)
        fun choose(label: String, kind: Kind, decision: String) = button(label, kind) {
            answer(r, "popup", decision)
        }
        sheet.add(actions(choose("Tolak", Kind.SECONDARY, "reject"), choose(if (final) "Setujui dan jalankan" else "Setujui", Kind.PRIMARY, "approve")), top = 20)
        dialog.setCancelable(false)
        pending = r
        sheetOpen = dialog
        show(dialog, sheet)
    }

    private fun bottomSheet(): Pair<Dialog, LinearLayout> {
        val dialog = Dialog(this)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        return dialog to column(22).apply { background = shape(Palette.SURFACE, 26) }
    }

    private fun show(dialog: Dialog, sheet: View) {
        dialog.setContentView(sheet)
        dialog.show()
        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(MATCH_PARENT, WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
        }
    }

    // ------------------------------------------------------------------ tampilan
    private fun render() {
        val keep = if (shownTab == tab) scroll.scrollY else 0
        content.removeAllViews()
        val inside = signedIn()
        nav.visibility = if (inside) View.VISIBLE else View.GONE
        composer.visibility = if (inside && tab == Tab.TANYA) View.VISIBLE else View.GONE
        if (!inside) {
            welcome()
        } else {
            when (tab) {
                Tab.BERANDA -> home()
                Tab.JANJI -> promises()
                Tab.TANYA -> chat()
                Tab.ATUR -> settings()
            }
            buildNav()
        }
        mic.visibility = if (inside && AgentSettings(store).voiceEnabled && tab != Tab.ATUR) View.VISIBLE else View.GONE
        if (shownTab != tab) for (i in 0 until content.childCount) content.getChildAt(i).apply {
            alpha = 0f
            translationY = dp(16).toFloat()
            animate().alpha(1f).translationY(0f).setStartDelay(i * 35L).setDuration(220).start()
        }
        val toBottom = inside && tab == Tab.TANYA
        shownTab = tab
        scroll.post { if (toBottom) scroll.fullScroll(View.FOCUS_DOWN) else scroll.scrollTo(0, keep) }
    }

    private fun buildNav() {
        nav.removeAllViews()
        for (t in Tab.values()) {
            val on = t == tab
            val color = if (on) Palette.PEN else Palette.MUTED
            val item = column().apply {
                gravity = Gravity.CENTER
                setPadding(0, dp(6), 0, dp(6))
                isClickable = true
                isFocusable = true
                contentDescription = "Tab ${t.label}"
                if (on) background = shape(Palette.PEN_SOFT, 14)
                setOnClickListener { tab = t; render() }
            }
            item.addView(ImageView(this).apply { setImageResource(t.icon); setColorFilter(color) }, LinearLayout.LayoutParams(dp(22), dp(22)))
            item.addView(text(t.label, 12f, if (on) Weight.SEMIBOLD else Weight.REGULAR, color))
            nav.addView(item, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
    }

    private fun section(title: String) = content.add(text(title, 17f, Weight.EXTRABOLD, Palette.INK), top = 24)

    private fun empty(message: String) =
        content.add(card(Palette.SURFACE, Palette.LINE).apply { add(text(message, 14f, color = Palette.MUTED)) }, top = 10)

    private fun welcome() {
        val hero = card(Palette.INK)
        hero.setPadding(dp(24), dp(28), dp(24), dp(28))
        hero.add(text("Noters", 40f, Weight.EXTRABOLD, Palette.SURFACE))
        hero.add(text("Janji tercatat, tidak ada yang terlewat.", 16f, color = Palette.SURFACE), top = 4)
        hero.add(View(this).apply { background = shape(Palette.STABILO, 4) }, top = 16, width = dp(56))
        hero.getChildAt(2).layoutParams.height = dp(8)
        content.add(hero)
        if (busy) content.add(text("Menyiapkan…", 14f, color = Palette.MUTED), top = 12)
        section("Coba dengan data contoh")
        for ((id, name, about) in PROFILES) {
            content.add(tappableCard { startDemo(id) }.apply {
                add(text(name, 16f, Weight.SEMIBOLD, Palette.INK))
                add(text(about, 13f, color = Palette.MUTED), top = 2)
            }, top = 10)
        }
        section("Pakai akunmu sendiri")
        if (googleClientId != null) {
            content.add(button("Masuk dengan Google", Kind.SECONDARY) { signInGoogle(false) }, top = 10)
        } else {
            content.add(text("Login Google belum aktif di server ini.", 13f, color = Palette.MUTED), top = 8)
        }
        content.add(text("Noters membaca pengirim, subjek, cuplikan email, dan kalender; isi lengkap email hanya dibuka saat kamu minta dibacakan atau dibalas. Tidak ada balasan atau acara yang dijalankan tanpa persetujuanmu.", 12f, color = Palette.MUTED), top = 10)
    }

    private fun header(title: String, subtitle: String) {
        content.add(text(subtitle, 13f, color = Palette.MUTED))
        content.add(text(title, 26f, Weight.EXTRABOLD, Palette.INK), top = 2)
        if (busy) content.add(text("Sedang diproses…", 13f, Weight.SEMIBOLD, Palette.PEN), top = 4)
    }

    private fun minutes(m: Int): String = when {
        m >= 60 && m % 60 != 0 -> "${m / 60} jam ${m % 60} menit"
        m >= 60 -> "${m / 60} jam"
        else -> "$m menit"
    }

    private fun home() {
        val today = LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, d MMMM", LOCALE))
        header(today, if (isGoogle()) store.getString("email", "Akun Google") else "Data contoh: ${session?.label ?: ""}")
        capacityCard()
        val waiting = commitments.filter { it.status == "PROPOSED" }
        if (waiting.isNotEmpty()) {
            section("Menunggu persetujuanmu")
            for (c in waiting) content.add(promiseCard(c), top = 10)
        }
        section("Hari ini")
        val events = overview?.events.orEmpty()
        if (events.isEmpty()) empty("Tidak ada acara tersisa hari ini.")
        for (e in events) {
            content.add(card(Palette.SURFACE, Palette.LINE).apply {
                val line = row()
                line.add(text(e.time, 15f, Weight.EXTRABOLD, Palette.PEN), width = dp(64))
                line.add(text(e.title, 15f), width = 0, weight = 1f)
                add(line)
            }, top = 8)
        }
        overview?.conflicts?.firstOrNull()?.let { content.add(text("Jadwal bentrok: $it", 13f, Weight.SEMIBOLD, Palette.DANGER_TEXT), top = 8) }
        content.add(button("Ringkasan hari ini", Kind.SECONDARY) { briefing() }, top = 14)
        inbox()
        val recent = log.filter { it.first == Who.TRACE }.takeLast(3)
        if (recent.isNotEmpty()) {
            section("Jejak agen")
            for (entry in recent) content.add(traceLine(entry.second), top = 6)
        }
    }

    private fun capacityCard() {
        val o = overview
        val card = card(Palette.INK)
        val line = row()
        val capacity = o?.capacityMinutes ?: 0
        val load = o?.loadMinutes ?: 0
        val color = when (o?.ring) { "red" -> Palette.BAD; "yellow" -> Palette.STABILO; else -> Palette.GOOD }
        val fraction = if (capacity > 0) load.toFloat() / capacity else 0f
        val center = when { o == null -> "…"; capacity == 0 -> if (o.holiday) "Libur" else "Selesai"; else -> "${(fraction * 100).toInt().coerceAtMost(999)}%" }
        line.addView(CapacityRing(this, fraction, color, center))
        val words = column().apply { setPadding(dp(18), 0, 0, 0) }
        words.add(text(when { o == null -> "Menghitung waktumu"; capacity == 0 -> if (o.holiday) "Hari libur" else "Jam aktif sudah lewat"; o.ring == "red" -> "Sudah penuh"; o.ring == "yellow" -> "Mulai padat"; else -> "Masih longgar" }, 19f, Weight.EXTRABOLD, Palette.SURFACE))
        if (o != null && capacity > 0) words.add(text("${minutes(load)} terisi dari ${minutes(capacity)} waktu yang tersisa", 13f, color = Palette.SURFACE), top = 4)
        line.add(words, width = 0, weight = 1f)
        card.add(line)
        content.add(card, top = 16)
    }

    private fun inbox() {
        val s = session
        if (s == null) {
            section("Email")
            content.add(button("Periksa email baru") {
                bg({ api().scanMail() }) { (read, proposed) ->
                    note(Who.TRACE, "Gmail diperiksa: $read dibaca, $proposed usulan")
                    toast("$read email dibaca, $proposed usulan.")
                    refresh()
                }
            }, top = 10)
            return
        }
        section("Pesan masuk (contoh)")
        val canReply = AgentSettings(store).replyDraftingEnabled
        for (m in s.messages) {
            content.add(card(Palette.SURFACE, Palette.LINE).apply {
                add(text(m.senderName, 13f, Weight.SEMIBOLD, Palette.MUTED))
                add(text(m.snippet, 15f), top = 4)
                val buttons = mutableListOf(button("Catat janji") { capture(m.maskedText, m.id) })
                if (m.channel == "gmail" && canReply) buttons += button("Balas", Kind.SECONDARY) { reply(m.id) }
                add(actions(*buttons.toTypedArray()), top = 12)
            }, top = 10)
        }
    }

    private fun due(iso: String): String = try {
        Instant.parse(iso).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("EEE d MMM, HH.mm", LOCALE))
    } catch (e: Exception) {
        iso
    }

    private fun promiseCard(c: Commitment): LinearLayout {
        val proposed = c.status == "PROPOSED"
        val card = card(if (proposed) Palette.STABILO_SOFT else Palette.SURFACE, if (proposed) Palette.STABILO else Palette.LINE)
        card.add(text(if (c.direction == "saya") "Janjiku" else "Dijanjikan kepadaku", 12f, Weight.SEMIBOLD, if (c.direction == "saya") Palette.PEN else Palette.MUTED))
        card.add(text(c.title, 16f, Weight.SEMIBOLD, Palette.INK), top = 2)
        val details = listOfNotNull(c.counterpart, c.dueAt?.let { "Tenggat ${due(it)}" })
        if (details.isNotEmpty()) card.add(text(details.joinToString(", "), 13f, color = Palette.MUTED), top = 4)
        if (proposed) card.add(actions(button("Setujui") { decide(c.id, true) }, button("Tolak", Kind.SECONDARY) { decide(c.id, false) }), top = 12)
        return card
    }

    private fun promises() {
        header("Buku janji", "Dua arah: yang kamu janjikan dan yang dijanjikan kepadamu")
        fun switch(label: String, theirs: Boolean) = button(label, if (showTheirs == theirs) Kind.PRIMARY else Kind.SECONDARY) { showTheirs = theirs; render() }
        content.add(actions(switch("Janjiku", false), switch("Kepadaku", true)), top = 16)
        val direction = if (showTheirs) "mereka" else "saya"
        val rows = commitments.filter { it.direction == direction && it.status != "REJECTED" }
        if (rows.isEmpty()) empty(if (showTheirs) "Belum ada yang menjanjikan sesuatu kepadamu." else "Belum ada janji. Catat dari pesan masuk di Beranda.")
        for (c in rows) content.add(promiseCard(c), top = 10)
    }

    private fun traceLine(line: String) = text(line, 12f, color = Palette.MUTED).apply {
        background = shape(Palette.PAPER, 10, Palette.LINE)
        setPadding(dp(12), dp(8), dp(12), dp(8))
    }

    private fun chat() {
        header("Tanya Noters", "Tulis seperti biasa; aksi selalu minta izin dulu")
        if (log.isEmpty()) {
            empty("Coba salah satu contoh di bawah, atau tulis sendiri.")
            for (example in listOf("Jadwalku besok apa saja?", "Jadwalkan rapat evaluasi besok jam 10 selama satu jam", "Ringkas emailku hari ini")) {
                content.add(button(example, Kind.SECONDARY) { send(example) }, top = 8)
            }
        }
        for ((who, line) in log) {
            if (who == Who.TRACE) {
                content.add(traceLine(line), top = 8)
                continue
            }
            val mine = who == Who.USER
            val bubble = text(line, 15f, color = if (mine) Palette.SURFACE else Palette.TEXT).apply {
                background = if (mine) shape(Palette.PEN, 18) else shape(Palette.SURFACE, 18, Palette.LINE)
                setPadding(dp(14), dp(10), dp(14), dp(10))
                maxWidth = (resources.displayMetrics.widthPixels * 0.8).toInt()
            }
            val holder = FrameLayout(this)
            holder.addView(bubble, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, if (mine) Gravity.END else Gravity.START))
            content.add(holder, top = 10)
        }
    }

    private fun buildComposer() {
        val input = field("Tulis perintah…")
        input.imeOptions = EditorInfo.IME_ACTION_SEND
        fun submit() {
            val command = input.text.toString().trim()
            if (command.isEmpty()) return
            input.setText("")
            send(command)
        }
        input.setOnEditorActionListener { _, id, _ -> if (id == EditorInfo.IME_ACTION_SEND) { submit(); true } else false }
        composer.add(input, width = 0, weight = 1f)
        composer.addView(button("Kirim") { submit() }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginStart = dp(8) })
    }

    private fun settings() {
        header("Atur", if (isGoogle()) "Akun Google tersambung" else "Memakai data contoh")
        content.add(card(Palette.SURFACE, Palette.LINE).apply {
            add(text(if (isGoogle()) store.getString("email", "Akun Google") else session?.label ?: "", 16f, Weight.SEMIBOLD, Palette.INK))
            add(text(if (isGoogle()) "Gmail dan Calendar dibaca oleh server Noters." else session?.banner ?: "", 13f, color = Palette.MUTED), top = 4)
        }, top = 16)
        content.add(button("Suara, balasan, dan aplikasi yang dibaca", Kind.SECONDARY) {
            startActivity(Intent(this, OnboardingActivity::class.java).putExtra(OnboardingActivity.EXTRA_SETTINGS_MODE, true))
        }, top = 10)
        content.add(text("Alamat server (biarkan bawaan kecuali memakai server sendiri)", 13f, color = Palette.MUTED), top = 16)
        val url = field("https://", serverUrl())
        content.add(url, top = 6)
        content.add(button("Simpan alamat", Kind.SECONDARY) { store.putString("server_url", url.text.toString().trim()); toast("Alamat disimpan.") }, top = 8)
        content.add(button("Alat uji perangkat", Kind.SECONDARY) { startActivity(Intent(this, MainActivity::class.java)) }, top = 10)
        if (isGoogle()) {
            content.add(button("Putuskan Google dan keluar", Kind.DANGER) { bg({ api().disconnectGoogle() }) { signOut(); toast("Akun Google diputus.") } }, top = 24)
        } else {
            content.add(button("Keluar dari data contoh", Kind.DANGER) { signOut() }, top = 24)
        }
    }

    private companion object {
        const val REQUEST_GOOGLE = 41
        val LOCALE = Locale("id", "ID")
        val PROFILES = listOf(
            Triple("mahasiswa", "Mahasiswa", "Tugas kuliah dan organisasi dari dosen dan teman."),
            Triple("karyawan", "Karyawan", "Pekerjaan utama ditambah usaha sampingan."),
            Triple("founder", "Founder startup", "Janji ke investor, tim, dan pelanggan."),
            Triple("freelancer", "Freelancer", "Banyak klien, revisi, dan tenggat bertabrakan."),
        )
    }
}
