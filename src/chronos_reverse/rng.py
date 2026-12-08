"""The single source of randomness: every random draw in the package goes through ``rng(seed)``."""

from __future__ import annotations

import numpy as np


def rng(seed: int) -> np.random.Generator:
    """Return a NumPy generator seeded deterministically (PCG64)."""
    if seed < 0:
        raise ValueError("seed must be non-negative")
    return np.random.Generator(np.random.PCG64(seed))
