"""Fredkin's second-order construction: ``x[t+1] = f(x[t]) XOR x[t-1]``.

Reversible for every rule ``f``: ``x[t-1] = f(x[t]) XOR x[t+1]``. The state is the pair of rows
``(x[t-1], x[t])``. All functions work on packed rows (see :mod:`chronos_reverse.bits`) of any
leading shape, so many rules or seeds can advance together.
"""

from __future__ import annotations

import numpy as np

from chronos_reverse.bits import Bits, Words, pack, unpack
from chronos_reverse.eca import apply_packed, apply_rule, check_rule

SEED_ROWS = 2


def step(prev: Words, cur: Words, n: int, rule: int, radius: int) -> tuple[Words, Words]:
    """One step forward: ``(x[t-1], x[t]) -> (x[t], x[t+1])``."""
    return cur, apply_rule(cur, n, rule, radius) ^ prev


def unstep(cur: Words, nxt: Words, n: int, rule: int, radius: int) -> tuple[Words, Words]:
    """One step backward: ``(x[t], x[t+1]) -> (x[t-1], x[t])``."""
    return apply_rule(cur, n, rule, radius) ^ nxt, cur


def step_masked(prev: Words, cur: Words, n: int, masks: Words, radius: int) -> tuple[Words, Words]:
    """One step forward with a batch of rules given as masks (see :func:`eca.rule_masks`)."""
    return cur, apply_packed(cur, n, masks, radius) ^ prev


def run(prev: Words, cur: Words, n: int, rule: int, radius: int, steps: int) -> tuple[Words, Words]:
    """Advance ``steps`` steps (backwards if ``steps`` is negative)."""
    for _ in range(abs(steps)):
        if steps > 0:
            prev, cur = step(prev, cur, n, rule, radius)
        else:
            prev, cur = unstep(prev, cur, n, rule, radius)
    return prev, cur


def trajectory(seed: Bits, rule: int, radius: int, steps: int) -> Bits:
    """All rows from the seed pair ``seed[0], seed[1]`` through ``steps`` forward steps.

    Returns ``steps + 2`` unpacked rows.
    """
    seed = np.asarray(seed, dtype=np.uint8)
    if seed.ndim != 2 or seed.shape[0] != SEED_ROWS:
        raise ValueError("second-order seed is two rows")
    if steps < 0:
        raise ValueError("steps must be non-negative")
    check_rule(rule, radius)
    n = seed.shape[1]
    out = np.empty((steps + 2, pack(seed[:1]).shape[1]), dtype=np.uint64)
    packed = pack(seed)
    prev, cur = packed[0], packed[1]
    out[0], out[1] = prev, cur
    for t in range(steps):
        prev, cur = step(prev, cur, n, rule, radius)
        out[t + 2] = cur
    return unpack(out, n)
