"""Bit rows: conversion between bytes, unpacked bit arrays and packed uint64 words.

A row of ``n`` cells is packed little-endian into ``ceil(n / 64)`` uint64 words: cell ``i`` lives
in word ``i // 64`` at bit ``i % 64``. Unused high bits of the last word are always zero.
Rows are cyclic: cell ``n - 1`` neighbours cell ``0``.

Bytes map to bits most-significant bit first (``numpy.unpackbits`` order), so a file read as rows
of width ``n`` shows its bits in reading order.
"""

from __future__ import annotations

import numpy as np
import numpy.typing as npt

Bits = npt.NDArray[np.uint8]
Words = npt.NDArray[np.uint64]

ONES = np.uint64(0xFFFF_FFFF_FFFF_FFFF)
ZERO = np.uint64(0)
_ONE = np.uint64(1)
_S63 = np.uint64(63)


def n_words(n: int) -> int:
    """Number of uint64 words needed for a row of ``n`` cells."""
    if n < 1:
        raise ValueError("row width must be positive")
    return (n + 63) // 64


def top_mask(n: int) -> np.uint64:
    """Mask of the valid bits in the last word of an ``n``-cell row."""
    r = n % 64
    return ONES if r == 0 else np.uint64((1 << r) - 1)


def pack(bits: Bits) -> Words:
    """Pack ``(..., n)`` 0/1 cells into ``(..., ceil(n/64))`` uint64 words."""
    bits = np.asarray(bits, dtype=np.uint8)
    n = bits.shape[-1]
    w = n_words(n)
    padded = np.zeros((*bits.shape[:-1], w * 64), dtype=np.uint8)
    padded[..., :n] = bits
    # little-endian bit order inside each byte, little-endian bytes inside each word
    by = np.packbits(padded.reshape(*bits.shape[:-1], w * 8, 8), axis=-1, bitorder="little")
    return by.reshape(*bits.shape[:-1], w * 8).view("<u8").astype(np.uint64)


def unpack(words: Words, n: int) -> Bits:
    """Inverse of :func:`pack`."""
    words = np.ascontiguousarray(words, dtype=np.uint64)
    by = words.astype("<u8").view(np.uint8)
    bits = np.unpackbits(by.reshape(*words.shape[:-1], -1), axis=-1, bitorder="little")
    return bits[..., :n].astype(np.uint8)


def shift_up(x: Words, n: int) -> Words:
    """Cyclic shift so that cell ``i`` of the result holds cell ``i - 1`` of ``x`` (left neighbour)."""
    out = x << _ONE
    out[..., 1:] |= x[..., :-1] >> _S63
    last = n - 1
    out[..., 0] |= (x[..., last // 64] >> np.uint64(last % 64)) & _ONE
    out[..., -1] &= top_mask(n)
    return out


def shift_down(x: Words, n: int) -> Words:
    """Cyclic shift so that cell ``i`` of the result holds cell ``i + 1`` of ``x`` (right neighbour)."""
    out = x >> _ONE
    out[..., :-1] |= (x[..., 1:] & _ONE) << _S63
    last = n - 1
    out[..., last // 64] |= (x[..., 0] & _ONE) << np.uint64(last % 64)
    return out


def bytes_to_bits(data: bytes) -> Bits:
    """Bytes to a flat 0/1 array, most-significant bit first."""
    return np.unpackbits(np.frombuffer(data, dtype=np.uint8))


def bits_to_bytes(bits: Bits) -> bytes:
    """Flat 0/1 array to bytes, most-significant bit first (zero-padded to a whole byte)."""
    return np.packbits(np.asarray(bits, dtype=np.uint8).ravel()).tobytes()


def bytes_to_rows(data: bytes, n: int) -> Bits:
    """Interpret ``data`` as rows of ``n`` cells. ``8 * len(data)`` must be a multiple of ``n``."""
    if n < 1:
        raise ValueError("row width must be positive")
    bits = bytes_to_bits(data)
    if bits.size % n:
        raise ValueError(f"{bits.size} bits do not split into rows of {n}")
    return bits.reshape(-1, n)


def rows_to_bytes(rows: Bits) -> bytes:
    """Rows of cells back to bytes (inverse of :func:`bytes_to_rows`)."""
    return bits_to_bytes(rows)
