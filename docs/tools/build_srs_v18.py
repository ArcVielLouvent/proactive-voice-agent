#!/usr/bin/env python3
"""Susun SRS v1.8 = sampul + adendum (perubahan dan status tiap kebutuhan) + isi SRS v1.7 utuh.
Pakai dari akar repositori: python3 docs/tools/build_srs_v18.py <SRS_v1.7.pdf> <keluaran.pdf>"""
import re, subprocess, sys, tempfile
from pathlib import Path

import pdfplumber
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

OLD, OUT = sys.argv[1], sys.argv[2]
# ---------------------------------------------------------------- daftar kebutuhan dari tabel v1.7
reqs = {}
with pdfplumber.open(OLD) as pdf:
    for page in pdf.pages:
        for t in page.extract_tables():
            for r in t:
                i = (r[0] or "").strip() if r else ""
                if re.fullmatch(r"(FR|NFR)-[A-Z]+-\d+", i) and i not in reqs:
                    prio = next((c for c in r[1:] if c in ("M", "S", "C")), None)
                    # tabel kebutuhan non-fungsional tidak punya kolom prioritas
                    reqs[i] = {"M": "Must", "S": "Should", "C": "Could"}.get(prio, "NFR" if i.startswith("NFR") else "-")

# ---------------------------------------------------------------- status per 25 Des 2026
DONE = {
    "FR-APPR-01": "", "FR-APPR-02": "", "FR-APPR-03": "", "FR-APPR-08": "", "FR-APPR-09": "", "FR-APPR-10": "",
    "FR-CAP-02": "", "FR-CAP-03": "", "FR-CAP-04": "", "FR-CAP-07": "disamarkan di HP dan server",
    "FR-PRIV-01": "", "FR-PRIV-02": "data demo sintetis disimpan apa adanya",
    "FR-ADV-01": "server; belum ada layar", "FR-ADV-02": "server; bisa lewat perintah", "FR-ADV-03": "", "FR-ADV-04": "dicatat di log audit",
    "FR-BAL-01": "", "FR-BAL-02": "", "FR-BAL-03": "", "FR-BAL-05": "",
    "FR-CAL-02": "", "FR-CAL-03": "", "FR-MAIL-03": "model asli", "FR-MAIL-07": "",
    "FR-PLAN-01": "", "FR-PLAN-02": "", "FR-PLAN-03": "lewat persetujuan",
    "FR-PRO-02": "", "FR-PRO-14": "", "FR-LED-01": "", "FR-LED-02": "Buku Komitmen di aplikasi", "FR-REPLY-01": "", "FR-SEND-04": "",
    "FR-LOC-01": "", "FR-LOC-02": "SKB 2027", "FR-LOC-05": "diuji dengan model asli",
    "FR-PRO-05": "alasan ada di isi notifikasi", "FR-PRO-06": "disebut di Daily Briefing", "NFR-PRV-04": "server; tombol di aplikasi belum",
    "FR-DEMO-01": "", "FR-DEMO-02": "", "FR-DEMO-03": "", "FR-UI-04": "", "FR-UI-05": "",
    "NFR-REL-01": "", "NFR-REL-03": "", "NFR-REL-04": "", "NFR-REL-05": "",
    "NFR-SEC-01": "", "NFR-SEC-02": "", "NFR-SEC-03": "", "NFR-SEC-04": "", "NFR-PRV-01": "", "NFR-PRV-02": "", "NFR-TRC-01": "",
}
PARTIAL = {
    "FR-VOICE-03": "model mengenali penutup; suara belum ada", "FR-VOICE-05": "kotak teks ada; suara belum ada",
    "FR-VOICE-07": "server bertanya; suara belum ada", "FR-VOICE-12": "saklar ada; suara belum ada",
    "FR-APPR-04": "server menerima 'ragu'; jawaban lisan belum", "FR-APPR-05": "kedaluwarsa dicek saat diputuskan",
    "FR-APPR-06": "lembar persetujuan dua tahap; konfirmasi suara belum", "FR-BAL-04": "cincin di Beranda; bubble belum", "FR-APPR-07": "server mencatat transkrip tersamar; aplikasi belum mengirim",
    "FR-CAP-01": "notifikasi dan Gmail; dokumen dan notulen belum", "FR-CAP-06": "kirim ke server; belum diuji di HP",
    "FR-CAP-09": "daftar izin ada; belum diuji di HP", "FR-PRIV-03": "pola ada di kode", "FR-PRIV-04": "perlu dirangkum di dokumen",
    "FR-CTX-01": "komitmen punya konteks", "FR-CAL-01": "Google belum diuji akun asli", "FR-CAL-05": "Google belum diuji akun asli",
    "FR-CAL-04": "buat, ubah, batal lewat persetujuan; Google belum diuji akun asli", "FR-MAIL-01": "Google belum diuji akun asli", "FR-MAIL-02": "dari cuplikan email",
    "FR-MAIL-04": "Google belum diuji akun asli", "FR-MAIL-05": "digest lewat perintah", "FR-MAIL-06": "isi lengkap saat diminta; Google belum diuji akun asli",
    "FR-TASK-01": "tambah lewat teks; suara, ubah, hapus belum", "FR-TASK-02": "estimasi boleh kosong",
    "FR-PRO-01": "email tidak diproses ulang", "FR-PRO-03": "jam tenang di server; fokus dan DND belum",
    "FR-PRO-09": "email; chat lewat notifikasi",
    "FR-PRO-10": "cron 15 menit, hanya akun Google", "FR-PRO-11": "pengiriman menunggu FCM di HP",
    "FR-PRO-12": "pengiriman menunggu FCM di HP", "FR-PRO-13": "penting dan bintang Gmail; VIP belum",
    "FR-SEND-01": "Google belum diuji akun asli", "FR-OFF-02": "idempotensi server saja", "FR-BRIEF-01": "teks; suara belum",
    "FR-ACC-01": "sambung dan putus; belum diuji akun asli", "FR-UI-02": "lembar persetujuan sudah didesain; belum diuji di HP", "FR-UI-03": "tab Atur dan pengaturan awal",
    "FR-ONB-01": "belum diuji di HP", "FR-ONB-02": "belum diuji di HP", "FR-ONB-03": "belum diuji di HP",
    "NFR-RES-01": "sesuai rancangan, belum diukur", "NFR-AVL-01": "sudah online; wajib dijaga sampai 19 Jan",
    "NFR-PRV-03": "disebut di layar Google", "NFR-USA-01": "hanya layar",
    "NFR-EXP-01": "alasan penasihat ada di server", "NFR-OBS-02": "workflow manual eval dan llm-probe",
    "NFR-MNT-01": "VoiceProvider belum ada",
}
ANDROID = ("FR-VOICE", "FR-UI", "FR-ONB", "FR-OFF", "NFR-USA", "NFR-RES", "NFR-PRV-05", "FR-CAP-05", "FR-CAP-06", "FR-CAP-09",
           "FR-SEND-02", "FR-SEND-03", "FR-APPR-04", "FR-APPR-06", "FR-BAL-04", "FR-PRO-04", "FR-PRO-11", "FR-PRO-12", "NFR-PRF-01")
