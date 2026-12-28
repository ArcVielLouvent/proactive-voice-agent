#!/usr/bin/env python3
"""Tempel keterangan di samping rekaman (kanvas 1920x1080). Video tidak dipotong dan kecepatannya tetap."""
import json, subprocess, sys, textwrap
from pathlib import Path

out = Path(sys.argv[1])
captions = json.loads((out / "keterangan.json").read_text())
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
# Perekam Android tidak menulis bingkai baru saat layar diam, sehingga video berakhir pada perubahan layar terakhir.
# Gambar terakhir ditahan sampai waktu selesai yang tercatat, agar lamanya sama dengan yang benar-benar terjadi.
# Jam log mulai 1,5 detik sesudah rekaman, jadi semua waktu digeser sebesar itu.
LAG = 1.5
ended = float((out / "log.txt").read_text().strip().splitlines()[-1].split("s")[0]) + LAG
raw = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out / "mentah.mp4")], capture_output=True, text=True).stdout)
hold = max(0.0, min(ended, 179.0) - raw)
captions = [[at + LAG if i else 0, text] for i, (at, text) in enumerate(captions)]
chain = [
    f"[1:v]fps=30,tpad=stop_mode=clone:stop_duration={hold:.2f},scale=-2:1080[hp]",
    "[0:v][hp]overlay=140:0:shortest=1[bg]",
]
last = "[bg]"
draws = [
    f"drawtext=fontfile={BOLD}:text='Noters':fontsize=84:fontcolor=white:x=780:y=150",
    f"drawtext=fontfile={FONT}:text='Video uji otomatis. Satu kali rekam, data sintetis.':fontsize=28:fontcolor=0x9fb0c3:x=780:y=265",
]
for i, (at, text) in enumerate(captions):
    until = captions[i + 1][0] if i + 1 < len(captions) else 999
    # tiap baris digambar sendiri: ffmpeg tertentu menampilkan karakter baris baru sebagai kotak
    for row, line in enumerate(textwrap.wrap(text, 40)):
        file = out / f"teks-{i}-{row}.txt"
        file.write_text(line)
        draws.append(f"drawtext=fontfile={FONT}:textfile={file}:fontsize=44:fontcolor=white:x=780:y={430 + row * 64}:enable='between(t,{at},{until})'")
chain.append(last + ",".join(draws) + "[v]")
subprocess.run([
    "ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x101826:s=1920x1080:r=30", "-i", str(out / "mentah.mp4"),
    "-filter_complex", ";".join(chain), "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", str(out / "Noters-video-uji.mp4"),
], check=True)
for f in out.glob("teks-*.txt"):
    f.unlink()
duration = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out / "Noters-video-uji.mp4")], capture_output=True, text=True).stdout.strip()
print(f"::notice title=video::durasi {duration} detik")
