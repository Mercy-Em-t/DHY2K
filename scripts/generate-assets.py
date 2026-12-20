"""Generate deterministic Y2K media assets for dollhouse Y2K (BKL-005 / Doc 11)."""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import zlib
import struct

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FFMPEG = shutil.which("ffmpeg") or r"C:\Music\54CoreHits\ffmpeg.exe"

PRODUCTS = [
    ("starlet-bag", "BAG-001", (255, 228, 242), (255, 79, 179)),
    ("angel-charm-necklace", "ACC-001", (224, 242, 254), (159, 180, 255)),
    ("bubble-platform", "FTW-001", (237, 233, 254), (203, 180, 255)),
    ("cyber-heart-crossbody", "BAG-002", (243, 232, 255), (184, 152, 255)),
    ("butterfly-hair-clip-set", "ACC-002", (255, 228, 242), (255, 126, 198)),
    ("pixel-baby-tee", "APP-001", (207, 250, 254), (142, 232, 248)),
    ("cloud-velour-zip-hoodie", "APP-002", (188, 227, 255), (159, 180, 255)),
    ("tinted-cyber-rimless-shades", "ACC-003", (207, 250, 254), (123, 228, 246)),
    ("tamagotchi-bag-charm", "ACC-004", (255, 228, 242), (255, 79, 179)),
    ("glass-glaze-lip-gloss-trio", "BTY-001", (252, 231, 243), (255, 107, 196)),
    ("holographic-body-glitter-gel", "BTY-002", (237, 233, 254), (203, 180, 255)),
    ("dollhouse-e-gift-card", "GFT-001", (255, 247, 168), (255, 126, 198)),
]

TRACKS = [
    ("01-in-my-bag.mp3", 392.00),
    ("02-vida-digital.mp3", 440.00),
    ("03-internet-angel.mp3", 493.88),
    ("04-2002-baby.mp3", 523.25),
    ("05-dial-up-love.mp3", 349.23),
    ("06-say-my-name-remix.mp3", 587.33),
    ("07-cyber-crush.mp3", 659.25),
    ("08-pixel-heart.mp3", 466.16),
]

SVGS = {
    "ui_tamagotchi.svg": (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140">'
        '<circle cx="60" cy="14" r="9" fill="none" stroke="#222" stroke-width="4"/>'
        '<ellipse cx="60" cy="80" rx="46" ry="52" fill="#ff9ed8" stroke="#222" stroke-width="4"/>'
        '<rect x="34" y="48" width="52" height="36" rx="6" fill="#d9ffe5" stroke="#222" stroke-width="3"/>'
        '<circle cx="42" cy="104" r="6" fill="#8ee8f8" stroke="#222" stroke-width="3"/>'
        '<circle cx="60" cy="110" r="6" fill="#cbb4ff" stroke="#222" stroke-width="3"/>'
        '<circle cx="78" cy="104" r="6" fill="#fff7a8" stroke="#222" stroke-width="3"/>'
        '</svg>'
    ),
    "ui_cd_rom.svg": (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
        '<defs><linearGradient id="cd" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0%" stop-color="#ff9ed8"/><stop offset="50%" stop-color="#cbb4ff"/>'
        '<stop offset="100%" stop-color="#8ee8f8"/></linearGradient></defs>'
        '<circle cx="50" cy="50" r="44" fill="url(#cd)" stroke="#222" stroke-width="4"/>'
        '<circle cx="50" cy="50" r="14" fill="#fff" stroke="#222" stroke-width="3"/>'
        '<circle cx="50" cy="50" r="6" fill="#e5e7eb" stroke="#222" stroke-width="2"/>'
        '</svg>'
    ),
    "ui_butterfly.svg": (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">'
        '<path d="M50 40 C25 10, 5 18, 12 42 C18 62, 42 54, 50 44" fill="#ff7ec6" stroke="#222" stroke-width="3"/>'
        '<path d="M50 40 C75 10, 95 18, 88 42 C82 62, 58 54, 50 44" fill="#8ee8f8" stroke="#222" stroke-width="3"/>'
        '<path d="M50 44 C32 54, 24 72, 40 72 C48 72, 50 58, 50 48" fill="#cbb4ff" stroke="#222" stroke-width="3"/>'
        '<path d="M50 44 C68 54, 76 72, 60 72 C52 72, 50 58, 50 48" fill="#fff7a8" stroke="#222" stroke-width="3"/>'
        '<ellipse cx="50" cy="44" rx="4" ry="18" fill="#222"/>'
        '</svg>'
    ),
    "ui_flip_phone.svg": (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 120">'
        '<rect x="20" y="10" width="50" height="48" rx="10" fill="#bce3ff" stroke="#222" stroke-width="3"/>'
        '<rect x="28" y="18" width="34" height="28" rx="4" fill="#fff" stroke="#222" stroke-width="2"/>'
        '<rect x="18" y="60" width="54" height="48" rx="10" fill="#ff7ec6" stroke="#222" stroke-width="3"/>'
        '<circle cx="34" cy="76" r="4" fill="#fff" stroke="#222" stroke-width="1.5"/>'
        '<circle cx="45" cy="76" r="4" fill="#fff" stroke="#222" stroke-width="1.5"/>'
        '<circle cx="56" cy="76" r="4" fill="#fff" stroke="#222" stroke-width="1.5"/>'
        '</svg>'
    ),
}


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack("!I", len(data)) + chunk_type + data + struct.pack("!I", crc)