BACKEND = ("FR-LOC-03", "FR-LOC-04", "FR-PROT", "FR-FUP", "FR-LED-03", "FR-PRO-13")
SERVER = ("FR-CAL", "FR-MAIL", "FR-SEND-01", "FR-ACC", "NFR-AVL", "NFR-SEC", "NFR-PRV", "NFR-OBS", "NFR-REL", "FR-PRO", "FR-APPR", "FR-PRIV", "NFR-MNT")
PRODUCT = ()
UNASSIGNED = ("FR-VOICE-06", "FR-VOICE-09", "FR-OFF", "FR-SEND-03", "NFR-PRV-05", "FR-CAP-05")
BACKEND_EXTRA = ("FR-VOICE-10", "FR-VOICE-11")


def status(i):
    if i in DONE:
        return "Selesai", DONE[i]
    if i in PARTIAL:
        return "Sebagian", PARTIAL[i]
    return "Belum", ""


def owner(i):
    if i in BACKEND_EXTRA or i.startswith(BACKEND):
        return "Backend"
    if i.startswith(UNASSIGNED):
        return "Belum ada"
    if i.startswith(ANDROID):
        return "Android"
    if i.startswith(SERVER):
        return "Armand"
    return "Belum ada"


unknown = (set(DONE) | set(PARTIAL)) - set(reqs)
assert not unknown, f"ID tidak ada di v1.7: {sorted(unknown)}"
count = {s: sum(1 for i in reqs if status(i)[0] == s) for s in ("Selesai", "Sebagian", "Belum")}

# ---------------------------------------------------------------- dokumen
base = getSampleStyleSheet()
body = ParagraphStyle("b", parent=base["Normal"], fontName="Helvetica", fontSize=10, leading=14, spaceAfter=6)
small = ParagraphStyle("s", parent=body, fontSize=8, leading=10, spaceAfter=0)
h1 = ParagraphStyle("h1", parent=base["Heading1"], fontSize=15, spaceBefore=6, spaceAfter=8)
h2 = ParagraphStyle("h2", parent=base["Heading2"], fontSize=12, spaceBefore=8, spaceAfter=6)
big = ParagraphStyle("t", parent=h1, fontSize=22, leading=28, alignment=TA_CENTER)
mid = ParagraphStyle("m", parent=body, fontSize=12, leading=18, alignment=TA_CENTER)
P = lambda t, s=body: Paragraph(t, s)


def table(rows, widths):
    t = Table([[P(str(c), small) for c in r] for r in rows], colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.grey), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dbe7f5")),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return t


