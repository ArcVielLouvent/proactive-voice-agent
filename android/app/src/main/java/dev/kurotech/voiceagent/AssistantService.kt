package dev.kurotech.voiceagent

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.util.Log

/**
 * Spike B: aplikasi sebagai asisten default (FR-VOICE-09). Kerangka minimal agar dapat dipilih
 * di Pengaturan, lalu gestur sistem memanggil sesi. Belum diverifikasi di perangkat.
 */
class AgentInteractionService : VoiceInteractionService()

class AgentSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = AgentSession(this)
}

class AgentSession(context: Context) : VoiceInteractionSession(context) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        Log.i("SPIKE", "B sesi asisten dipanggil dari gestur sistem")
    }
}

class AgentRecognitionService : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent?, listener: Callback?) {}
    override fun onCancel(listener: Callback?) {}
    override fun onStopListening(listener: Callback?) {}
}
