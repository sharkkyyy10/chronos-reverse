"""Cellular-automaton rules of radius 1 (elementary, 0-255) and radius 2 (32-bit tables).

The neighbourhood of cell ``i`` for radius ``r`` is ``x[i-r] .. x[i+r]`` read as a binary number
with ``x[i-r]`` as the most significant bit; the rule's output for that neighbourhood is bit
``index`` of the rule number (Wolfram's convention for radius 1).
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np
import numpy.typing as npt

from chronos_reverse.bits import ONES, ZERO, Bits, Words, shift_down, shift_up, top_mask

RADII = (1, 2)


def table_size(radius: int) -> int:
    """Number of neighbourhoods (truth-table entries) for a rule of this radius."""
    if radius not in RADII:
        raise ValueError(f"radius must be one of {RADII}")
    return 1 << (2 * radius + 1)


def check_rule(rule: int, radius: int) -> None:
    if not 0 <= rule < (1 << table_size(radius)):
        raise ValueError(f"rule {rule} out of range for radius {radius}")


def neighbourhood_index(rows: Bits, radius: int) -> npt.NDArray[np.int64]:
    """Neighbourhood index of every cell of every row (unpacked, cyclic along the last axis)."""
    rows = np.asarray(rows, dtype=np.int64)
    idx = np.zeros(rows.shape, dtype=np.int64)
    for off in range(-radius, radius + 1):
        idx = (idx << 1) | np.roll(rows, -off, axis=-1)
    return idx


def rule_table(rule: int, radius: int) -> Bits:
    """The rule's outputs as a 0/1 array indexed by neighbourhood."""
    check_rule(rule, radius)
    size = table_size(radius)
    return np.array([(rule >> k) & 1 for k in range(size)], dtype=np.uint8)


def apply_naive(rows: Bits, rule: int, radius: int) -> Bits:
    """Reference implementation on unpacked cells: one table lookup per cell."""
    return rule_table(rule, radius)[neighbourhood_index(rows, radius)]


def _shifted(x: Words, n: int, radius: int) -> list[Words]:
    """Neighbour planes ``x[i-r] .. x[i+r]`` (most significant first)."""
    ups = [x]
    for _ in range(radius):
        ups.append(shift_up(ups[-1], n))
    downs = [x]
    for _ in range(radius):
        downs.append(shift_down(downs[-1], n))
    return [*reversed(ups[1:]), x, *downs[1:]]


@lru_cache(maxsize=4096)
def _masks_one(rule: int, radius: int) -> tuple[np.uint64, ...]:
    return tuple(ONES if (rule >> k) & 1 else ZERO for k in range(table_size(radius)))


def rule_masks(rules: npt.ArrayLike, radius: int) -> Words:
    """Per-rule all-ones/all-zero masks, shape ``(table_size, *rules.shape, 1)`` for broadcasting."""
    r = np.asarray(rules, dtype=np.uint64)
    ks = np.arange(table_size(radius), dtype=np.uint64).reshape(-1, *([1] * r.ndim))
    bits = (r[None, ...] >> ks) & np.uint64(1)
    return (bits * ONES)[..., None].astype(np.uint64)


def apply_packed(x: Words, n: int, masks: Words, radius: int) -> Words:
    """Apply rules to packed rows. ``masks`` comes from :func:`rule_masks` and broadcasts with ``x``.

    Bit-sliced: the neighbourhood minterms are built as a binary tree of ANDs and every minterm whose
    rule bit is set is ORed into the result, so all 64 cells of a word update at once.
    """
    planes = _shifted(x, n, radius)
    terms: list[Words] = [np.broadcast_to(ONES, x.shape)]
    for p in planes:  # most significant first: term index grows as (index << 1) | bit
        notp = ~p
        terms = [t for base in terms for t in (base & notp, base & p)]
    out = np.zeros(np.broadcast_shapes(x.shape, masks.shape[1:]), dtype=np.uint64)
    for k, term in enumerate(terms):
        out |= term & masks[k]
    out[..., -1] &= top_mask(n)
    return out


def apply_rule(x: Words, n: int, rule: int, radius: int) -> Words:
    """Apply one rule to packed rows of any leading shape."""
    check_rule(rule, radius)
    masks = np.array(_masks_one(rule, radius), dtype=np.uint64).reshape(-1, *([1] * x.ndim))
    return apply_packed(x, n, masks, radius)
