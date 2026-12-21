# Proactive Voice Agent

Asisten suara proaktif untuk Android yang menangkap, merencanakan, melindungi, dan menindaklanjuti komitmen pengguna, dengan persetujuan lisan sebelum setiap aksi yang mengubah sesuatu. Entri Tech League 2026 GDGoC IPB, cabang Software Development. Nama produk belum ditetapkan (nama repositori adalah nama kerja).

> **Status: kerangka awal (template kode).** Yang sudah ada dan teruji: inti logika server (124 uji) dan skema PostgreSQL (27 tabel). Yang belum: integrasi Google, model bahasa, aplikasi Android penuh (hanya layar uji cepat). Lihat [docs/ROADMAP.md](docs/ROADMAP.md).

## 1. Project header

Spesifikasi lengkap: [docs/SRS_v1.7.pdf](docs/SRS_v1.7.pdf) (SRS-GDGoC-001 v1.7, format IEEE 830 dan ISO/IEC/IEEE 29148).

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
| Model | Groq (Llama 3.1 8B, gpt-oss-120B), Gemini, OpenRouter free (via router; klien belum tersambung) |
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
npm test            # 124 uji inti logika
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

WebSocket `/ws` menerima pesan `session.start`, `barge_in`, `approval.voice`, `approval.popup` (lihat `server/src/api/messages.ts`).

## 8. Demo credentials

Belum tersedia. Mode demo dengan akun penguji dan data sintetis (UC-17) dikerjakan pada Irisan 4. **Semua data demo wajib sintetis.**

## 9. License and acknowledgments

MIT, lihat [LICENSE](LICENSE). Layanan model gratis dapat memakai prompt untuk pelatihan; karena itu data demo sintetis dan data pribadi disamarkan di HP. Pemakaian alat AI dalam pengerjaan dideklarasikan pada Surat Pernyataan Orisinalitas.
