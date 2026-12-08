"""Programs and the ``.crev`` container.

A program is a construction, its rule(s), a row width, a step count and a seed. Running it
forward and keeping the last ``rows`` rows reproduces the data. The container stores it in a few
dozen bytes, all little-endian::

    magic "CREV" | version u8 | construction u8 | radius u8 | n_rules u8 | rules u32 * n_rules
    | width u16 | steps u32 | rows u32 | seed_len u16 | zlib(seed words) | crc32(output) u32

The seed is stored as the packed uint64 words of its rows (little-endian bytes), compressed with
zlib at level 9. ``steps`` counts forward steps (second-order) or rounds (Feistel) from the seed
to the last row.
"""

from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass

import numpy as np

from chronos_reverse import feistel, second_order
from chronos_reverse.bits import Bits, n_words, pack, rows_to_bytes, unpack
from chronos_reverse.eca import check_rule

MAGIC = b"CREV"
VERSION = 1
CONSTRUCTIONS = {"second-order": 1, "feistel": 2}
_NAMES = {v: k for k, v in CONSTRUCTIONS.items()}
_HEAD = struct.Struct("<4sBBBB")
_MID = struct.Struct("<HIIH")
MAX_WIDTH = 65535
MAX_OUTPUT_BITS = 1 << 34
MAX_WORK = 1 << 32
"""Upper bound on ``steps * width`` (cell updates) a container may ask for, so untrusted input stays cheap."""


class CrevError(ValueError):
    """Malformed container or output that fails its checksum."""


@dataclass(frozen=True)
class Program:
    construction: str
    radius: int
    rules: tuple[int, ...]
    width: int
    steps: int
    rows: int
    seed: Bits  # (seed_rows, width) of 0/1

    def __post_init__(self) -> None:
        if self.construction not in CONSTRUCTIONS:
            raise ValueError(f"unknown construction {self.construction!r}")
        if not self.rules or (self.construction == "second-order" and len(self.rules) != 1):
            raise ValueError("second-order programs have exactly one rule")
        if len(self.rules) > 255:
            raise ValueError("at most 255 rules in a schedule")
        if not 0 <= self.steps <= 0xFFFF_FFFF:
            raise ValueError("steps must be between 0 and 2**32 - 1")
        for r in self.rules:
            check_rule(r, self.radius)
        if not 1 <= self.width <= MAX_WIDTH:
            raise ValueError("width out of range")
        if self.seed.shape != (self.seed_rows, self.width):
            raise ValueError("seed shape does not match construction and width")
        if self.rows < 1 or self.rows > self.steps + self.seed_rows:
            raise ValueError("rows must be between 1 and the trajectory length")
        if self.construction == "feistel":
            feistel.half(self.width)

    @property
    def seed_rows(self) -> int:
        return second_order.SEED_ROWS if self.construction == "second-order" else feistel.SEED_ROWS

    def seed_blob(self) -> bytes:
        return seed_blob(pack(self.seed))

    def size(self) -> int:
        """Exact size of the program's container in bytes: its description length."""
        return header_size(len(self.rules)) + len(self.seed_blob())

    def output_bits(self) -> int:
        return self.rows * self.width


def seed_blob(seed_words: np.ndarray) -> bytes:
    """Compressed seed as stored in the container (and measured during search)."""
    return zlib.compress(np.ascontiguousarray(seed_words, dtype="<u8").tobytes(), 9)


def header_size(n_rules: int) -> int:
    return _HEAD.size + 4 * n_rules + _MID.size + 4


