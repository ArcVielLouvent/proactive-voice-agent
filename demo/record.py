#!/usr/bin/env python3
"""Rekam demo Noters di emulator dalam SATU ambil (tanpa potongan), memakai server online.
Pakai: python3 demo/record.py <apk> <folder-keluaran>. Semua data sintetis (profil demo)."""
import json, re, subprocess, sys, time, xml.etree.ElementTree as ET
from pathlib import Path

APK, OUT = sys.argv[1], Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
PKG = "dev.kurotech.voiceagent"
captions, log, start = [], [], 0.0


def adb(*args, check=True, capture=True):
    r = subprocess.run(["adb", *args], capture_output=capture, timeout=60)
    if check and r.returncode:
        raise RuntimeError(f"adb {' '.join(args)}: {r.stderr!r}")
    return r.stdout


def say(text):
    """Keterangan layar: ditempel di samping video sesudah rekaman (bukan potongan)."""
    now = time.time() - start
    captions.append([round(now, 1), text])
    note(text)


def note(text):
    log.append(f"{time.time() - start:6.1f}s {text}")
    print(log[-1], flush=True)


def size():
    w, h = re.findall(r"(\d+)x(\d+)", adb("shell", "wm", "size").decode())[-1]
    return int(w), int(h)


def nodes():
    for _ in range(4):
        adb("shell", "uiautomator", "dump", "--compressed", "/sdcard/u.xml", check=False)
        raw = adb("exec-out", "cat", "/sdcard/u.xml", check=False)
        try:
            found = [n.attrib for n in ET.fromstring(raw).iter("node")]
        except ET.ParseError:
            time.sleep(0.5)
            continue
        busy = [n for n in found if "isn't responding" in n.get("text", "")]
        if busy:
            wait = [n for n in found if n.get("text", "").lower() == "wait"]
            if wait:
                tap(wait[0])
                continue
        return found
    return []


def center(n):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", n["bounds"]))
    return (x1 + x2) // 2, (y1 + y2) // 2


def tap(n):
    x, y = center(n)
    adb("shell", "input", "tap", str(x), str(y))


def match(n, text, exact):
    t = n.get("text", "").strip().lower()
    return t == text.lower() if exact else text.lower() in t


