import numpy as np
import pytest

from chronos_reverse import eca
from chronos_reverse.bits import bytes_to_rows
from chronos_reverse.format import expand
from chronos_reverse.generate import make_program
from chronos_reverse.mdl import dl
from chronos_reverse.rng import rng
from chronos_reverse.search import (
    NOT_FOUND,
    candidate_widths,
    feistel_tables,
    find,
    second_order_tables,
)

RULES = (30, 90, 110, 150, 184)
WIDTHS = (64, 128, 256, 512, 1024)
CASES = [(RULES[i % 5], WIDTHS[(i * 3) % 5], 100 + i) for i in range(20)]


def _observed_agree(data: bytes, width: int, found_rule: int, true_rule: int) -> bool:
    """The found rule matches the true rule on every neighbourhood that occurs in the data."""
    rows = bytes_to_rows(data, width)
    idx = np.unique(eca.neighbourhood_index(rows[1:-1], 1))
    return all(((found_rule >> k) & 1) == ((true_rule >> k) & 1) for k in idx)


@pytest.mark.parametrize(("rule", "width", "seed"), CASES)
def test_recovers_generated_second_order(rule: int, width: int, seed: int) -> None:
    steps = 240
    prog = make_program("second-order", (rule,), width, steps, seed)
    data = expand(prog)
    report = find(data, max_steps=steps + 64, radii=(1,))
    assert report.found, (rule, width, report.dl_data)
    best = report.best
    assert best is not None
    assert expand(best.program) == data
    assert best.program.width == width
    assert best.dl_program <= prog.size()
    assert _observed_agree(data, width, best.program.rules[0], rule)


def test_recovers_hidden_seed_after_burn_in() -> None:
    prog = make_program("second-order", (30,), 128, 400, 3, burn_in=150)
    data = expand(prog)
    report = find(data, max_steps=600)
    assert report.found and report.best is not None
    assert report.best.depth >= 140  # the seed lies before the first data row
    assert report.best.dl_program <= prog.size()
    assert expand(report.best.program) == data


def test_recovers_feistel_schedule() -> None:
    prog = make_program("feistel", (30, 90), 256, 300, 11)
    data = expand(prog)
    report = find(data, max_steps=400, radii=(1,))
    assert report.found and report.best is not None
    assert report.best.program.construction == "feistel"
    assert expand(report.best.program) == data


def test_radius2_rule_read_from_data() -> None:
    rule = 0x9A3C_55E1
    prog = make_program("second-order", (rule,), 128, 300, 5, radius=2)
    data = expand(prog)
    report = find(data, max_steps=400, radii=(2,), constructions=("second-order",))
    assert report.found and report.best is not None
    assert expand(report.best.program) == data


def test_tables_reject_contradictions() -> None:
    rows = rng(0).integers(0, 2, size=(50, 64), dtype=np.uint8)
    assert second_order_tables(rows, 1) is None
    assert feistel_tables(rows, 1) is None


def test_never_claims_a_generator_for_random_data() -> None:
    gen = rng(2024)
    claims = 0
    for _ in range(500):
        size = int(gen.integers(8, 4097))
        data = gen.integers(0, 256, size=size, dtype=np.uint8).tobytes()
        report = find(data, max_steps=512)
        claims += report.found
        assert report.message == NOT_FOUND
    assert claims == 0


def test_structured_but_not_ca_is_not_claimed() -> None:
    data = (b"the quick brown fox jumps over the lazy dog. " * 200)[:8192]
    report = find(data, max_steps=256)
    assert not report.found
    assert dl(data) < len(data)


def test_candidate_widths() -> None:
    assert candidate_widths(8 * 32768) == [32, 64, 128, 256, 512, 1024, 2048, 4096]
    ws = candidate_widths(8 * 1000)
    assert all(8000 % w == 0 and 32 <= w <= 4096 for w in ws)
    assert candidate_widths(16) == []


def test_explicit_widths_respected() -> None:
    data = bytes(range(256)) * 32
    assert find(data, widths=[]).widths == []
    assert find(data, widths=[65536 * 2]).widths == []
    assert candidate_widths(0) == []
