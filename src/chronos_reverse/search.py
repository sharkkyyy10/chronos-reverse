"""Finding the generator: is this data the output of a short reversible program?

For each candidate width ``N`` the data is read as rows of ``N`` cells and tested against both
constructions and both rule radii:

1. **Read the rule from the data.** In the second-order construction every interior row gives
   ``f(x[t]) = x[t+1] XOR x[t-1]``: the rule's output for each neighbourhood is visible in the data.
   The truth table is read off directly (all 256 radius-1 and all 2**32 radius-2 tables are covered
   without enumerating them); a neighbourhood seen with both outputs proves no rule of that radius
   explains the data. The Feistel form exposes ``F_k(R[t]) = R[t+1] XOR L[t]`` the same way, one table
   per schedule phase. This runs first on the last 64 rows, then on all rows.
2. **Complete and rank.** Table entries for neighbourhoods that never occur are free. Completions are
   enumerated, then ranked on a short backward run (64 steps beyond the first row) by the slope of the
   description length; only the top 16 get the full backward run.
3. **Run backwards** from the first two rows (the data itself is checked in bulk by step 1) until the
   total backward step count reaches ``max_steps``, tracking the state of minimum description length.
   Data longer than ``max_steps`` rows is still checked in full; it just gets no steps beyond its start.
4. **Verify** by running the program forward from that state; it must reproduce the input exactly.

A generator is reported only if verification passes and ``size(.crev) < zlib(data) - 32``. Otherwise
the answer is "no short generator found within the search space", together with the space covered.
"""

from __future__ import annotations

import itertools
import time
from collections.abc import Iterable, Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field

import numpy as np
import numpy.typing as npt

from chronos_reverse import eca, feistel, second_order
from chronos_reverse.bits import Bits, Words, bytes_to_bits, pack, unpack
from chronos_reverse.format import MAX_WIDTH as MAX_PROGRAM_WIDTH
from chronos_reverse.format import Program, expand, header_size, seed_blob
from chronos_reverse.mdl import MARGIN, beats_zlib, dl

MIN_WIDTH = 32
MAX_WIDTH = 4096
SUFFIX_ROWS = 64
RANK_STEPS = 64
TOP_K = 16
MAX_PERIOD = 8
MAX_COMPLETIONS = 256
DEFAULT_MAX_STEPS = 8192
CONSTRUCTIONS = ("second-order", "feistel")
NOT_FOUND = "no short generator found within the search space"


@dataclass(frozen=True)
class Candidate:
    """A verified program for one (width, construction, radius) and its description length."""

    program: Program
    dl_program: int
    depth: int  # backward steps beyond the first data row to reach the seed


@dataclass
class TaskResult:
    width: int
    construction: str
    radius: int
    status: str  # "inconsistent-suffix", "inconsistent", "too-few-rows", "verified", "verify-failed"
    completions: int = 0
    backward_steps: int = 0
    candidate: Candidate | None = None


@dataclass
class SearchReport:
    found: bool
    message: str
    data_bytes: int
    dl_data: int
    margin: int
    widths: list[int]
    constructions: list[str]
    radii: list[int]
    max_steps: int
    best: Candidate | None
    tasks: list[TaskResult] = field(default_factory=list)
    seconds: float = 0.0
    skipped_reason: str | None = None

    @property
    def dl_ratio(self) -> float | None:
        """Best verified program size over zlib size (None if no rule explained the data)."""
        return None if self.best is None else self.best.dl_program / max(1, self.dl_data)

    def search_space(self) -> str:
        w = self.widths
        widths = "none" if not w else (f"{len(w)} widths ({w[0]}..{w[-1]})" if len(w) > 3 else str(w))
        return (
            f"widths {widths}; constructions {', '.join(self.constructions)}; "
            f"rule radius {', '.join(map(str, self.radii))} (every truth table, read from the data); "
            f"Feistel schedules of period <= {MAX_PERIOD}; up to {self.max_steps} backward steps from the "
            "last row (every data row is always checked, even past that limit)"
        )


