"""Feistel-network construction over a row split into halves ``(L, R)``.

Round ``t`` maps ``(L, R)`` to ``(R, L XOR F_k(R))`` where ``F_k`` is one CA update with rule
``k = schedule[t % len(schedule)]``. Inversion never needs ``F`` to be invertible:
``(L', R') -> (R' XOR F_k(L'), L')``. A row of width ``n`` (even) holds ``L`` in cells
``0 .. n/2 - 1`` and ``R`` in cells ``n/2 .. n - 1``; the halves are cyclic rows of ``n/2`` cells.
"""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from chronos_reverse.bits import Bits, Words, pack, unpack
from chronos_reverse.eca import apply_rule, check_rule

SEED_ROWS = 1


def half(n: int) -> int:
    if n % 2 or n < 2:
        raise ValueError("Feistel rows need an even width")
    return n // 2


def round_forward(left: Words, right: Words, h: int, rule: int, radius: int) -> tuple[Words, Words]:
    return right, left ^ apply_rule(right, h, rule, radius)


def round_backward(left: Words, right: Words, h: int, rule: int, radius: int) -> tuple[Words, Words]:
    return right ^ apply_rule(left, h, rule, radius), left


def check_schedule(schedule: Sequence[int], radius: int) -> None:
    if not schedule:
        raise ValueError("the rule schedule is empty")
    for r in schedule:
        check_rule(r, radius)


def split(row: Bits) -> tuple[Words, Words]:
    """Unpacked row (or rows) to packed halves."""
    row = np.asarray(row, dtype=np.uint8)
    h = half(row.shape[-1])
    return pack(row[..., :h]), pack(row[..., h:])


def join(left: Words, right: Words, h: int) -> Bits:
    return np.concatenate([unpack(left, h), unpack(right, h)], axis=-1)


def run(row: Bits, schedule: Sequence[int], radius: int, rounds: int, start_round: int = 0) -> Bits:
    """Advance a row ``rounds`` rounds (backwards if negative). Round ``t`` uses ``schedule[t % p]``.

    ``start_round`` is the index of the first round to apply going forward; going backward the first
    round undone is ``start_round - 1``.
    """
    check_schedule(schedule, radius)
    h = half(np.asarray(row).shape[-1])
    left, right = split(row)
    p = len(schedule)
    if rounds >= 0:
        for t in range(start_round, start_round + rounds):
            left, right = round_forward(left, right, h, schedule[t % p], radius)
    else:
        for t in range(start_round - 1, start_round + rounds - 1, -1):
            left, right = round_backward(left, right, h, schedule[t % p], radius)
    return join(left, right, h)


def trajectory(seed: Bits, schedule: Sequence[int], radius: int, rounds: int) -> Bits:
    """The seed row followed by the state after each of ``rounds`` rounds (``rounds + 1`` rows)."""
    seed = np.asarray(seed, dtype=np.uint8)
    if seed.ndim == 2 and seed.shape[0] == 1:
        seed = seed[0]
    if seed.ndim != 1:
        raise ValueError("a Feistel seed is one row")
    if rounds < 0:
        raise ValueError("rounds must be non-negative")
    check_schedule(schedule, radius)
    h = half(seed.size)
    left, right = split(seed)
    out_l = np.empty((rounds + 1, left.shape[-1]), dtype=np.uint64)
    out_r = np.empty_like(out_l)
    out_l[0], out_r[0] = left, right
    p = len(schedule)
    for t in range(rounds):
        left, right = round_forward(left, right, h, schedule[t % p], radius)
        out_l[t + 1], out_r[t + 1] = left, right
    return join(out_l, out_r, h)
