# Peta jalan (mengacu SRS v1.7, Bagian 1.5 dan Lampiran D)

Batas waktu: pengumpulan 6 Januari 2027 pukul 23.59 WIB; deployment dan APK aktif sampai 19 Januari 2027.

| Irisan | Use case | Isi | Status kode |
|---|---|---|---|
| Spike | UC-38, 39 | Layar uji cepat di `android/` (docs/SPIKES.md) | Kerangka, belum diuji di HP |
| 1 | UC-01, 04, 08, 07, 06, 15 | Sesi suara, persetujuan, tugas, kalender, bentrok, akun Google | Persetujuan (policy) dan sesi: inti teruji; sisanya belum |
| 2 | UC-24, 35, 33, 34 | Tangkap, penyamaran, penasihat, cincin | Penyamaran, penasihat, cincin: inti teruji; ekstraksi dan UI belum |
| 3 | UC-03, 05, 09, 10, 11, 27, 38, 40, 41 | Briefing, email jadi jadwal, rencana hari, pengingat, digest, sela | Pengingat, digest, gerbang interupsi, sela: inti teruji; penyambungan Gmail dan Calendar belum |
| 4 | UC-02, 17 | Mode demo, pengerasan, APK rilis, video demo | Belum |

## Yang sudah ada (server, semuanya teruji; 114 uji termasuk Postgres nyata dan WebSocket end-to-end)
Pengingat meeting yang tahan restart (`worker/reminderService.ts`, `worker/reminderStore.ts`: host 3 jam dan 1 jam, peserta 2 jam, jam tenang, jadwal ulang saat event berubah, teruji di Postgres nyata; pengiriman FCM dan pembacaan Calendar masih tiruan). Alur tangkap (`core/capture.ts`), Buku Komitmen (API dan `db/repo.ts`), alur balasan end-to-end dengan verifikasi penerima, dua konfirmasi, kirim, dan audit berantai hash (`core/reply.ts`, `core/audit.ts`), klien model (`llm/`), uji koneksi CI (`llm-probe`). Gateway email masih TIRUAN (`core/mail.ts`); Gmail API nyata menunggu OAuth.

### Inti logika (server/src/core)
`capacity` (kapasitas, saldo, cincin, saran), `policy` (R0 sampai R3, kedaluwarsa, idempotensi), `recipient` (verifikasi penerima), `interruption` (skor urgensi, gerbang, kanal), `reminders` (lead time, jam tenang, jadwal ulang), `digest`, `contextStack` (sela dan lanjutan), `privacy` (penyamaran), `router` (model, cadangan, sirkuit).

## Berikutnya (urutan usulan)
1. Jalankan spike di HP target; catat hasil.
2. Klien model (Groq, Gemini, OpenRouter) di balik `LlmClient`; ekstraksi JSON bertipe dengan zod.
3. OAuth Google, adapter Gmail dan Calendar (R0 dulu), lalu aksi tulis lewat `policy`.
4. Worker: pg-boss untuk job pengingat dan pemindaian berkala; tulis ke `reminders`.
5. WebSocket suara end-to-end dengan STT dan TTS bawaan HP.
