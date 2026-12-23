package dev.kurotech.voiceagent

import dev.kurotech.voiceagent.privacy.PrivacyMasker
import java.security.MessageDigest

/** Menyiapkan tangkapan dari notifikasi (FR-CAP-06): disamarkan di HP dan diberi id stabil per hari. */
object NotificationCapture {
    data class Item(val maskedText: String, val externalRef: String)

    fun prepare(packageName: String, title: String, text: String, postedAtMs: Long): Item? {
        val body = text.trim()
        if (body.isEmpty()) return null
        val joined = if (title.isBlank()) body else "${title.trim()}: $body"
        val masked = PrivacyMasker.mask(joined.take(4000)).masked
        val day = postedAtMs / 86_400_000L
        val digest = MessageDigest.getInstance("SHA-256").digest("$packageName|$day|$masked".toByteArray(Charsets.UTF_8))
        return Item(masked, digest.joinToString("") { "%02x".format(it) }.take(32))
    }
}

/** Ingatan kecil agar notifikasi yang diperbarui berkali-kali tidak memanggil model berulang. */
class RecentRefs(private val capacity: Int = 200) {
    private val seen = LinkedHashSet<String>()

    @Synchronized
    fun firstTime(ref: String): Boolean {
        if (!seen.add(ref)) return false
        if (seen.size > capacity) seen.remove(seen.first())
        return true
    }

    @Synchronized
    fun forget(ref: String) {
        seen.remove(ref)
    }
}