def candidate_widths(n_bits: int, lo: int = MIN_WIDTH, hi: int = MAX_WIDTH) -> list[int]:
    """Divisors of the bit length in ``[lo, hi]`` (so every power-of-two width in range that divides)."""
    return [w for w in range(lo, min(hi, n_bits) + 1) if n_bits % w == 0]


# ---------------------------------------------------------------------------------------------------
# Step 1: reading truth tables from the data


@dataclass(frozen=True)
class Tables:
    """Per-phase truth tables: ``value`` (0/1) where ``seen``; ``seen`` False means free."""

    value: npt.NDArray[np.uint8]  # (phases, table_size)
    seen: npt.NDArray[np.bool_]


def _read_tables(
    idx: npt.NDArray[np.int64], target: Bits, phase: npt.NDArray[np.int64] | None, p: int, k: int
) -> Tables | None:
    flat = idx if phase is None else phase * k + idx
    flat = flat.ravel()
    t = target.ravel().astype(np.int64)
    counts = np.bincount(flat, minlength=p * k)
    ones = np.bincount(flat, weights=t, minlength=p * k).astype(np.int64)
    if np.any((ones > 0) & (ones < counts)):
        return None
    seen = (counts > 0).reshape(p, k)
    value = (ones > 0).astype(np.uint8).reshape(p, k)
    return Tables(value, seen)


def second_order_tables(rows: Bits, radius: int) -> Tables | None:
    """Truth table implied by ``x[t+1] XOR x[t-1] = f(x[t])``, or None if the rows contradict every rule."""
    if rows.shape[0] < 3:
        return None
    idx = eca.neighbourhood_index(rows[1:-1], radius)
    target = rows[2:] ^ rows[:-2]
    return _read_tables(idx, target, None, 1, eca.table_size(radius))


def feistel_tables(rows: Bits, radius: int, max_period: int = MAX_PERIOD) -> Tables | None:
    """Per-phase tables of the shortest consistent schedule, or None."""
    m, n = rows.shape
    if m < 2 or n % 2:
        return None
    h = n // 2
    left, right = rows[:, :h], rows[:, h:]
    if not np.array_equal(left[1:], right[:-1]):
        return None
    idx = eca.neighbourhood_index(right[:-1], radius)
    target = right[1:] ^ left[:-1]
    k = eca.table_size(radius)
    rounds = np.arange(m - 1, dtype=np.int64)[:, None]
    for p in range(1, min(max_period, m - 1) + 1):
        phase = np.broadcast_to(rounds % p, idx.shape)
        tables = _read_tables(idx, target, phase, p, k)
        if tables is not None:
            return tables
    return None


def tables_for(construction: str, rows: Bits, radius: int) -> Tables | None:
    if construction == "second-order":
        return second_order_tables(rows, radius)
    return feistel_tables(rows, radius)


# ---------------------------------------------------------------------------------------------------
# Step 2: completing free table entries


def _rule_number(bits: Iterable[int]) -> int:
    return sum(int(b) << i for i, b in enumerate(bits))


def _phase_completions(value: npt.NDArray[np.uint8], seen: npt.NDArray[np.bool_], radius: int) -> list[int]:
    free = np.flatnonzero(~seen)
    base = value.copy()
    base[free] = 0
    if free.size == 0:
        return [_rule_number(base)]
    out: list[int] = []
    if radius == 1 or free.size <= 8:
        for combo in itertools.product((0, 1), repeat=int(free.size)):
            t = base.copy()
            t[free] = combo
            out.append(_rule_number(t))
            if len(out) >= MAX_COMPLETIONS:
                break
        return out
    # radius 2 with many free entries: zero fill, one fill and every elementary rule that agrees
    idx = np.arange(eca.table_size(2))
    inner = (idx >> 1) & 7  # radius-1 neighbourhood inside the radius-2 one
    seen_rules: set[int] = set()
    for fill in (0, 1):
        t = base.copy()
        t[free] = fill
        seen_rules.add(_rule_number(t))
    for r1 in range(256):
        t = ((r1 >> inner) & 1).astype(np.uint8)
        if np.array_equal(t[seen], value[seen]):
            seen_rules.add(_rule_number(t))
    return sorted(seen_rules)


