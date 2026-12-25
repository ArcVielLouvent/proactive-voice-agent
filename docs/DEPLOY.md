# Deploy

## Yang berjalan sekarang (sejak 24 Des 2026)
- Cloudflare Workers paket gratis, Worker `proactive-voice-agent`; Neon paket gratis (Singapura, proyek `proactive-voice-agent`) lewat Hyperdrive.
- Push ke `main` yang mengubah `server/` atau `edge/` di-deploy otomatis oleh Workers Builds.
- `JWT_SECRET` dan `TOKEN_ENC_KEY` tersimpan sebagai secret Worker. Kunci model dan Google ditambahkan di dashboard: Worker → Settings → Variables and Secrets (jenis Secret).
- Perubahan skema dijalankan manual pada Neon (`server/src/db/schema.sql`, aman diulang).
- Uji server online: Actions → `smoke` → Run workflow (juga terjadwal harian).
- Batas CPU paket gratis 10 ms per permintaan. Terukur 24 Des: median 8,9 ms, persentil 99 sekitar 38 ms, tanpa galat pada 29 permintaan. Bila muncul galat 1102, pertimbangkan driver HTTP Neon.
- APK: dorong tag `v*`, workflow `release` membuat GitHub Release.

## Alternatif: server Node biasa
```bash
cd server && npm ci && npm run build && cp src/db/schema.sql dist/src/db/schema.sql
PORT=8080 DATABASE_URL=postgres://... JWT_SECRET=... node dist/src/start.js
```

## Menyambungkan Google (belum pernah diuji dengan akun asli)
1. Google Cloud Console: aktifkan Gmail API dan Calendar API.
2. OAuth consent screen mode Testing; daftarkan akun penguji. Scope: `gmail.readonly`, `gmail.send`, `calendar.events`.
3. Buat OAuth client jenis Web (untuk server) dan jenis Android (package `dev.kurotech.voiceagent` + SHA-1 kunci penanda tangan).
4. Isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` (client Web) sebagai secret Worker.
5. Tombol **Masuk dengan Google** muncul di aplikasi setelah kedua secret terisi (dicek lewat `GET /auth/config`). Status Testing: izin penguji berlaku 7 hari, lalu harus masuk ulang.
