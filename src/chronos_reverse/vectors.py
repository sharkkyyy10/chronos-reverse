"""Shared test vectors for the TypeScript port (``site/public/data/vectors.json``)."""

from __future__ import annotations

import hashlib
from typing import Any

from chronos_reverse import feistel, second_order, signature
from chronos_reverse.bits import rows_to_bytes
from chronos_reverse.format import expand
from chronos_reverse.generate import make_program, tiny_seed
from chronos_reverse.rng import rng
from chronos_reverse.search import find

DEMO = {"rule": 150, "width": 192, "steps": 158, "seed": 7}


def _automata() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    gen = rng(99)
    so_cases = [(30, 1, 64), (90, 1, 64), (110, 1, 100), (150, 1, 128), (184, 1, 72)]
    so_cases += [(int(gen.integers(0, 2**32)), 2, 96) for _ in range(3)]
    for i, (rule, radius, width) in enumerate(so_cases):
        seed = (
            gen.integers(0, 2, size=(2, width), dtype="u1") if i % 2 else tiny_seed("second-order", width, i)
        )
        steps = 62
        traj = second_order.trajectory(seed, rule, radius, steps)
        out.append(
            {
                "construction": "second-order",
                "radius": radius,
                "rules": [rule],
                "width": width,
                "steps": steps,
                "seed_hex": rows_to_bytes(seed).hex(),
                "output_hex": rows_to_bytes(traj).hex(),
            }
        )
    for sched, width in (((30,), 64), ((90, 30), 128), ((150, 45, 110), 96)):
        seed = gen.integers(0, 2, size=width, dtype="u1")
        rounds = 63
        traj = feistel.trajectory(seed, sched, 1, rounds)
        out.append(
            {
                "construction": "feistel",
                "radius": 1,
                "rules": list(sched),
                "width": width,
                "steps": rounds,
                "seed_hex": rows_to_bytes(seed[None, :]).hex(),
                "output_hex": rows_to_bytes(traj).hex(),
            }
        )
    return out


def _search() -> list[dict[str, Any]]:
    cases = [
        ("rule 30, width 64", make_program("second-order", (30,), 64, 126, 3)),
        ("rule 150 Feistel, width 64", make_program("feistel", (150,), 64, 127, 4)),
        ("rule 110 with hidden seed", make_program("second-order", (110,), 64, 190, 5, burn_in=64)),
    ]
    out: list[dict[str, Any]] = []
    for name, prog in cases:
        data = expand(prog)
        rep = find(data, max_steps=512)
        best = rep.best
        out.append(
            {
                "name": name,
                "data_hex": data.hex(),
                "found": rep.found,
                "construction": best.program.construction if best else None,
                "width": best.program.width if best else None,
                "zlib_bytes": rep.dl_data,
            }
        )
    noise = rng(5).integers(0, 256, size=2048, dtype="u1").tobytes()
    out.append(
        {
            "name": "noise",
            "data_hex": noise.hex(),
            "found": False,
            "construction": None,
            "width": None,
            "zlib_bytes": find(noise).dl_data,
        }
    )
    return out


def _signatures() -> list[dict[str, Any]]:
    out = []
    for name in ("Ada Lovelace", "sharkkyyy10", "", "Émilie du Châtelet", "東京 🌸", "x" * 300):
        rows = signature.pattern(name)
        out.append(
            {
                "name": name,
                "rule": signature.RULE,
                "steps": signature.STEPS,
                "final_hex": rows_to_bytes(rows[-2:]).hex(),
                "pattern_sha256": hashlib.sha256(rows_to_bytes(rows)).hexdigest(),
            }
        )
    return out


def build() -> dict[str, Any]:
    return {
        "version": 1,
        "generated_by": "chronos-reverse vectors --out site/public/data/vectors.json",
        "automata": _automata(),
        "search": _search(),
        "signatures": _signatures(),
        "demo": {
            **DEMO,
            "seed_hex": rows_to_bytes(tiny_seed("second-order", DEMO["width"], DEMO["seed"])).hex(),
        },
    }
