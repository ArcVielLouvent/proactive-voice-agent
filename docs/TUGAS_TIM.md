# Noters: pembagian tugas tim

Diperbarui 28 Des 2026. **Batas unggah 6 Jan 2027 pukul 23.59 WIB; pendaftaran tim ditutup 4 Jan.** Server dan APK harus aktif sampai 19 Jan.

## Cara kerja
1. `git checkout main && git pull`, lalu `git checkout -b <nama-tugas>`.
2. Kerjakan, commit, `git push -u origin <nama-tugas>`, buka pull request ke `main`.
3. Gabungkan hanya setelah CI hijau (tidak ada ruleset, jadi periksa sendiri).
4. Jangan commit kunci, token, atau data orang asli. Kontrak server: `docs/API.md`. Kebutuhan: `docs/SRS_v1.8.pdf`.

## Android
| Tugas | Kebutuhan | Catatan |
|---|---|---|
| Bubble melayang dan cincin kapasitas | FR-UI-01, FR-BAL-04 | Cincin sudah ada: `ui/CapacityRing.kt` |
| Suara: ucapan ke teks, teks ke suara, sela | FR-VOICE-01 s.d. 08 | Kirim teks ke `/command` |
| Kartu persetujuan | FR-APPR-06, FR-UI-02 | Lembar dasar ada di `HomeActivity.showApproval`; tambah konfirmasi suara |
| Menerima notifikasi | FR-PRO-04, 11, 12 | FCM; daftarkan lewat `/devices`. Server pengirim sudah ada |
| Layar Beranda | FR-UI | Versi dasar sudah ada; sempurnakan, uji di HP |

## Backend
| Tugas | Kebutuhan |
|---|---|
| Waktu salat sebagai waktu terlindung | FR-LOC-03, FR-PROT |
| Tagih janji pihak lain | FR-FUP-01, 02 |
| Lanjutkan laporan yang terpotong (lewat HTTPS; server online tanpa WebSocket) | FR-VOICE-10, 11 |
| Daftar VIP | FR-PRO-13 |

## Produk
| Tugas | Catatan |
|---|---|
| Desain | Dasar: biru tinta, biru pena, kuning stabilo, Plus Jakarta Sans (`ui/Ui.kt`) |
| Proposal | Draf Word dipegang Armand (tidak disimpan di repositori publik) |
| Poster 4:5 dengan QR ke pratinjau | Nama berkas `SoftDev_NamaTim_NamaKetua_Poster` |
| Video 90 s.d. 180 detik, satu kali rekam | Contoh otomatis: Actions → `demo-video`; hasil di rilis `video-uji` |
| Surat Orisinalitas | Pakai template panitia; pemakaian AI wajib dideklarasikan apa adanya |

## Armand
Server, database, deployment, kredensial (Cloudflare, Neon, Google), dan uji server (Actions → `smoke`, `eval`).

## Belum ada pemegang (ambil atau coret)
Balas chat lewat notifikasi (FR-SEND-02, Must), konteks komitmen dan saldo per konteks (FR-CTX-01, FR-BAL-06, Must), ubah dan hapus tugas lewat suara (FR-TASK-01, Must), antrean offline, share sheet.
