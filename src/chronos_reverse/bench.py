"""Meaning Budget Benchmark (MBB) runner.

Bootstrap stage: no generator search exists yet, so "ours" stores data verbatim. The real benchmark
replaces this module in phase P4.
"""

from __future__ import annotations

import lzma
import platform
import sys
import zlib
from typing import Any

import numpy as np

from chronos_reverse import __version__
from chronos_reverse.rng import rng

PROTOCOL = "chronos-reverse"
SEED = 1234


def bootstrap_ci(values: np.ndarray, seed: int, resamples: int = 1000) -> tuple[float, float]:
    """95% percentile bootstrap interval of the mean, seeded."""
    if values.size == 1 or np.all(values == values[0]):
        v = float(values[0])
        return v, v
    gen = rng(seed)
    idx = gen.integers(0, values.size, size=(resamples, values.size))
    lo, hi = np.percentile(values[idx].mean(axis=1), [2.5, 97.5])
    return float(lo), float(hi)


def _curve(sizes: list[int], budgets: list[int], seed: int) -> list[dict[str, Any]]:
    arr = np.asarray(sizes)
    points = []
    for b in budgets:
        ok = (arr <= b).astype(float)
        lo, hi = bootstrap_ci(ok, seed)
        points.append(
            {"budget": b, "quality": float(ok.mean()), "ci_low": lo, "ci_high": hi, "n": len(sizes)}
        )
    return points


def run(quick: bool, seed: int = SEED) -> dict[str, Any]:
    gen = rng(seed)
    inputs = [gen.integers(0, 256, size=1024, dtype=np.uint8).tobytes() for _ in range(4 if quick else 16)]
    budgets = [512, 1024, 2048]
    runs = [
        {"method": "ours", "points": _curve([len(d) for d in inputs], budgets, seed)},
        {
            "method": "baseline:zlib-9",
            "points": _curve([len(zlib.compress(d, 9)) for d in inputs], budgets, seed),
        },
        {"method": "baseline:lzma", "points": _curve([len(lzma.compress(d)) for d in inputs], budgets, seed)},
    ]
    flag = "--quick" if quick else "--full"
    return {
        "mbb_version": 1,
        "protocol": PROTOCOL,
        "protocol_version": __version__,
        "task": "exact_regeneration",
        "quality_metric": "exact_recovery_rate",
        "budget_unit": "bytes",
        "runs": runs,
        "environment": {
            "python": platform.python_version(),
            "platform": f"{sys.platform}-{platform.machine()}",
            "seed": seed,
        },
        "generated_by": f"chronos-reverse bench {flag} --out results/mbb.json",
    }
