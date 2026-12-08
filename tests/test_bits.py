import numpy as np
from hypothesis import given, settings
from hypothesis import strategies as st

from chronos_reverse import bits
from chronos_reverse.eca import apply_naive, apply_packed, apply_rule, rule_masks
from chronos_reverse.rng import rng

widths = st.integers(min_value=3, max_value=300)


@given(n=widths, seed=st.integers(0, 2**31))
@settings(max_examples=200, deadline=None)
def test_pack_roundtrip_and_shifts_match_roll(n: int, seed: int) -> None:
    row = rng(seed).integers(0, 2, size=(3, n), dtype=np.uint8)
    packed = bits.pack(row)
    assert packed.shape == (3, bits.n_words(n))
    assert np.array_equal(bits.unpack(packed, n), row)
    assert np.array_equal(bits.unpack(bits.shift_up(packed, n), n), np.roll(row, 1, axis=-1))
    assert np.array_equal(bits.unpack(bits.shift_down(packed, n), n), np.roll(row, -1, axis=-1))
    # unused high bits stay zero
    assert int(packed[..., -1].max() & ~bits.top_mask(n)) == 0


@given(n=widths, seed=st.integers(0, 2**31), rule=st.integers(0, 255))
@settings(max_examples=200, deadline=None)
def test_radius1_packed_matches_naive(n: int, seed: int, rule: int) -> None:
    row = rng(seed).integers(0, 2, size=(2, n), dtype=np.uint8)
    got = bits.unpack(apply_rule(bits.pack(row), n, rule, 1), n)
    assert np.array_equal(got, apply_naive(row, rule, 1))


@given(n=st.integers(5, 300), seed=st.integers(0, 2**31), rule=st.integers(0, 2**32 - 1))
@settings(max_examples=100, deadline=None)
def test_radius2_packed_matches_naive(n: int, seed: int, rule: int) -> None:
    row = rng(seed).integers(0, 2, size=(n,), dtype=np.uint8)
    got = bits.unpack(apply_rule(bits.pack(row), n, rule, 2), n)
    assert np.array_equal(got, apply_naive(row, rule, 2))


def test_rule_batch_matches_single_rules() -> None:
    n = 130
    gen = rng(3)
    rules = np.arange(256)
    rows = gen.integers(0, 2, size=(256, n), dtype=np.uint8)
    out = bits.unpack(apply_packed(bits.pack(rows), n, rule_masks(rules, 1), 1), n)
    for r in (0, 30, 90, 110, 150, 184, 255):
        assert np.array_equal(out[r], apply_naive(rows[r], r, 1))


def test_known_rule_30_row() -> None:
    row = np.zeros(11, dtype=np.uint8)
    row[5] = 1
    assert "".join(map(str, apply_naive(row, 30, 1))) == "00001110000"


def test_bytes_rows_roundtrip() -> None:
    data = bytes(range(64))
    rows = bits.bytes_to_rows(data, 128)
    assert rows.shape == (4, 128)
    assert bits.rows_to_bytes(rows) == data