def run_rows(p: Program) -> Bits:
    """Run the program and return its output rows (the last ``rows`` rows of the trajectory).

    Only the output rows are kept in memory; the steps before them advance a packed state.
    """
    if p.output_bits() > MAX_OUTPUT_BITS or p.steps * p.width > MAX_WORK:
        raise CrevError("program asks for more work than this decoder allows")
    lead = p.steps + p.seed_rows - p.rows  # trajectory rows before the first output row
    if p.construction == "second-order":
        rule = p.rules[0]
        if lead == 0:
            return second_order.trajectory(p.seed, rule, p.radius, p.steps)
        packed = pack(p.seed)
        a, b = second_order.run(packed[0], packed[1], p.width, rule, p.radius, lead - 1)
        start = unpack(np.stack([a, b]), p.width)  # rows lead-1 and lead
        return second_order.trajectory(start, rule, p.radius, p.rows - 1)[1:]
    row = feistel.run(p.seed[0], p.rules, p.radius, lead)
    schedule = tuple(p.rules[(lead + i) % len(p.rules)] for i in range(len(p.rules)))
    return feistel.trajectory(row, schedule, p.radius, p.rows - 1)


def expand(p: Program) -> bytes:
    """Run the program and return the bytes it generates."""
    rows = run_rows(p)
    if rows.size % 8:
        raise CrevError("output is not a whole number of bytes")
    return rows_to_bytes(rows)


def encode(p: Program, output: bytes | None = None) -> bytes:
    """Serialise a program. ``output`` (if known) saves running it to compute the checksum."""
    out = expand(p) if output is None else output
    blob = p.seed_blob()
    if len(blob) > 0xFFFF:
        raise ValueError("seed too large for the container")
    return b"".join(
        [
            _HEAD.pack(MAGIC, VERSION, CONSTRUCTIONS[p.construction], p.radius, len(p.rules)),
            struct.pack(f"<{len(p.rules)}I", *p.rules),
            _MID.pack(p.width, p.steps, p.rows, len(blob)),
            blob,
            struct.pack("<I", zlib.crc32(out)),
        ]
    )


def decode(data: bytes) -> tuple[Program, int]:
    """Parse a container into a program and the CRC32 its output must have."""
    try:
        magic, version, cons, radius, n_rules = _HEAD.unpack_from(data, 0)
        if magic != MAGIC:
            raise CrevError("not a .crev file")
        if version != VERSION:
            raise CrevError(f"unsupported .crev version {version}")
        if cons not in _NAMES:
            raise CrevError("unknown construction")
        off = _HEAD.size
        rules = struct.unpack_from(f"<{n_rules}I", data, off)
        off += 4 * n_rules
        width, steps, rows, seed_len = _MID.unpack_from(data, off)
        off += _MID.size
        blob = data[off : off + seed_len]
        off += seed_len
        if len(blob) != seed_len or len(data) != off + 4:
            raise CrevError("truncated or oversized container")
        (crc,) = struct.unpack_from("<I", data, off)
        construction = _NAMES[cons]
        seed_rows = second_order.SEED_ROWS if construction == "second-order" else feistel.SEED_ROWS
        if width < 1:
            raise CrevError("width must be positive")
        expected = seed_rows * n_words(width) * 8
        inflater = zlib.decompressobj()
        raw = inflater.decompress(blob, expected + 1)
        if len(raw) != expected or not inflater.eof or inflater.unconsumed_tail:
            raise CrevError("seed size does not match width")
        words = np.frombuffer(raw, dtype="<u8").astype(np.uint64).reshape(seed_rows, n_words(width))
        seed = unpack(words, width)
        if not np.array_equal(pack(seed), words):
            raise CrevError("seed has bits beyond the row width")
        return Program(construction, radius, tuple(rules), width, steps, rows, seed), crc
    except (struct.error, zlib.error) as e:
        raise CrevError(f"malformed container: {e}") from e
    except ValueError as e:
        if isinstance(e, CrevError):
            raise
        raise CrevError(str(e)) from e


def expand_container(data: bytes) -> bytes:
    """Decode, run and verify a container. Raises :class:`CrevError` if the checksum does not match."""
    p, crc = decode(data)
    out = expand(p)
    if zlib.crc32(out) != crc:
        raise CrevError("CRC mismatch: the output does not match the stored checksum")
    return out
