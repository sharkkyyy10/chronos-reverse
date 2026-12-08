import contextlib
import struct
import zlib

import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from chronos_reverse import format as crev
from chronos_reverse.generate import make_program


@pytest.mark.parametrize(
    ("construction", "rules", "width", "burn"),
    [("second-order", (30,), 256, 0), ("second-order", (110,), 96, 37), ("feistel", (30, 90, 150), 128, 11)],
)
def test_roundtrip(construction: str, rules: tuple[int, ...], width: int, burn: int) -> None:
    prog = make_program(construction, rules, width, 200, 4, burn_in=burn)
    data = crev.expand(prog)
    blob = crev.encode(prog)
    assert len(blob) == prog.size() < 80
    decoded, crc = crev.decode(blob)
    assert crc == zlib.crc32(data)
    assert decoded.rules == prog.rules and decoded.steps == prog.steps and decoded.rows == prog.rows
    assert np.array_equal(decoded.seed, prog.seed)
    assert crev.expand_container(blob) == data


def test_run_rows_matches_full_trajectory() -> None:
    for burn in (0, 1, 2, 50):
        prog = make_program("second-order", (90,), 64, 120, 2, burn_in=burn)
        full = make_program("second-order", (90,), 64, 120, 2)
        assert np.array_equal(crev.run_rows(prog), crev.run_rows(full)[burn:])
    for burn in (0, 1, 7):
        prog = make_program("feistel", (30, 45), 64, 90, 2, burn_in=burn)
        full = make_program("feistel", (30, 45), 64, 90, 2)
        assert np.array_equal(crev.run_rows(prog), crev.run_rows(full)[burn:])


def test_crc_mismatch_detected() -> None:
    blob = bytearray(crev.encode(make_program("second-order", (30,), 64, 50, 1)))
    blob[-1] ^= 0xFF
    with pytest.raises(crev.CrevError, match="CRC"):
        crev.expand_container(bytes(blob))


def test_tampered_rule_detected() -> None:
    blob = bytearray(crev.encode(make_program("second-order", (30,), 64, 50, 1)))
    blob[8] ^= 0x01  # first rule byte
    with pytest.raises(crev.CrevError):
        crev.expand_container(bytes(blob))


@pytest.mark.parametrize(
    "blob",
    [
        b"",
        b"CREV",
        b"NOPE" + bytes(40),
        b"CREV\x09" + bytes(40),
        b"CREV\x01\x07\x01\x01" + bytes(40),
        b"CREV\x01\x01\x01\xff" + bytes(16),
    ],
)
def test_malformed_rejected(blob: bytes) -> None:
    with pytest.raises(crev.CrevError):
        crev.decode(blob)


def _container(width: int, steps: int, rows: int, seed: bytes, rule: int = 30) -> bytes:
    blob = zlib.compress(seed, 9)
    head = struct.pack("<4sBBBBI", b"CREV", 1, 1, 1, 1, rule)
    return head + struct.pack("<HIIH", width, steps, rows, len(blob)) + blob + b"\0\0\0\0"


def test_zip_bomb_seed_rejected() -> None:
    with pytest.raises(crev.CrevError):
        crev.decode(_container(64, 10, 4, bytes(10_000_000)))


def test_excessive_work_rejected() -> None:
    prog, _ = crev.decode(_container(64, 2**31, 4, bytes(16)))
    with pytest.raises(crev.CrevError, match="work"):
        crev.expand(prog)


@given(st.binary(max_size=120))
@settings(max_examples=300, deadline=None)
def test_decoder_never_crashes_unexpectedly(blob: bytes) -> None:
    with contextlib.suppress(crev.CrevError):
        crev.decode(blob)


def test_program_field_bounds() -> None:
    seed = np.zeros((2, 8), dtype=np.uint8)
    with pytest.raises(ValueError):
        crev.Program("second-order", 1, (30,), 8, -1, 1, seed)
    with pytest.raises(ValueError):
        crev.Program("feistel", 1, tuple([30] * 256), 8, 4, 1, np.zeros((1, 8), dtype=np.uint8))