story = [Spacer(1, 5 * cm), P("Spesifikasi Kebutuhan Perangkat Lunak", big), P("Noters", big), Spacer(1, 12),
         P("Asisten proaktif pengelola komitmen dan waktu untuk Android", mid), P("Tech League 2026 GDGoC IPB, cabang Software Development", mid),
         Spacer(1, 2 * cm), P("SRS-GDGoC-001 versi 1.8, 28 Desember 2026<br/>Disusun oleh Armand Al-Farizy dan tim, dengan bantuan alat AI (Claude)<br/>"
                              "Bagian awal adalah adendum v1.8; sesudahnya isi v1.7 utuh. Bila berbeda, adendum yang berlaku.", mid), PageBreak()]

story += [P("A. Perubahan sejak v1.7", h1)]
story += [table([
    ["Hal", "Ketentuan v1.8"],
    ["Nama produk", "Noters. proactive-voice-agent hanya nama teknis repositori."],
    ["Deployment", "Server berjalan di Cloudflare Workers (paket gratis) dengan database Neon Postgres di Singapura lewat Hyperdrive. Push ke main di-deploy otomatis."],
    ["Komunikasi aplikasi", "HTTPS dengan token Bearer. WebSocket hanya tersedia di server Node lokal, tidak di server online. Sela dan lanjutan laporan (FR-VOICE-10, 11) harus dirancang di atas HTTPS."],
    ["Pemindaian berkala", "Cron tiap 15 menit; pengingat dikirim paling cepat 15 menit lebih awal, tidak terlambat karena jadwal cron."],
    ["Model", "Groq gpt-oss-20b dan gpt-oss-120b, cadangan Gemini 3.5 Flash-Lite dan OpenRouter free; model demo berlabel bila semua gagal. Menggantikan nama model di v1.7."],
    ["Autentikasi", "Token JWT (demo 12 jam, Google 1 jam). Masuk Google memakai serverAuthCode; refresh token dienkripsi di server. Selama status Testing, izin penguji berlaku 7 hari."],
    ["Jejak agen", "Aplikasi menampilkan alat yang dipilih model dan hasil eksekusinya."],
    ["Antarmuka", "Empat tab (Beranda, Janji, Tanya, Atur) dan lembar persetujuan; kuning stabilo hanya untuk yang menunggu persetujuan."],
    ["Kerja tim", "Tiap orang bekerja di cabang sendiri lalu membuka pull request ke main."],
], [3.5 * cm, 13 * cm])]
story += [P("B. Ringkasan status", h2), P(f"Dari {len(reqs)} kebutuhan: <b>{count['Selesai']} selesai</b>, <b>{count['Sebagian']} sebagian</b>, <b>{count['Belum']} belum</b>. "
          "Selesai berarti diimplementasikan dan lolos uji otomatis atau uji di server online; belum ada yang diverifikasi di HP fisik.")]
story += [P("C. Kebutuhan Must yang belum selesai, per pemegang", h2)]
for who in ("Android", "Backend", "Armand", "Belum ada"):
    items = [f"{i} ({status(i)[0].lower()})" for i, p in reqs.items() if p == "Must" and status(i)[0] != "Selesai" and owner(i) == who]
    if items:
        story += [P(f"<b>{'Armand (server dan database)' if who == 'Armand' else 'Belum ada pemegang' if who == 'Belum ada' else who}:</b> " + ", ".join(items))]
story += [PageBreak(), P("D. Status seluruh kebutuhan", h1),
          table([["ID", "Prioritas", "Status", "Pemegang", "Catatan"]] + [[i, p, status(i)[0], owner(i) if status(i)[0] != "Selesai" else "-", status(i)[1]] for i, p in reqs.items()],
                [2.6 * cm, 1.6 * cm, 1.7 * cm, 1.9 * cm, 8.7 * cm])]

with tempfile.TemporaryDirectory() as d:
    add = Path(d) / "adendum.pdf"
    SimpleDocTemplate(str(add), pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm, bottomMargin=1.8 * cm,
                      title="SRS-GDGoC-001 v1.8 Noters", author="Tim Noters",
                      ).build(story, onLaterPages=lambda c, doc: (c.setFont("Helvetica", 8), c.drawString(2 * cm, 1 * cm, "SRS-GDGoC-001 v1.8 Noters | Adendum"), c.drawRightString(19 * cm, 1 * cm, str(doc.page))))
    subprocess.run(["qpdf", "--empty", "--pages", str(add), OLD, "--", OUT], check=True)
print(len(reqs), count, "prioritas tak terbaca:", sum(1 for p in reqs.values() if p == "-"))
must = [i for i, p in reqs.items() if p == "Must" and status(i)[0] != "Selesai"]
for who in ("Android", "Backend", "Armand", "Belum ada"):
    print(who, [i for i in must if owner(i) == who])
