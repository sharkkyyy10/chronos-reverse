"""Write the negative-control files used by the benchmark (deterministic; run from the repo root).

fixtures/public-domain.txt is typed in from two public-domain texts. The PNG and WAV are drawn
here so that their provenance is plain: a real PNG (zlib-compressed scanlines) and a real
16-bit PCM WAV, with seeded noise.
"""

from __future__ import annotations

import math
import struct
import wave
import zlib
from pathlib import Path

import numpy as np

OUT = Path("fixtures")


def png(path: Path, width: int = 256, height: int = 192) -> None:
    gen = np.random.Generator(np.random.PCG64(1776))
    y, x = np.mgrid[0:height, 0:width].astype(np.float64)
    r = 120 + 100 * np.sin(x / 23.0) * np.cos(y / 31.0)
    g = 90 + 0.5 * x + 40 * np.exp(-((x - 170) ** 2 + (y - 80) ** 2) / 900.0)
    b = 60 + 0.6 * y + 60 * ((x - 70) ** 2 + (y - 120) ** 2 < 1600)
    img = np.stack([r, g, b], axis=-1) + gen.normal(0, 6, size=(height, width, 3))
    pix = np.clip(img, 0, 255).astype(np.uint8)
    raw = b"".join(b"\x00" + pix[row].tobytes() for row in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def wav(path: Path, rate: int = 22050, seconds: float = 1.5) -> None:
    gen = np.random.Generator(np.random.PCG64(1863))
    t = np.arange(int(rate * seconds)) / rate
    env = np.minimum(1.0, t * 20) * np.exp(-t * 1.2)
    tone = sum(
        math.pow(0.6, i) * np.sin(2 * np.pi * f * t) for i, f in enumerate((220.0, 277.18, 329.63, 440.0))
    )
    sig = 0.3 * env * tone + gen.normal(0, 0.01, size=t.size)
    pcm = np.clip(sig * 32767, -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    png(OUT / "synthetic.png")
    wav(OUT / "synthetic.wav")
    print("wrote fixtures/synthetic.png and fixtures/synthetic.wav")
