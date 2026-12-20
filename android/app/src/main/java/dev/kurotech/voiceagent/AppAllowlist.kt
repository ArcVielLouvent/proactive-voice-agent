package dev.kurotech.voiceagent

/**
 * Daftar aplikasi yang diizinkan pengguna untuk dibaca pembaca notifikasi (FR-CAP-09).
 * Bawaan KOSONG: sebelum pengguna memilih, tidak ada notifikasi yang dibaca.
 */
class AppAllowlist private constructor(private val allowed: Set<String>) {
    fun isAllowed(packageName: String): Boolean = packageName in allowed
    fun with(packageName: String) = AppAllowlist(allowed + packageName)
    fun without(packageName: String) = AppAllowlist(allowed - packageName)
    fun size(): Int = allowed.size
    fun serialize(): String = allowed.sorted().joinToString("\n")

    companion object {
        fun empty() = AppAllowlist(emptySet())
        fun parse(raw: String?): AppAllowlist =
            AppAllowlist(raw.orEmpty().lines().map { it.trim() }.filter { it.isNotEmpty() }.toSet())
    }
}
