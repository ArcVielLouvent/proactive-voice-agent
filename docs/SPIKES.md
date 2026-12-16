# Spike jalur pemicu dan panggilan (SRS 4.8, Lampiran D butir 8)

Tujuan: memastikan di HP target jalur mana yang benar-benar berjalan, sebelum jalur itu dikunci. Jalankan modul `android/app` di HP, buka aplikasi, lalu `adb logcat -s SPIKE`.

| Spike | Pertanyaan | Cara uji | Hasil yang dicatat |
|---|---|---|---|
| A1 | Apakah layanan latar depan mikrofon berjalan dan merekam? | Tombol "A1" dengan aplikasi terbuka | Baris `A1 mikrofon OK` atau `A1 ... GAGAL` |
| A1 latar belakang | Apakah Android menolak memulai layanan mikrofon dari latar belakang? | Tombol "A1 dari latar belakang", segera tekan Home | `A1-latar belakang DITOLAK` berarti sesi yang dimulai agen tidak bisa memakai tingkat (a) tanpa layanan yang sudah berjalan |
| A2 | Apakah isi pesan chat terbaca dan adakah aksi balas? | Aktifkan akses notifikasi, kirim pesan WhatsApp ke HP | `A2 notifikasi dari <paket>: panjang=... aksiBalas=...` (aksiBalas lebih dari 0 berarti ada tombol balas) |
| A3 | Apakah notifikasi layar penuh membangunkan layar terkunci? | Tombol "A3", kunci layar | Layar menyala atau tidak (catat versi Android; Android 14 ke atas dapat membutuhkan izin khusus) |
| B | Apakah aplikasi dapat dipilih sebagai asisten default dan gestur memanggilnya? | Tombol "B", pilih Voice Agent, lalu gestur asisten | `B sesi asisten dipanggil dari gestur sistem` |

Catat hasil per HP (merek, model, versi Android) pada tabel di Notion halaman proyek. Hasil menentukan tingkat mana yang dikunci untuk FR-VOICE-08 dan apakah FR-SEND-02 memakai aksi balas notifikasi atau cadangan.

Keadaan kode: semua spike di atas adalah kerangka yang BELUM diuji di perangkat.