def completions(tables: Tables, radius: int) -> list[tuple[int, ...]]:
    """Rule tuples (one rule per phase) consistent with the observed entries, capped."""
    per_phase = [
        _phase_completions(tables.value[i], tables.seen[i], radius) for i in range(tables.value.shape[0])
    ]
    return list(itertools.islice(itertools.product(*per_phase), MAX_COMPLETIONS))


# ---------------------------------------------------------------------------------------------------
# Step 3: running backwards beyond the first row


def _dl_rows(states: Words) -> list[int]:
    """Description length of each candidate's state (seed rows concatenated), as the container stores it."""
    return [len(seed_blob(s)) for s in states]


def backward_dl(
    construction: str,
    first_rows: Bits,
    rules: Sequence[tuple[int, ...]],
    radius: int,
    steps: int,
) -> tuple[npt.NDArray[np.int64], list[Words]]:
    """Run every candidate backwards ``steps`` steps from the data's first state.

    Returns the DL series (candidates x (steps + 1); index 0 is the data's first state) and each
    candidate's final packed state. :func:`state_at_depth` recovers the state at any depth.
    """
    c = len(rules)
    series = np.empty((c, steps + 1), dtype=np.int64)
    if construction == "second-order":
        n = first_rows.shape[1]
        p0 = pack(first_rows[:2])
        cur = np.repeat(p0[0][None, :], c, axis=0)  # x[t]
        nxt = np.repeat(p0[1][None, :], c, axis=0)  # x[t+1]
        masks = eca.rule_masks(np.array([r[0] for r in rules], dtype=np.uint64), radius)
        series[:, 0] = _dl_rows(np.stack([cur, nxt], axis=1))
        for d in range(1, steps + 1):
            cur, nxt = eca.apply_packed(cur, n, masks, radius) ^ nxt, cur
            series[:, d] = _dl_rows(np.stack([cur, nxt], axis=1))
        return series, [np.stack([cur[i], nxt[i]]) for i in range(c)]
    h = feistel.half(first_rows.shape[1])
    left0, right0 = feistel.split(first_rows[0])
    left = np.repeat(left0[None, :], c, axis=0)
    right = np.repeat(right0[None, :], c, axis=0)
    period = len(rules[0])
    phase_masks = [
        eca.rule_masks(np.array([r[ph] for r in rules], dtype=np.uint64), radius) for ph in range(period)
    ]
    series[:, 0] = _dl_rows(pack(feistel.join(left, right, h))[:, None, :])
    for d in range(1, steps + 1):
        masks = phase_masks[(-d) % period]
        left, right = right ^ eca.apply_packed(left, h, masks, radius), left
        series[:, d] = _dl_rows(pack(feistel.join(left, right, h))[:, None, :])
    return series, [pack(feistel.join(left[i : i + 1], right[i : i + 1], h)) for i in range(c)]


def state_at_depth(
    construction: str, first_rows: Bits, rules: tuple[int, ...], radius: int, depth: int
) -> Bits:
    """Unpacked seed rows ``depth`` steps before the data's first state."""
    n = first_rows.shape[1]
    if construction == "second-order":
        p = pack(first_rows[:2])
        a, b = second_order.run(p[0], p[1], n, rules[0], radius, -depth)
        return unpack(np.stack([a, b]), n)
    return feistel.run(first_rows[0], rules, radius, -depth, start_round=0)[None, :]


def _program(
    construction: str, rules: tuple[int, ...], radius: int, rows: Bits, depth: int, seed: Bits
) -> Program:
    m, n = rows.shape
    if construction == "second-order":
        return Program(construction, radius, rules, n, depth + m - 2, m, seed)
    p = len(rules)
    schedule = tuple(rules[(i - depth) % p] for i in range(p))
    return Program(construction, radius, schedule, n, depth + m - 1, m, seed)


def _slope(series: npt.NDArray[np.int64]) -> npt.NDArray[np.float64]:
    if series.shape[1] < 2:
        return np.zeros(series.shape[0])
    x = np.arange(series.shape[1], dtype=np.float64)
    x -= x.mean()
    y = series - series.mean(axis=1, keepdims=True)
    return np.asarray((y * x).sum(axis=1) / (x * x).sum(), dtype=np.float64)


