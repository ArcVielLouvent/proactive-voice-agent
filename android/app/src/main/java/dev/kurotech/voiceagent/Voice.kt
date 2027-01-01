package dev.kurotech.voiceagent

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

enum class VoiceState(val label: String) {
    IDLE("Ketuk untuk bicara"), LISTENING("Mendengarkan…"), THINKING("Memproses…"), SPEAKING("Berbicara, ketuk untuk menyela")
}

/** Sesi suara dua arah: dengar, kirim, bacakan, dengar lagi sampai frasa penutup. */
class Voice(private val context: Context, private val onState: (VoiceState, String) -> Unit, private val onHeard: (String) -> Unit) {
    var state = VoiceState.IDLE
        private set
    var active = false
        private set
    private var recognizer: SpeechRecognizer? = null
    private var ready = false
    private val main = Handler(Looper.getMainLooper())
    private val tts = TextToSpeech(context) { ready = it == TextToSpeech.SUCCESS }

    init {
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) { main.post { if (active && state == VoiceState.SPEAKING) listen() } }
            @Deprecated("Deprecated in Java")
            override fun onError(id: String?) { onDone(id) }
        })
    }

    private fun move(s: VoiceState, partial: String = "") { state = s; onState(s, partial) }

    /** Ketuk mikrofon: mulai, sela, atau akhiri. */
    fun toggle() {
        if (state == VoiceState.LISTENING) return stop()
        tts.stop()
        active = true
        listen()
    }

    fun listen() {
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            stop()
            onState(VoiceState.IDLE, "Pengenal suara tidak tersedia di HP ini")
            return
        }
        recognizer?.destroy()
        recognizer = SpeechRecognizer.createSpeechRecognizer(context).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onResults(results: Bundle) {
                    val heard = first(results)
                    if (heard.isBlank()) return stop()
                    if (STOP.matches(heard.lowercase().trim())) { active = false; speak("Baik, sampai nanti."); return }
                    move(VoiceState.THINKING, heard)
                    onHeard(heard)
                }
                override fun onPartialResults(results: Bundle) { move(VoiceState.LISTENING, first(results)) }
                override fun onError(error: Int) { stop() }
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "id-ID")
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true))
        }
        move(VoiceState.LISTENING)
    }

    fun speak(text: String) {
        recognizer?.cancel()
        if (!ready) return move(VoiceState.IDLE)
        tts.language = Locale("id", "ID")
        move(VoiceState.SPEAKING)
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "noters")
    }

    fun stop() {
        active = false
        recognizer?.cancel()
        tts.stop()
        move(VoiceState.IDLE)
    }

    fun release() { stop(); recognizer?.destroy(); tts.shutdown() }

    private fun first(b: Bundle) = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()

    private companion object {
        val STOP = Regex("(oke |ok )?(selesai|sudah cukup|cukup|stop|berhenti|sampai nanti)( noters| terima kasih)?")
    }
}
