# API server (untuk tim Android)

Alamat: `https://proactive-voice-agent.armandalfarizy84.workers.dev` (tanpa WebSocket; `/ws` hanya di server Node lokal).

Semua rute data memakai header `Authorization: Bearer <token>`. Token didapat dari `POST /demo/session` (berlaku 12 jam, data sintetis) atau `POST /auth/google` (1 jam; minta lagi bila 401). Galat: `{"error": "..."}` dengan 400, 401, 403, 404, 422, 429, 502, atau 503.

| Rute | Isi permintaan | Balasan |
|---|---|---|
| GET /demo/profiles | | `{profiles}` |
| POST /demo/session | `{profile}` | `{userId, token, expiresIn, label, banner, messages, events}` |
| GET /auth/config | | `{googleClientId}` (null bila belum dikonfigurasi) |
| POST /auth/google | `{serverAuthCode}` (atau `idToken`) | `{userId, linked, missing, email, token, expiresIn}` |
| DELETE /auth/google | | `{revoked}`; izin dicabut dan token dihapus |
| POST /mail/scan | | `{read, proposed, failed}` (paling banyak 5 email) |
| POST /capture | `{maskedText, kind: notification/share/email, externalRef?}` | `{created, duplicates, modelId, escalated}` |
| GET /commitments?direction=&status= | | `{commitments}` |
| POST /commitments/:id/decision | `{decision: approve/reject}` | `{commitment, task?}` |
| GET /tasks, POST /tasks, POST /tasks/:id/done | `{title, dueIso?, estimateMinutes?, priority? 1..3}` | tugas |
| GET /briefing | | `{date, spoken, events, conflicts, dueTasks, capacity:{ring, capacity, load, ...}}` |
| GET /plan?date=YYYY-MM-DD | | `{date, holiday?, blocks, unfit, unestimated}` (usulan, tidak mengubah apa pun) |
| POST /advice | `{estimateMinutes, dueIso}` | `{decision, balanceBefore, balanceAfter, ringAfter, reasons, alternativeDate?, period}` |
| POST /command | `{text}` | `{messages}` (butuh kunci model; tanpa kunci mengembalikan error COMMAND_FAILED) |
| POST /replies/propose | `{sourceMessageId, body, to?, cc?, bcc?, replyAll?}` | pesan `approval.request` |
| POST /actions/:id/decision | `{channel: voice/popup, decision: approve/reject/modify/ambiguous, transcript?}` | `{messages}` |
| GET /settings, PUT /settings | `{voiceEnabled?, replyDraftingEnabled?, timezone?, dayStartMin?, dayEndMin?}` | pengaturan |
| POST /devices | `{fcmToken}` | `{ok}` |
| DELETE /account | `{confirm: "HAPUS"}` | `{erased}`; seluruh data pengguna dihapus dan izin Google dicabut |
| GET /audit/verify | | `{ok, entries, brokenAt?}` |

## Pesan dari server
`assistant.sentence {text}` · `approval.request {actionId, readback, tier, expiresAt}` · `action.result {actionId, status}` · `capacity.update {ring: green/yellow/red}` · `state.change {state}` · `error {code, message}`

Aturan persetujuan: R1 dan R2 satu konfirmasi (suara atau ketukan). R3 dua konfirmasi, yang terakhir wajib ketukan (`channel: popup`).

## WebSocket `/ws`
Sambungkan dengan header `Authorization` (OkHttp mendukung). Kirim: `session.start`, `transcript.final {text}`, `barge_in {sentencesSpoken}`, `approval.voice`, `approval.popup`, `session.end`. `barge_in` saat ini hanya mengubah status sesi; melanjutkan laporan yang terpotong belum tersambung ke orkestrator.

## FCM
Server mengirim pesan data `{channel, title, body}`. Aplikasi yang menampilkan notifikasinya.