def solve_task(data: bytes, width: int, construction: str, radius: int, max_steps: int) -> TaskResult:
    """Run steps 1-4 for one (width, construction, radius)."""
    rows = bytes_to_bits(data).reshape(-1, width)
    m = rows.shape[0]
    res = TaskResult(width, construction, radius, "inconsistent")
    seed_rows = second_order.SEED_ROWS if construction == "second-order" else feistel.SEED_ROWS
    if m < seed_rows + 1 or (construction == "feistel" and width % 2):
        res.status = "too-few-rows" if m < seed_rows + 1 else "inconsistent"
        return res
    if m > SUFFIX_ROWS and tables_for(construction, rows[-SUFFIX_ROWS:], radius) is None:
        res.status = "inconsistent-suffix"
        return res
    tables = tables_for(construction, rows, radius)
    if tables is None:
        return res
    rules = completions(tables, radius)
    res.completions = len(rules)
    pre = max(0, max_steps - (m - seed_rows))
    rank_steps = min(RANK_STEPS, pre)
    if len(rules) > TOP_K:
        series, _ = backward_dl(construction, rows, rules, radius, rank_steps)
        order = sorted(
            range(len(rules)), key=lambda i: (_slope(series[i : i + 1])[0], int(np.min(series[i])), i)
        )
        rules = [rules[i] for i in order[:TOP_K]]
    series, _ = backward_dl(construction, rows, rules, radius, pre)
    res.backward_steps = pre * len(rules)
    hdr = header_size(len(rules[0]))
    best: Candidate | None = None
    for i, rule in enumerate(rules):
        depth = int(np.argmin(series[i]))  # earliest minimum
        size = hdr + int(series[i, depth])
        if best is not None and size >= best.dl_program:
            continue
        seed = state_at_depth(construction, rows, rule, radius, depth)
        prog = _program(construction, rule, radius, rows, depth, seed)
        if expand(prog) != data:
            res.status = "verify-failed"
            continue
        best = Candidate(prog, prog.size(), depth)
    if best is not None:
        res.status = "verified"
        res.candidate = best
    return res


def _solve(args: tuple[bytes, int, str, int, int]) -> TaskResult:
    return solve_task(*args)


def find(
    data: bytes,
    widths: Sequence[int] | None = None,
    max_steps: int = DEFAULT_MAX_STEPS,
    jobs: int = 1,
    constructions: Sequence[str] = CONSTRUCTIONS,
    radii: Sequence[int] = eca.RADII,
    margin: int = MARGIN,
) -> SearchReport:
    """Search for a short reversible generator of ``data``."""
    t0 = time.perf_counter()
    n_bits = 8 * len(data)
    asked = candidate_widths(n_bits) if widths is None else widths
    ws = sorted({w for w in asked if 0 < w <= min(n_bits, MAX_PROGRAM_WIDTH) and n_bits % w == 0})
    dl_data = dl(data)
    report = SearchReport(
        found=False,
        message=NOT_FOUND,
        data_bytes=len(data),
        dl_data=dl_data,
        margin=margin,
        widths=ws,
        constructions=list(constructions),
        radii=list(radii),
        max_steps=max_steps,
        best=None,
    )
    # The smallest possible container (one rule, an 8-byte zlib stream) cannot win: nothing to search.
    if not beats_zlib(header_size(1) + 8, dl_data, margin):
        report.skipped_reason = "the input is already so short or so regular that zlib leaves no room"
        report.seconds = time.perf_counter() - t0
        return report
    tasks = [(data, w, c, r, max_steps) for w in ws for c in constructions for r in radii]
    if jobs > 1 and len(tasks) > 1:
        with ProcessPoolExecutor(max_workers=jobs) as pool:
            results = list(pool.map(_solve, tasks))
    else:
        results = [_solve(t) for t in tasks]
    report.tasks = results
    verified = [r.candidate for r in results if r.candidate is not None]
    if verified:
        report.best = min(verified, key=lambda c: (c.dl_program, c.program.width, c.depth))
        if beats_zlib(report.best.dl_program, dl_data, margin):
            report.found = True
            report.message = "generator found"
    report.seconds = time.perf_counter() - t0
    return report
