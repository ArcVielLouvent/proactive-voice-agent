# edge: uji kelayakan Cloudflare Workers

Status: SPIKE, bukan pengganti `server/`. Tujuan: membuktikan bahwa logika inti `server/src/core` dapat berjalan di runtime Workers tanpa server selalu-hidup berbayar.

Terbukti (dijalankan lokal dengan `wrangler dev --local`, runtime workerd): endpoint demo, tangkap komitmen (model cadangan demo), keputusan komitmen, usul balasan dengan verifikasi penerima, dua konfirmasi (ucapan ditolak di tahap akhir), kirim sekali, audit berantai hash valid. Respons /health sekitar 6 ms.

Belum terbukti: batas 10 ms CPU per permintaan di paket gratis Cloudflare (runtime lokal tidak menegakkannya), koneksi Postgres dari Workers (di sini penyimpanan masih memori per isolate), Cron Trigger (dikonfigurasi, belum diuji), dan deploy ke Cloudflare.

Langkah bila dilanjutkan: ganti `InMemoryRepo` dan `InMemoryReminderStore` dengan versi Postgres (koneksi baru per permintaan; Neon tier gratis), isi secret API model, lalu `wrangler deploy`.
