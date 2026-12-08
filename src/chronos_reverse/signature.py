"""Proof-of-generation signatures: a name grows into a pattern that runs back to the name.

The name's SHA-256 (UTF-8 bytes, most significant bit first) is the second seed row and zeros are
the first. Rule 30 in the second-order construction runs ``STEPS`` steps over a 256-cell row. The
pattern is every row of that run; the last two rows are the signature. Verification runs the rule
backwards from the last two rows and must land exactly on the claimed name's seed. Anyone can check
this. It proves nothing cryptographic beyond what SHA-256 gives: anyone who knows the name can
produce the same pattern.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence

import numpy as np

from chronos_reverse import second_order
from chronos_reverse.bits import Bits, bytes_to_bits, pack, unpack
from chronos_reverse.eca import apply_rule

WIDTH = 256
RULE = 30
STEPS = 256


def name_seed(name: str) -> Bits:
    """Seed pair for a name: zeros, then the SHA-256 of its UTF-8 bytes."""
    seed = np.zeros((2, WIDTH), dtype=np.uint8)
    seed[1] = bytes_to_bits(hashlib.sha256(name.encode("utf-8")).digest())
    return seed


def pattern(name: str, rule: int = RULE, steps: int = STEPS) -> Bits:
    """All ``steps + 2`` rows grown from the name's seed."""
    return second_order.trajectory(name_seed(name), rule, 1, steps)


def sign_batch(names: Sequence[str], rule: int = RULE, steps: int = STEPS) -> Bits:
    """Final row pairs (the signatures) for many names at once: shape ``(len(names), 2, WIDTH)``."""
    seeds = pack(np.stack([name_seed(n) for n in names]))
    prev, cur = seeds[:, 0], seeds[:, 1]
    for _ in range(steps):
        prev, cur = cur, apply_rule(cur, WIDTH, rule, 1) ^ prev
    return unpack(np.stack([prev, cur], axis=1), WIDTH)


def verify_batch(finals: Bits, names: Sequence[str], rule: int = RULE, steps: int = STEPS) -> list[bool]:
    """Run each final pair backwards ``steps`` steps and compare with the claimed name's seed."""
    p = pack(np.asarray(finals, dtype=np.uint8))
    cur, nxt = p[:, 0], p[:, 1]
    for _ in range(steps):
        cur, nxt = apply_rule(cur, WIDTH, rule, 1) ^ nxt, cur
    want = pack(np.stack([name_seed(n) for n in names]))
    return [
        bool(np.array_equal(cur[i], want[i, 0]) and np.array_equal(nxt[i], want[i, 1]))
        for i in range(len(names))
    ]


def verify(final_pair: Bits, name: str, rule: int = RULE, steps: int = STEPS) -> bool:
    """True if running the rule backwards from ``final_pair`` lands on ``name``'s seed."""
    return verify_batch(np.asarray(final_pair)[None], [name], rule, steps)[0]
