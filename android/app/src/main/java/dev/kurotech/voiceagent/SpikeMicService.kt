package dev.kurotech.voiceagent

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.util.Log
import kotlin.concurrent.thread

/**
 * Spike A1: apakah layanan latar depan bertipe mikrofon dapat berjalan dan merekam di HP target?
 * Hasil dicatat di logcat dengan tag SPIKE. Tidak ada audio yang dikirim atau disimpan.
 */
class SpikeMicService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("spike", "Spike", NotificationManager.IMPORTANCE_LOW))
        val n = Notification.Builder(this, "spike")
            .setContentTitle("Spike mikrofon aktif")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .build()
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            } else {
                startForeground(1, n)
            }
        } catch (e: Exception) {
            Log.e("SPIKE", "A1 startForeground GAGAL: ${e::class.java.simpleName}: ${e.message}")
            stopSelf()
            return START_NOT_STICKY
        }
        thread {
            val rate = 16000
            val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            try {
                @Suppress("MissingPermission")
                val rec = AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, min)
                rec.startRecording()
                val buf = ShortArray(min)
                val read = rec.read(buf, 0, buf.size)
                val peak = buf.take(maxOf(read, 0)).maxOfOrNull { kotlin.math.abs(it.toInt()) } ?: 0
                rec.stop(); rec.release()
                Log.i("SPIKE", "A1 mikrofon OK: sampel=$read puncak=$peak")
            } catch (e: Exception) {
                Log.e("SPIKE", "A1 rekam GAGAL: ${e::class.java.simpleName}: ${e.message}")
            } finally {
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }
}
