package dev.kurotech.voiceagent.net

import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Server HTTP/1.1 mini di soket sungguhan (tanpa pustaka): cukup untuk menguji klien dengan lalu lintas jaringan nyata. */
private class MiniServer(private val respond: (method: String, path: String, headers: Map<String, String>, body: String) -> Pair<Int, String>) {
    private val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val port: Int get() = socket.localPort

    init {
        Thread {
            while (!socket.isClosed) {
                try { handle(socket.accept()) } catch (e: Exception) { if (socket.isClosed) break }
            }
        }.apply { isDaemon = true; start() }
    }

    private fun readLine(ins: InputStream): String {
        val sb = StringBuilder()
        while (true) {
            val b = ins.read()
            if (b < 0 || b == '\n'.code) break
            if (b != '\r'.code) sb.append(b.toChar())
        }
        return sb.toString()
    }

    private fun handle(c: Socket) = c.use {
        val ins = it.getInputStream().buffered()
        val (method, path) = readLine(ins).split(" ").let { p -> p[0] to p[1] }
        val headers = HashMap<String, String>()
        while (true) {
            val l = readLine(ins)
            if (l.isEmpty()) break
            val i = l.indexOf(':')
            headers[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim()
        }
        val len = headers["content-length"]?.toInt() ?: 0
        val body = if (len > 0) String(ByteArray(len).also { buf -> var n = 0; while (n < len) { val r = ins.read(buf, n, len - n); if (r < 0) break; n += r } }, Charsets.UTF_8) else ""
        val (code, json) = respond(method, path, headers, body)
        val bytes = json.toByteArray(Charsets.UTF_8)
        val out = it.getOutputStream()
        out.write("HTTP/1.1 $code OK\r\ncontent-type: application/json\r\ncontent-length: ${bytes.size}\r\nconnection: close\r\n\r\n".toByteArray(Charsets.UTF_8))
        out.write(bytes)
        out.flush()
    }

    fun stop() = socket.close()
}

/** Menguji klien HTTP terhadap server sungguhan di soket lokal: jalur, header, isi, dan galat. */
class ApiClientTest {
    private lateinit var server: MiniServer
    private val seen = mutableListOf<Triple<String, String, String>>() // metode, jalur, isi
    private var lastAuth: String? = null
    private var reply: Pair<Int, String> = 200 to "{}"

    @Before fun start() {
        server = MiniServer { method, path, headers, body ->
            seen += Triple(method, path, body)
            lastAuth = headers["authorization"]
            reply
        }
    }
    @After fun stop() = server.stop()

    private fun client(token: String? = "tok-1") = ApiClient("http://127.0.0.1:${server.port}/", token, 3000)

    @Test fun demoSessionParsesMessagesWithMaskedText() {
        reply = 200 to """{"userId":"demo-mahasiswa-1","token":"tok-demo","profile":"mahasiswa","label":"Mahasiswa","banner":"DEMO: data sintetis","messages":[{"id":"m1","channel":"gmail","senderName":"Bu Rina (fiktif)","snippet":"Laporan","maskedText":"Bu Rina: Laporan [EMAIL_1]"}],"events":[]}"""
        val s = client(null).createDemoSession("mahasiswa")
        assertEquals("demo-mahasiswa-1", s.userId)
        assertEquals("tok-demo", s.token)
        assertEquals("Bu Rina: Laporan [EMAIL_1]", s.messages[0].maskedText)
        assertEquals("POST", seen[0].first); assertEquals("/demo/session", seen[0].second)
        assertTrue(seen[0].third.contains("\"profile\":\"mahasiswa\""))
        assertNull(lastAuth)
    }

    @Test fun captureSendsBearerTokenAndParsesCommitments() {
        reply = 200 to """{"created":[{"id":"c1","userId":"u1","sourceId":"s1","direction":"saya","title":"Kumpulkan laporan","status":"PROPOSED","confidence":0.9,"counterpartAlias":"Bu Rina","dueAt":"2026-12-21T09:59:00.000Z"}],"duplicates":0,"modelId":"demo-fallback","escalated":false}"""
        val r = client().capture("pesan", "ref-1")
        assertEquals("Bearer tok-1", lastAuth)
        assertEquals(1, r.size)
        assertEquals("Bu Rina", r[0].counterpart)
        assertEquals("PROPOSED", r[0].status)
        assertTrue(seen[0].third.contains("\"externalRef\":\"ref-1\""))
    }

