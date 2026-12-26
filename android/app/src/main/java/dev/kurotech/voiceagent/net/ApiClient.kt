package dev.kurotech.voiceagent.net

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import org.json.JSONArray
import org.json.JSONObject

/**
 * Klien HTTP ke server (tanpa pustaka tambahan). Identitas lewat token berumur pendek
 * (`Authorization: Bearer`). Dipanggil dari thread latar belakang, bukan thread UI.
 */
class ApiClient(baseUrl: String, private val token: String? = null, private val timeoutMs: Int = 15_000) {
    private val base = baseUrl.trimEnd('/')

    internal fun request(method: String, path: String, json: JSONObject? = null): String {
        val conn = URL(base + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.setRequestProperty("accept", "application/json")
            if (!token.isNullOrEmpty()) conn.setRequestProperty("authorization", "Bearer $token")
            if (json != null) {
                conn.doOutput = true
                conn.setRequestProperty("content-type", "application/json")
                conn.outputStream.use { it.write(json.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                val msg = try { JSONObject(body).optString("error", "HTTP $code") } catch (e: Exception) { "HTTP $code" }
                throw ApiException(code, msg)
            }
            return body
        } finally {
            conn.disconnect()
        }
    }

    fun createDemoSession(profile: String): DemoSession =
        parseDemoSession(JSONObject(request("POST", "/demo/session", JSONObject().put("profile", profile))))

    /** null bila server belum diberi kredensial Google. */
    fun googleClientId(): String? {
        val o = JSONObject(request("GET", "/auth/config"))
        return if (o.isNull("googleClientId")) null else o.getString("googleClientId")
    }

    fun signInGoogle(serverAuthCode: String): GoogleSession =
        parseGoogleSession(JSONObject(request("POST", "/auth/google", JSONObject().put("serverAuthCode", serverAuthCode))))

    /** Mencabut izin Google dan menghapus token di server. */
    fun disconnectGoogle() {
        request("DELETE", "/auth/google")
    }

    /** Periksa email baru sekarang; mengembalikan jumlah usulan komitmen. */
    fun scanMail(): Pair<Int, Int> {
        val o = JSONObject(request("POST", "/mail/scan"))
        return o.getInt("read") to o.getInt("proposed")
    }

    fun capture(maskedText: String, externalRef: String? = null): List<Commitment> {
        val body = JSONObject().put("maskedText", maskedText).put("kind", "notification")
        if (externalRef != null) body.put("externalRef", externalRef)
        return parseCommitments(JSONObject(request("POST", "/capture", body)).getJSONArray("created"))
    }

    /** Saklar di HP harus juga berlaku di server (FR-VOICE-12, FR-REPLY-01). */
    fun updateSettings(voiceEnabled: Boolean, replyDraftingEnabled: Boolean) {
        request("PUT", "/settings", JSONObject().put("voiceEnabled", voiceEnabled).put("replyDraftingEnabled", replyDraftingEnabled))
    }

    /** Perintah bebas (teks hasil suara atau ketikan). Kalimat dan permintaan persetujuan dikembalikan berurutan. */
    fun command(text: String): List<ServerMsg> = parseMessages(JSONObject(request("POST", "/command", JSONObject().put("text", text))))

    /** Kalimat Daily Briefing yang siap dibacakan. */
    fun briefing(): String = JSONObject(request("GET", "/briefing")).getString("spoken")

    fun overview(): Overview = parseOverview(JSONObject(request("GET", "/briefing")))

    fun commitments(direction: String? = null, status: String? = null): List<Commitment> {
        val q = listOfNotNull(direction?.let { "direction=" + URLEncoder.encode(it, "UTF-8") }, status?.let { "status=" + URLEncoder.encode(it, "UTF-8") })
            .joinToString("&").let { if (it.isEmpty()) "" else "?$it" }
        return parseCommitments(JSONObject(request("GET", "/commitments$q")).getJSONArray("commitments"))
    }

    fun decideCommitment(id: String, approve: Boolean) {
        request("POST", "/commitments/${URLEncoder.encode(id, "UTF-8")}/decision", JSONObject().put("decision", if (approve) "approve" else "reject"))
    }

    fun proposeReply(sourceMessageId: String, body: String): ServerMsg =
        parseServerMsg(JSONObject(request("POST", "/replies/propose", JSONObject().put("sourceMessageId", sourceMessageId).put("body", body))))

    /** channel: "popup" untuk ketukan di layar, "voice" untuk ucapan. Tahap akhir R3 hanya menerima ketukan. */
    fun decideAction(actionId: String, channel: String, decision: String): List<ServerMsg> {
        return parseMessages(JSONObject(
            request("POST", "/actions/${URLEncoder.encode(actionId, "UTF-8")}/decision", JSONObject().put("channel", channel).put("decision", decision)),
        ))
    }

    private fun parseMessages(o: JSONObject): List<ServerMsg> {
        val arr: JSONArray = o.getJSONArray("messages")
        return (0 until arr.length()).map { parseServerMsg(arr.getJSONObject(it)) }
    }
}
