package dev.kurotech.voiceagent.net

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Menguji klien HTTP terhadap server JVM sungguhan (bukan tiruan di dalam proses): jalur, header, isi, dan galat. */
class ApiClientTest {
    private lateinit var server: HttpServer
    private val seen = mutableListOf<Triple<String, String, String>>() // metode, jalur, isi
    private var lastUser: String? = null
    private var reply: Pair<Int, String> = 200 to "{}"

    @Before fun start() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { ex ->
            val body = ex.requestBody.readBytes().toString(Charsets.UTF_8)
            seen += Triple(ex.requestMethod, ex.requestURI.toString(), body)
            lastUser = ex.requestHeaders.getFirst("x-user-id")
            val bytes = reply.second.toByteArray(Charsets.UTF_8)
            ex.responseHeaders.add("content-type", "application/json")
            ex.sendResponseHeaders(reply.first, bytes.size.toLong())
            ex.responseBody.use { it.write(bytes) }
        }
        server.start()
    }
    @After fun stop() = server.stop(0)

    private fun client(user: String? = "u1") = ApiClient("http://127.0.0.1:${server.address.port}/", user, 3000)

    @Test fun demoSessionParsesMessagesWithMaskedText() {
        reply = 200 to """{"userId":"demo-mahasiswa-1","profile":"mahasiswa","label":"Mahasiswa","banner":"DEMO: data sintetis","messages":[{"id":"m1","channel":"gmail","senderName":"Bu Rina (fiktif)","snippet":"Laporan","maskedText":"Bu Rina: Laporan [EMAIL_1]"}],"events":[]}"""
        val s = client(null).createDemoSession("mahasiswa")
        assertEquals("demo-mahasiswa-1", s.userId)
        assertEquals("Bu Rina: Laporan [EMAIL_1]", s.messages[0].maskedText)
        assertEquals("POST", seen[0].first); assertEquals("/demo/session", seen[0].second)
        assertTrue(seen[0].third.contains("\"profile\":\"mahasiswa\""))
        assertNull(lastUser)
    }

    @Test fun captureSendsUserHeaderAndParsesCommitments() {
        reply = 200 to """{"created":[{"id":"c1","userId":"u1","sourceId":"s1","direction":"saya","title":"Kumpulkan laporan","status":"PROPOSED","confidence":0.9,"counterpartAlias":"Bu Rina","dueAt":"2026-12-21T09:59:00.000Z"}],"duplicates":0,"modelId":"demo-fallback","escalated":false}"""
        val r = client().capture("pesan", "ref-1")
        assertEquals("u1", lastUser)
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

    @Test fun unreachableServerThrows() {
        val c = client() // ambil alamat sebelum server dimatikan
        server.stop(0)
        try { c.commitments(); throw AssertionError("seharusnya gagal") } catch (e: java.io.IOException) { /* diharapkan */ }
    }
}
