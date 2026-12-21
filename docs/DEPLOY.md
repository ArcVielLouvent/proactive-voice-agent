# Deploy (nilai awal usulan; belum pernah dijalankan di hosting nyata)

Server berjalan sebagai satu proses (`ROLE=all`: API dan Worker). Build dan jalankan lokal:

```bash
cd server && npm ci && npm run build && cp src/db/schema.sql dist/src/db/schema.sql
PORT=8080 DATABASE_URL=postgres://... node dist/src/start.js
```

Tanpa `DATABASE_URL` server memakai memori (hilang saat restart) dan, tanpa kunci model, ekstraksi memakai model demo berlabel `demo-fallback`.

## Persyaratan hosting (NFR-AVL-01)
Server harus hidup terus sampai 19 Januari 2027, termasuk Worker pengingat. Menurut sumber tahun 2026 yang kami baca, tidak ada lagi tier gratis yang menjaga server tetap terjaga; harga dan batas berubah cepat, jadi periksa halaman resmi sebelum memilih.

## Opsi
- **Fly.io** (Singapura, satu mesin 256 MB, auto-stop dimatikan): `fly.toml` dan `Dockerfile` ada di repositori sebagai template belum teruji. Perlu kartu pembayaran.
- **Railway Hobby**: always-on, berbayar kecil per bulan.
- **Render gratis** hanya bila ditambah pengetik berkala (ping) agar tidak tidur; rapuh dan tidak dianjurkan untuk Worker pengingat.
- **Postgres**: Neon (tier gratis) atau database terkelola dari penyedia hosting.

Setelah hosting dipilih: isi variabel lingkungan sesuai `.env.example`, terapkan `schema.sql`, lalu arahkan APK ke URL server.
