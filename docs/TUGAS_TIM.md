# Tugas untuk tim (dibuat 23 Des 2026, batas lomba 6 Jan 2027 pukul 23.59 WIB)

Ambil satu tugas, tulis nama di kolom Pemegang, kerjakan di cabang sendiri, buka pull request. CI harus hijau. Kontrak server ada di `docs/API.md`. Jangan commit kunci, token, atau data orang asli. ID kebutuhan merujuk `docs/SRS_v1.7.pdf`.

## A. Android (butuh HP fisik)

| ID | Tugas | Selesai bila | Target | Pemegang |
|---|---|---|---|---|
| A0 | Pasang APK dari halaman Releases, jalankan `docs/SPIKES.md` dan alur demo | Hasil tiap spike dan bug dicatat | 25 Des | |
| A1 | Tombol login Google **sudah dibuat** (25 Des). Sisa: uji di HP dengan akun penguji (login, briefing, periksa email, putus) dan rapikan tampilan | Semua langkah berhasil di HP | 27 Des | |
| A2 | Bubble melayang + cincin kapasitas dari `/briefing` → `capacity.ring` (FR-UI-01, FR-BAL-04) | Warna berubah sesuai data, ketuk membuka sesi | 29 Des | |
| A3 | Sesi suara: STT, TTS, sela (barge-in), frasa penutup; kirim teks ke `/command` atau `/ws` (FR-VOICE-01 s.d. 05, 07) | "Jadwal hari ini apa?" dijawab suara; menyela menghentikan suara | 31 Des | |
| A4 | Kartu persetujuan untuk jawaban `/command` (pakai pola di `CommitmentsActivity`) | R2 satu ketukan, R3 dua ketukan | 31 Des | |
| A5 | Terima FCM, daftarkan lewat `/devices`, tampilkan notifikasi dan sesi yang dimulai agen (FR-PRO-04, FR-VOICE-08) | Pengingat rapat muncul dengan aplikasi tertutup | 1 Jan | |
| A6 | Layar Beranda, Tugas, Daily Briefing (`/tasks`, `/briefing`, `/plan`) | Tampil data demo | 1 Jan | |
| A7 | Antrean offline untuk tangkapan dan persetujuan (UC-36); share sheet (FR-CAP-05). Prioritas rendah | Tidak ada duplikat setelah online | 2 Jan | |

## B. Backend (bisa dikerjakan tanpa HP)

| ID | Tugas | Selesai bila | Target | Pemegang |
|---|---|---|---|---|
| B1 | Waktu salat (FR-LOC-03) sebagai blok terlindung di `core/planner.ts`; saklar di pengaturan | Uji dibandingkan jadwal Kemenag untuk 3 kota, selisih paling besar 2 menit | 30 Des | |
| B2 | Tagih janji pihak lain (FR-FUP-01, 02): daftar lewat tenggat, draf pengingat, kirim lewat `ActionService` | Uji: tidak ada kirim tanpa persetujuan R3 | 31 Des | |
| B3 | Lanjutan laporan terpotong di `/ws` (FR-VOICE-10, 11) memakai `core/contextStack.ts` | Uji e2e sela lalu lanjut | 30 Des | |
| B4 | Daftar VIP (FR-PRO-13) dan digest email proaktif di Worker | Uji dengan Gmail tiruan | 2 Jan | |

## C. Produk, desain, dokumen

| ID | Tugas | Selesai bila | Target | Pemegang |
|---|---|---|---|---|
| C1 | Desain UI (bubble, kartu persetujuan, Beranda) dan nama produk | Figma disetujui tim | 27 Des | |
| C2 | Wawancara 4 responden yang bersedia; cek klaim pembeda terhadap pesaing | Ringkasan temuan | 29 Des | |
| C3 | Proposal final: sampul resmi, nama tim, tangkapan layar, angka status terbaru, PDF | Sesuai ketentuan panitia | 3 Jan | |
| C4 | Poster | PDF siap unggah | 3 Jan | |
| C5 | Naskah dan video demo 90 detik sampai 3 menit | Video final | 4 Jan | |
| C6 | Surat Pernyataan Orisinalitas (cantumkan pemakaian alat AI), README kredensial demo | Ditandatangani | 4 Jan | |

## Hanya Armand
Kredensial Google (SHA-1 kunci APK: `09:F2:83:4C:07:D5:0F:C7:51:40:5D:FF:19:95:52:B6:7B:66:BD:E1`), secret API model (Groq/Gemini/OpenRouter) di dashboard Cloudflare, berkas `google-services.json` Firebase, pengumpulan.
