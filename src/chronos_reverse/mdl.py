"""Description lengths (minimum description length, MDL).

``DL(x) = len(zlib(x))`` at level 9 is the yardstick throughout: for a state, for the data itself
(the baseline a generator must beat) and for a program's seed. A program's description length is
the exact size of its ``.crev`` container.
"""

from __future__ import annotations

import zlib

MARGIN = 32
"""A program must be at least this many bytes shorter than ``zlib(data)`` to count as found."""


def dl(data: bytes) -> int:
    """Description length of raw bytes: their zlib (level 9) size."""
    return len(zlib.compress(data, 9))


def beats_zlib(dl_program: int, dl_data: int, margin: int = MARGIN) -> bool:
    """The decision rule: a generator is found when ``DL_program < DL(data) - margin``."""
    return dl_program < dl_data - margin
