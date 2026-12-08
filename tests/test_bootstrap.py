from chronos_reverse import __version__
from chronos_reverse.bench import run
from chronos_reverse.rng import rng


def test_version() -> None:
    assert __version__ == "0.1.0"


def test_rng_is_deterministic() -> None:
    assert rng(7).integers(0, 1 << 30) == rng(7).integers(0, 1 << 30)


def test_bench_quick_schema() -> None:
    doc = run(quick=True)
    assert doc["protocol"] == "chronos-reverse"
    assert any(r["method"].startswith("baseline:") for r in doc["runs"])