    @Test fun commitmentsBuildsQueryString() {
        reply = 200 to """{"commitments":[]}"""
        client().commitments(direction = "mereka", status = "PROPOSED")
        assertEquals("/commitments?direction=mereka&status=PROPOSED", seen[0].second)
        assertEquals("GET", seen[0].first)
    }

    @Test fun approvalFlowMessagesAreParsed() {
        reply = 200 to """{"type":"approval.request","actionId":"act-1","readback":"Balasan ini akan dikirim ke Bu Rina","tier":"R3","expiresAt":1000}"""
        val p = client().proposeReply("m1", "Baik Bu") as ServerMsg.ApprovalRequest
        assertEquals("act-1", p.actionId); assertEquals("R3", p.tier)
        reply = 200 to """{"messages":[{"type":"action.result","actionId":"act-1","status":"EXECUTED"},{"type":"error","code":"X","message":"m"},{"type":"mystery"}]}"""
        val out = client().decideAction("act-1", "popup", "approve")
        assertEquals(ServerMsg.ActionResult("act-1", "EXECUTED"), out[0])
        assertTrue(out[1] is ServerMsg.Error)
        assertTrue(out[2] is ServerMsg.Unknown)
        assertEquals("/actions/act-1/decision", seen.last().second)
        assertTrue(seen.last().third.contains("\"channel\":\"popup\""))
    }

    @Test fun serverErrorsBecomeApiExceptionWithServerMessage() {
        reply = 403 to """{"error":"draf dan kirim balasan dimatikan pengguna"}"""
        try {
            client().proposeReply("m1", "x")
            throw AssertionError("seharusnya gagal")
        } catch (e: ApiException) {
            assertEquals(403, e.code)
            assertEquals("draf dan kirim balasan dimatikan pengguna", e.message)
        }
    }

    @Test fun settingsAndCommandUseTheRightRoutes() {
        reply = 200 to "{}"
        client().updateSettings(false, true)
        assertEquals("PUT", seen.last().first); assertEquals("/settings", seen.last().second)
        assertTrue(seen.last().third.contains("\"voiceEnabled\":false"))
        reply = 200 to """{"messages":[{"type":"assistant.sentence","text":"Ada lagi?"}]}"""
        assertEquals(ServerMsg.Sentence("Ada lagi?"), client().command("jadwal hari ini")[0])
        assertEquals("/command", seen.last().second)
    }

    @Test fun googleRoutes() {
        reply = 200 to """{"googleClientId":null}"""
        assertNull(client().googleClientId())
        reply = 200 to """{"token":"t2","linked":true,"email":"uji@contoh.example","missing":[]}"""
        val s = client(null).signInGoogle("kode")
        assertEquals("t2", s.token); assertTrue(s.linked); assertEquals("/auth/google", seen.last().second)
        reply = 200 to "{}"
        client().disconnectGoogle()
        assertEquals("DELETE", seen.last().first)
    }

    @Test fun overviewParsesCapacityAndAgenda() {
        reply = 200 to """{"spoken":"Halo","events":[{"title":"Rapat","time":"09.00","isHost":true}],"conflicts":[],"capacity":{"capacity":500,"load":120,"ring":"green"}}"""
        val o = client().overview()
        assertEquals(500, o.capacityMinutes); assertEquals(120, o.loadMinutes); assertEquals("Rapat", o.events[0].title); assertEquals(false, o.holiday)
    }

    @Test fun unreachableServerThrows() {
        // port 1 tidak pernah didengarkan; menutup server uji lalu memakai portnya bisa berlomba
        val c = ApiClient("http://127.0.0.1:1/", "tok-1", 3000)
        try { c.commitments(); throw AssertionError("seharusnya gagal") } catch (e: java.io.IOException) { /* diharapkan */ }
    }
}