def swipe(up=True):
    w, h = size_
    a, b = (int(h * 0.75), int(h * 0.35)) if up else (int(h * 0.3), int(h * 0.85))
    adb("shell", "input", "swipe", str(w // 2), str(a), str(w // 2), str(b), "300")
    time.sleep(0.4)


def top():
    for _ in range(3):
        w, h = size_
        adb("shell", "input", "swipe", str(w // 2), str(int(h * 0.3)), str(w // 2), str(int(h * 0.9)), "120")
    time.sleep(0.6)


def find(text, exact=True, timeout=25, scroll=True):
    end, swipes = time.time() + timeout, 0
    while time.time() < end:
        hit = [n for n in nodes() if match(n, text, exact)]
        if hit:
            return hit[0]
        if scroll:
            if swipes < 5:
                swipe(True)
                swipes += 1
            else:
                top()
                swipes = 0
        else:
            time.sleep(0.6)
    raise RuntimeError(f"tidak ditemukan di layar: {text}")


def press(text, **kw):
    tap(find(text, **kw))


def shot(name):
    (OUT / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def hide_keyboard():
    if b"mInputShown=true" in adb("shell", "dumpsys", "input_method", check=False):
        adb("shell", "input", "keyevent", "4")
        time.sleep(0.6)


def type_command(text):
    """Emulator lambat bisa menjatuhkan huruf: ketik per kata, periksa isinya, ulangi bila berbeda."""
    time.sleep(1.5)
    for attempt in range(3):
        for i, word in enumerate(text.split(" ")):
            if i:
                adb("shell", "input", "keyevent", "62")
            adb("shell", "input", "text", word)
            time.sleep(0.15)
        time.sleep(0.8)
        typed = [n.get("text", "") for n in nodes() if n.get("class", "").endswith("EditText")]
        if text in typed:
            return
        note(f"ketikan tidak utuh ({typed}), diulang")
        adb("shell", "input", "keyevent", "123")
        adb("shell", "input", "keyevent", *["67"] * (len(text) + 10))
    raise RuntimeError("perintah tidak bisa diketik utuh")


def flow():
    adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1", check=False)
    say("Noters: agen AI pribadi yang menjaga janji Anda. Layar awal menjelaskan data apa yang dipakai.")
    find("Mulai", timeout=30)
    time.sleep(1.5)
    shot("01-onboarding")
    press("Mulai")
    find("Coba dengan data contoh")
    say("Profil demo berisi data sintetis. Server: Cloudflare Workers dan database Neon.")
    time.sleep(2)
    shot("02-awal")
    press("Karyawan")
    find("Hari ini", timeout=30)
    time.sleep(2)
    shot("03-beranda")

    say("Pesan dari atasan dicatat. Data pribadi disamarkan di HP, lalu model AI mengekstrak janjinya.")
    press("Catat janji")
    find("Menunggu persetujuanmu", timeout=30)
    time.sleep(2)
    say("Hasilnya masih usulan (kuning). Tidak menjadi tugas sebelum pengguna menyetujui.")
    find("Setujui")
    time.sleep(1.5)
    shot("04-usulan")
    press("Setujui")
    time.sleep(1.5)

    press("Tanya", scroll=False)
    say("Perintah bebas berbahasa Indonesia. Model memilih alat; waktu dan data dihitung oleh kode.")
    tap(find("Tulis perintah", exact=False, scroll=False))
    type_command("besok jam 10 jadwalkan rapat evaluasi selama satu jam")
    time.sleep(2)
    hide_keyboard()
    press("Kirim", scroll=False)
    say("Sebelum menulis ke kalender, agen membacakan rencananya dan menunggu persetujuan.")
    find("Setujui", scroll=False, timeout=30)
    time.sleep(1.5)
    shot("05-persetujuan")
    press("Setujui", scroll=False)
    time.sleep(2)
    say("Percakapan memperlihatkan alat yang dipanggil model dan hasil yang dicatat di audit.")
    time.sleep(2)
    shot("06-percakapan")

    press("Beranda", scroll=False)
    say("Membalas email menyangkut orang lain: perlu dua konfirmasi.")
    press("Balas")
    find("Lanjut", scroll=False)
    time.sleep(2)
    press("Lanjut", scroll=False)
    find("Setujui", scroll=False, timeout=30)
    time.sleep(1.5)
    press("Setujui", scroll=False)
    say("Konfirmasi akhir wajib berupa ketukan. Ucapan saja tidak cukup.")
    find("Setujui dan jalankan", scroll=False, timeout=30)
    time.sleep(1.5)
    shot("07-konfirmasi-akhir")
    press("Setujui dan jalankan", scroll=False)
    time.sleep(2)

    press("Beranda", scroll=False)
    top()
    say("Ringkasan hari ini: acara, bentrok, tugas jatuh tempo, dan hari libur Indonesia.")
    press("Ringkasan hari ini")
    find("Tutup", scroll=False, timeout=30)
    time.sleep(2)
    shot("09-ringkasan")
    press("Tutup", scroll=False)
    top()
    press("Janji", scroll=False)
    say("Buku janji dua arah: yang Anda janjikan dan yang dijanjikan kepada Anda.")
    time.sleep(1.5)
    shot("08-buku-janji")

    say("Semua aksi tercatat. Tidak ada yang dijalankan tanpa persetujuan pengguna.")
    time.sleep(2)
    while time.time() - start < 100:  # panduan lomba: minimal 90 detik
        time.sleep(3)


adb("wait-for-device")
adb("install", "-r", "-g", APK)
size_ = size()
adb("shell", "settings", "put", "system", "show_touches", "1", check=False)
adb("shell", "settings", "put", "secure", "spell_checker_enabled", "0", check=False)
adb("shell", "input", "keyevent", "3", check=False)
time.sleep(5)
rec = subprocess.Popen(["adb", "shell", "screenrecord", "--size", "720x1560", "--bit-rate", "6000000", "--time-limit", "180", "/sdcard/demo.mp4"])
time.sleep(1.5)
start = time.time()
error = None
try:
    flow()
except Exception as e:  # tetap simpan rekaman untuk diperiksa
    error = str(e)
    note(f"GAGAL: {error}")
    shot("99-gagal")
    (OUT / "99-gagal.xml").write_bytes(adb("exec-out", "cat", "/sdcard/u.xml", check=False))
finally:
    note("selesai")
    if not error and time.time() - start > 176:
        error = "rekaman melebihi batas 180 detik: ujungnya terpotong"
        note(f"GAGAL: {error}")
    adb("shell", "pkill", "-INT", "screenrecord", check=False)
    rec.wait(timeout=30)
    time.sleep(3)
    adb("pull", "/sdcard/demo.mp4", str(OUT / "mentah.mp4"), check=False)
    (OUT / "keterangan.json").write_text(json.dumps(captions, ensure_ascii=False))
    (OUT / "log.txt").write_text("\n".join(log))
sys.exit(1 if error else 0)