def write_y2k_png(path: str, width: int, height: int, bg_rgb: tuple[int, int, int], accent_rgb: tuple[int, int, int]) -> None:
    """Create a crisp pastel Y2K retro grid + Win98 framed PNG with zero external deps."""
    ink = (34, 34, 34)
    white = (255, 255, 255)
    raw = bytearray()
    bar_h = max(24, height // 10)
    margin = max(14, min(width, height) // 18)

    for y in range(height):
        raw.append(0)  # PNG filter type 0
        for x in range(width):
            in_card = margin <= x < width - margin and margin <= y < height - margin
            if not in_card:
                # Retro graph grid background
                if x % 24 == 0 or y % 24 == 0:
                    px = (196, 204, 255)
                else:
                    px = bg_rgb
            else:
                on_border = (
                    x < margin + 3
                    or x >= width - margin - 3
                    or y < margin + 3
                    or y >= height - margin - 3
                )
                if on_border:
                    px = ink
                elif y < margin + bar_h:
                    # Gradient titlebar
                    t = (x - margin) / max(1, (width - 2 * margin))
                    px = tuple(int(accent_rgb[i] * (1 - t) + white[i] * t) for i in range(3))
                elif y < margin + bar_h + 3:
                    px = ink
                else:
                    # Center Y2K sparkle diamond
                    cx, cy = width // 2, margin + bar_h + (height - 2 * margin - bar_h) // 2
                    dx, dy = abs(x - cx), abs(y - cy)
                    r = min(width, height) // 4
                    if (dx / max(1, r)) + (dy / max(1, r)) < 0.75:
                        px = accent_rgb
                    elif (dx / max(1, r)) + (dy / max(1, r)) < 0.85:
                        px = ink
                    elif dx * dx + dy * dy < (r * 0.28) ** 2:
                        px = white
                    else:
                        px = bg_rgb if ((x // 16 + y // 16) % 2 == 0) else white
            raw.extend(px)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)
    compressed = zlib.compress(bytes(raw), level=6)
    png_bytes = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", compressed) + png_chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png_bytes)


def main() -> None:
    os.makedirs(os.path.join(ROOT, "assets", "products"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "assets", "svg"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "assets", "audio"), exist_ok=True)

    # 1. Desktop chrome SVGs
    for name, markup in SVGS.items():
        with open(os.path.join(ROOT, "assets", "svg", name), "w", encoding="utf-8") as f:
            f.write(markup + "\n")

    # 2. OG card PNG (1200x630)
    og_path = os.path.join(ROOT, "assets", "og-y2k-card.png")
    write_y2k_png(og_path, 1200, 630, (255, 228, 242), (255, 79, 179))

    # 3. 12 Product WebPs (400x300) converted via FFmpeg
    with tempfile.TemporaryDirectory() as tmp:
        for slug, _sku, bg, accent in PRODUCTS:
            tmp_png = os.path.join(tmp, f"{slug}.png")
            out_webp = os.path.join(ROOT, "assets", "products", f"{slug}.webp")
            write_y2k_png(tmp_png, 400, 300, bg, accent)
            subprocess.run(
                [FFMPEG, "-y", "-loglevel", "error", "-i", tmp_png, "-quality", "82", out_webp],
                check=True,
            )

    # 4. 8 Playlist MP3 clips (2.5s gentle synth tones)
    for filename, freq in TRACKS:
        out_mp3 = os.path.join(ROOT, "assets", "audio", filename)
        subprocess.run(
            [
                FFMPEG,
                "-y",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                f"sine=frequency={freq}:duration=2.5",
                "-af",
                "volume=0.15,afade=t=in:st=0:d=0.1,afade=t=out:st=2.2:d=0.3",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "64k",
                out_mp3,
            ],
            check=True,
        )

    print(f"Generated {len(PRODUCTS)} product WebPs, 1 OG PNG, {len(SVGS)} SVGs, and {len(TRACKS)} MP3 clips.")


if __name__ == "__main__":
    main()
