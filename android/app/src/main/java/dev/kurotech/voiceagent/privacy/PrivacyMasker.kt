package dev.kurotech.voiceagent.privacy

/**
 * Penyamaran data pribadi di HP sebelum teks keluar ke jaringan (FR-PRIV-01, UC-35).
 * Port dari server/src/core/privacy.ts; pola dan uji dijaga sama.
 * Batasan jujur: nama orang di luar kontak, alamat, dan konteks sensitif lain dapat lolos.
 */
object PrivacyMasker {
    data class Result(val masked: String, val map: Map<String, String>)

    private val EMAIL = Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}")
    private val LONG_DIGITS = Regex("(?<!\\d)(?:\\d[ -]?){12,19}(?!\\d)")
    private val PHONE = Regex("(?<!\\d)(?:\\+62|62|0)[ -]?8[1-9](?:[ -]?\\d){7,11}(?!\\d)")
    private val ACCOUNT = Regex("(?<!\\d)\\d{10,15}(?!\\d)")
    private val TOKEN = Regex("\\[[A-Z]+_\\d+\\]")

    private fun luhn(digits: String): Boolean {
        var sum = 0
        var alt = false
        for (i in digits.length - 1 downTo 0) {
            var n = digits[i] - '0'
            if (alt) { n *= 2; if (n > 9) n -= 9 }
            sum += n
            alt = !alt
        }
        return sum % 10 == 0
    }

    fun mask(text: String): Result {
        val map = linkedMapOf<String, String>()
        val counters = hashMapOf<String, Int>()
        fun token(kind: String, original: String): String {
            val c = (counters[kind] ?: 0) + 1
            counters[kind] = c
            val t = "[${kind}_$c]"
            map[t] = original
            return t
        }
        var out = EMAIL.replace(text) { token("EMAIL", it.value) }
        out = LONG_DIGITS.replace(out) {
            val d = it.value.replace(" ", "").replace("-", "")
            when {
                d.length == 16 -> if (luhn(d)) token("KARTU", it.value) else token("NIK", it.value)
                d.length in 13..19 && luhn(d) -> token("KARTU", it.value)
                else -> it.value
            }
        }
        out = PHONE.replace(out) { token("TELEPON", it.value) }
        out = ACCOUNT.replace(out) { token("REKENING", it.value) }
        return Result(out, map)
    }

    fun unmask(text: String, map: Map<String, String>): String =
        TOKEN.replace(text) { map[it.value] ?: it.value }
}
