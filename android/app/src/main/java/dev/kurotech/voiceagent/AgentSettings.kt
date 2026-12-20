package dev.kurotech.voiceagent

import android.content.Context

/** Penyimpanan kunci-nilai yang dapat diganti agar logika pengaturan dapat diuji tanpa Android. */
interface KeyValueStore {
    fun getBoolean(key: String, default: Boolean): Boolean
    fun putBoolean(key: String, value: Boolean)
    fun getString(key: String, default: String): String
    fun putString(key: String, value: String)
}

class SharedPrefsStore(context: Context) : KeyValueStore {
    private val prefs = context.getSharedPreferences("agent", Context.MODE_PRIVATE)
    override fun getBoolean(key: String, default: Boolean) = prefs.getBoolean(key, default)
    override fun putBoolean(key: String, value: Boolean) = prefs.edit().putBoolean(key, value).apply()
    override fun getString(key: String, default: String) = prefs.getString(key, default) ?: default
    override fun putString(key: String, value: String) = prefs.edit().putString(key, value).apply()
}

/**
 * Pengaturan pengguna (FR-VOICE-12, FR-REPLY-01/02, FR-CAP-09, FR-ONB-01..03).
 * Bawaan: suara menyala, draf balasan menyala, belajar gaya mati, daftar aplikasi kosong.
 */
class AgentSettings(private val store: KeyValueStore) {
    var voiceEnabled: Boolean
        get() = store.getBoolean(VOICE, true)
        set(v) = store.putBoolean(VOICE, v)
    var replyDraftingEnabled: Boolean
        get() = store.getBoolean(REPLY, true)
        set(v) = store.putBoolean(REPLY, v)
    var styleLearningEnabled: Boolean
        get() = store.getBoolean(STYLE, false)
        set(v) = store.putBoolean(STYLE, v)
    var onboardingDone: Boolean
        get() = store.getBoolean(ONBOARDED, false)
        set(v) = store.putBoolean(ONBOARDED, v)
    var allowlist: AppAllowlist
        get() = AppAllowlist.parse(store.getString(ALLOWLIST, ""))
        set(v) = store.putString(ALLOWLIST, v.serialize())

    /** Izin mikrofon hanya diminta bila suara menyala (FR-ONB-02). */
    fun needsMicrophonePermission(): Boolean = voiceEnabled

    companion object {
        const val VOICE = "voice_enabled"
        const val REPLY = "reply_drafting_enabled"
        const val STYLE = "style_learning_enabled"
        const val ONBOARDED = "onboarding_done"
        const val ALLOWLIST = "allowlist"
    }
}
