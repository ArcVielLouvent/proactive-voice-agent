package dev.kurotech.voiceagent.net

import org.json.JSONArray
import org.json.JSONObject

data class Commitment(
    val id: String, val title: String, val direction: String, val status: String,
    val counterpart: String?, val dueAt: String?, val confidence: Double,
)
data class DemoMessage(val id: String, val channel: String, val senderName: String, val snippet: String, val maskedText: String)
data class DemoSession(val userId: String, val token: String, val label: String, val banner: String, val messages: List<DemoMessage>)

/** Pesan dari server (setara ServerMessage di server/src/api/messages.ts). */
sealed class ServerMsg {
    data class ApprovalRequest(val actionId: String, val readback: String, val tier: String, val expiresAt: Long) : ServerMsg()
    data class ActionResult(val actionId: String, val status: String) : ServerMsg()
    data class Sentence(val text: String) : ServerMsg()
    data class Trace(val text: String) : ServerMsg()
    data class Error(val code: String, val message: String) : ServerMsg()
    data class Unknown(val type: String) : ServerMsg()
}

class ApiException(val code: Int, message: String) : Exception(message)

internal fun JSONObject.str(k: String): String? = if (has(k) && !isNull(k)) getString(k) else null

internal fun parseCommitment(o: JSONObject) = Commitment(
    id = o.getString("id"), title = o.getString("title"), direction = o.getString("direction"), status = o.getString("status"),
    counterpart = o.str("counterpartAlias"), dueAt = o.str("dueAt"), confidence = o.optDouble("confidence", 0.0),
)

internal fun parseCommitments(a: JSONArray): List<Commitment> = (0 until a.length()).map { parseCommitment(a.getJSONObject(it)) }

internal fun parseDemoSession(o: JSONObject): DemoSession {
    val arr = o.getJSONArray("messages")
    return DemoSession(
        userId = o.getString("userId"), token = o.getString("token"), label = o.getString("label"), banner = o.getString("banner"),
        messages = (0 until arr.length()).map {
            val m = arr.getJSONObject(it)
            DemoMessage(m.getString("id"), m.getString("channel"), m.getString("senderName"), m.getString("snippet"), m.optString("maskedText", m.getString("snippet")))
        },
    )
}

internal fun parseServerMsg(o: JSONObject): ServerMsg = when (val t = o.getString("type")) {
    "approval.request" -> ServerMsg.ApprovalRequest(o.getString("actionId"), o.getString("readback"), o.getString("tier"), o.optLong("expiresAt"))
    "action.result" -> ServerMsg.ActionResult(o.getString("actionId"), o.getString("status"))
    "assistant.sentence" -> ServerMsg.Sentence(o.getString("text"))
    "agent.trace" -> ServerMsg.Trace(o.getString("text"))
    "error" -> ServerMsg.Error(o.getString("code"), o.getString("message"))
    else -> ServerMsg.Unknown(t)
}

data class GoogleSession(val token: String, val linked: Boolean, val email: String, val missing: List<String>)

fun parseGoogleSession(o: JSONObject): GoogleSession {
    val missing = o.optJSONArray("missing")
    return GoogleSession(
        token = o.getString("token"),
        linked = o.optBoolean("linked", false),
        email = o.optString("email", ""),
        missing = (0 until (missing?.length() ?: 0)).map { missing!!.getString(it) },
    )
}

data class AgendaItem(val title: String, val time: String, val isHost: Boolean)

/** Ringkasan hari ini untuk Beranda (dari GET /briefing). */
data class Overview(
    val spoken: String,
    val events: List<AgendaItem>,
    val conflicts: List<String>,
    val capacityMinutes: Int,
    val loadMinutes: Int,
    val ring: String,
    val holiday: Boolean,
)

fun parseOverview(o: JSONObject): Overview {
    val events = o.optJSONArray("events")
    val conflicts = o.optJSONArray("conflicts")
    val cap = o.optJSONObject("capacity")
    return Overview(
        spoken = o.getString("spoken"),
        events = (0 until (events?.length() ?: 0)).map {
            val e = events!!.getJSONObject(it)
            AgendaItem(e.getString("title"), e.getString("time"), e.optBoolean("isHost"))
        },
        conflicts = (0 until (conflicts?.length() ?: 0)).map { conflicts!!.getString(it) },
        capacityMinutes = cap?.optInt("capacity") ?: 0,
        loadMinutes = cap?.optInt("load") ?: 0,
        ring = cap?.optString("ring") ?: "green",
        holiday = (cap?.optJSONArray("holidays")?.length() ?: 0) > 0,
    )
}
