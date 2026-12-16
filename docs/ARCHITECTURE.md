# Arsitektur ringkas

Satu repositori, dua proses server dari satu codebase (`api` dan `worker`), PostgreSQL sebagai sumber kebenaran, aplikasi Android sebagai klien suara. Diagram lengkap: [SRS v1.5](SRS_v1.5.pdf), Bagian 4.1.

Prinsip yang ditegakkan kode:

- Angka (kapasitas, beban, saldo, urgensi) dihitung kode; model bahasa hanya mengekstrak dan menjelaskan.
- Aksi tulis hanya dieksekusi dari status APPROVED (`core/policy.ts`); jawaban ambigu tidak menyetujui; kedaluwarsa tidak dieksekusi; kunci idempotensi mencegah eksekusi ganda.
- Penerima balasan diturunkan dari pesan asal dan diperiksa ulang sebelum persetujuan (`core/recipient.ts`).
- Pemeriksaan berkala tidak berarti agen berbicara; hasilnya melewati gerbang interupsi (`core/interruption.ts`).
- Data pribadi disamarkan di HP sebelum jaringan (`core/privacy.ts` dan `PrivacyMasker.kt`).
