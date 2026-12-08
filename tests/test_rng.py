import pytest

from chronos_reverse import __version__
from chronos_reverse.rng import rng


def test_version() -> None:
    assert __version__ == "0.1.0"


def test_rng_is_deterministic() -> None:
    assert rng(7).integers(0, 1 << 30) == rng(7).integers(0, 1 << 30)


def test_rng_rejects_negative_seed() -> None:
    with pytest.raises(ValueError):
        rng(-1)
