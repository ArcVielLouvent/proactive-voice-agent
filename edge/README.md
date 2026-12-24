# edge: server di Cloudflare Workers

Aplikasi yang sama dengan `server/` (rute dan logika tidak disalin), dijalankan di Workers. Alamat: https://proactive-voice-agent.armandalfarizy84.workers.dev

| Bagian | Di Workers |
|---|---|
| HTTP | Fastify lewat `node:http` bawaan Workers, disusun saat startup |
| Database | Neon (Singapura) lewat Hyperdrive, cache kueri dimatikan |
| Pekerjaan latar | Cron tiap 15 menit; pengingat dikirim paling cepat 15 menit lebih awal |
| Rahasia | `JWT_SECRET`, `TOKEN_ENC_KEY` (sudah diisi); kunci model dan Google diisi di dashboard |

Tidak tersedia di Workers: WebSocket `/ws`. Pembatas laju dan anggaran interupsi dihitung per isolate, jadi hanya perkiraan.

```bash
npm ci --prefix ../server && npm ci
# .dev.vars berisi JWT_SECRET dan TOKEN_ENC_KEY (minimal 32 karakter)
npm run dev     # butuh Postgres lokal, lihat localConnectionString di wrangler.toml
npm run deploy
```

Perubahan skema: jalankan `server/src/db/schema.sql` pada database Neon (aman diulang). Peran Worker (`app_worker`) hanya bisa baca tulis data, tidak mengubah struktur.
