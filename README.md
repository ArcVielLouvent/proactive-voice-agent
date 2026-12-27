# Noters

Asisten suara proaktif untuk Android yang menangkap, merencanakan, melindungi, dan menindaklanjuti komitmen pengguna, dengan persetujuan lisan sebelum setiap aksi yang mengubah sesuatu. Entri Tech League 2026 GDGoC IPB, cabang Software Development. Nama aplikasi: Noters (nama repositori adalah nama teknis).

> **Status (28 Des 2026): server online, APK pratinjau tersedia.** Server: https://proactive-voice-agent.armandalfarizy84.workers.dev (Cloudflare Workers + Neon). APK: [Releases](https://github.com/ArcVielLouvent/proactive-voice-agent/releases). Model AI asli (Groq, dengan cadangan Gemini dan OpenRouter) dan masuk dengan Google sudah terpasang; login Google belum diuji dengan akun asli. Aplikasi sudah berdesain lengkap (Beranda, Buku janji, Tanya, Atur). Belum ada: suara, bubble, dan notifikasi ke HP. Aplikasi belum diuji di HP fisik. Pembagian kerja: [docs/TUGAS_TIM.md](docs/TUGAS_TIM.md); kontrak API: [docs/API.md](docs/API.md).

### Pasang di Android (8.0 ke atas)
1. Unduh berkas APK dari [Releases](https://github.com/ArcVielLouvent/proactive-voice-agent/releases) lalu buka; izinkan pemasangan dari sumber tersebut.
2. Buka aplikasi, selesaikan pengaturan awal, pilih profil demo di layar pertama.
3. Tidak perlu akun atau kata sandi; alamat server sudah terisi.

## 1. Project header

Spesifikasi lengkap: [docs/SRS_v1.8.pdf](docs/SRS_v1.8.pdf) (SRS-GDGoC-001 v1.8: adendum status di depan, isi v1.7 utuh; format IEEE 830 dan ISO/IEC/IEEE 29148).

## 2. Key features

- Proaktif 24/7: pemicu dari email, kalender, dan notifikasi memulai alur tanpa pengguna membuka aplikasi.
- Persetujuan R0 sampai R3 dengan saluran fleksibel: konfirmasi pertama lewat suara atau ketukan, dan aksi R3 (berdampak ke pihak lain) butuh konfirmasi akhir berupa ketukan di layar; jawaban ambigu tidak pernah menyetujui.
- Saklar pengguna: suara dan draf serta kirim balasan dapat dinyalakan atau dimatikan.
- Verifikasi penerima balasan terhadap pesan asal (pengirim, kutipan isi, penerima) sebelum kirim.
- Penasihat "Terima atau Tolak?" dengan Saldo Waktu yang dihitung kode, bukan model bahasa.
- Digest email (jumlah dan pengirim) dan detail hanya atas permintaan; pengingat meeting dengan lead time per peran (host dan peserta).
- Sela pengguna: menyela agen menghentikan suara, lalu agen menawarkan melanjutkan laporan yang terpotong.
- Penyamaran data pribadi di HP sebelum teks keluar ke jaringan.
- Router model sadar kuota dengan rantai cadangan dan pemutus sirkuit.

## 3. Tech stack

| Lapisan | Pilihan |
|---|---|
| Android | Kotlin native (kerangka dan layar spike) |
| Server | TypeScript, Node.js 20+, Fastify, zod, vitest |
| Basis data | PostgreSQL 16 (skema di `server/src/db/schema.sql`) |
| Model | Groq, Gemini, OpenRouter free lewat router (belum diuji dengan kunci asli) |
| CI | GitHub Actions (uji server, build dan uji unit Android) |

## 4. System prerequisites

- Node.js 20 atau lebih baru, npm
- PostgreSQL 16 (atau `docker compose up -d db`)
- Android Studio dan JDK 17 untuk modul `android/`
- HP Android 8.0 (API 26) atau lebih baru untuk uji cepat

## 5. Environment variables

Lihat [.env.example](.env.example). Minimal untuk server saat ini: `DATABASE_URL`, `PORT`. Kunci model, OAuth Google, FCM, dan `TOKEN_ENC_KEY` dibutuhkan setelah integrasinya disambungkan.

## 6. Getting started

```bash
# server
cd server
npm install
npm test            # uji server (uji Postgres ikut bila TEST_DATABASE_URL diisi)
npm run typecheck
docker compose -f ../docker-compose.yml up -d db
DATABASE_URL=postgres://postgres:postgres@localhost:5432/voiceagent npm run migrate
npm run dev:api     # http://localhost:8080/health
```

Android: buka folder `android/` di Android Studio, jalankan modul `app` di HP, lalu ikuti [docs/SPIKES.md](docs/SPIKES.md).

## 7. Usage example

```bash
curl "http://localhost:8080/capacity?capacity=480&load=420"   # {"ring":"yellow"}  (rasio 0,875)
curl "http://localhost:8080/capacity?capacity=480&load=450"   # {"ring":"red"}     (rasio 0,94)
```

Ambang cincin: hijau sampai 0,70, kuning sampai 0,90, merah di atasnya (nilai awal usulan, `server/src/core/params.ts`).

```bash
TOKEN=$(curl -s -XPOST localhost:8080/demo/session -H 'content-type: application/json' -d '{"profile":"mahasiswa"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s localhost:8080/briefing -H "authorization: Bearer $TOKEN"
```

Seluruh rute dan pesan WebSocket: [docs/API.md](docs/API.md).

## 8. Demo credentials

Tidak perlu kata sandi: `POST /demo/session` memberi token untuk empat profil sintetis (mahasiswa, karyawan, founder, freelancer). **Semua data demo wajib sintetis.**

## 9. License and acknowledgments

MIT, lihat [LICENSE](LICENSE). Layanan model gratis dapat memakai prompt untuk pelatihan; karena itu data demo sintetis dan data pribadi disamarkan di HP. Pemakaian alat AI dalam pengerjaan dideklarasikan pada Surat Pernyataan Orisinalitas.
