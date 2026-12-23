# edge: uji kelayakan Cloudflare Workers

Status: SPIKE, bukan pengganti `server/`. Tujuan: membuktikan bahwa logika inti `server/src/core` dapat berjalan di runtime Workers tanpa server selalu-hidup berbayar.

Terbukti (dijalankan lokal dengan `wrangler dev --local`, runtime workerd): endpoint demo, tangkap komitmen (model cadangan demo), keputusan komitmen, usul balasan dengan verifikasi penerima, dua konfirmasi (ucapan ditolak di tahap akhir), kirim sekali, audit berantai hash valid. Respons /health sekitar 6 ms.

Terbukti juga (22 Des): Worker tersambung ke Postgres 16 sungguhan lewat TCP (`pg`, pool baru per permintaan) dan menjalankan tangkap, setujui, dan daftar dari database (GET /commitments sekitar 11 ms lokal). Set `DATABASE_URL` pada `.dev.vars`.

Belum terbukti: batas 10 ms CPU per permintaan di paket gratis Cloudflare (runtime lokal tidak menegakkannya), koneksi ke Neon (TLS) dari Workers, penyimpanan pengingat Postgres di `scheduled`, Cron Trigger (dikonfigurasi, belum diuji), dan deploy ke Cloudflare.

23 Des: rute data kini memakai token `Authorization: Bearer` (diperoleh dari `/demo/session`); `JWT_SECRET` minimal 32 karakter wajib (lokal: `.dev.vars`, produksi: `wrangler secret put JWT_SECRET`). Diuji ulang di workerd lokal: sesi demo, usul balasan, dan penolakan header lama.

Langkah bila dilanjutkan: ganti `InMemoryRepo` dan `InMemoryReminderStore` dengan versi Postgres (koneksi baru per permintaan; Neon tier gratis), isi secret API model, lalu `wrangler deploy`.
