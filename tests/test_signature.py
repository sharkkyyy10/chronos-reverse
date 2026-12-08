import string
from pathlib import Path

import numpy as np
from typer.testing import CliRunner

from chronos_reverse import signature
from chronos_reverse.cli import app
from chronos_reverse.rng import rng


def _names(n: int, seed: int) -> list[str]:
    gen = rng(seed)
    alphabet = list(string.ascii_letters + string.digits + " -'éøß東")
    return ["".join(gen.choice(alphabet, size=int(gen.integers(1, 30)))) + f"#{i}" for i in range(n)]


def test_verify_accepts_right_name_and_rejects_others_for_1000_names() -> None:
    names = _names(1000, 1)
    finals = signature.sign_batch(names)
    assert all(signature.verify_batch(finals, names))
    others = names[1:] + names[:1]
    assert not any(signature.verify_batch(finals, others))


def test_batch_matches_single_pattern() -> None:
    finals = signature.sign_batch(["Ada Lovelace"])
    assert np.array_equal(finals[0], signature.pattern("Ada Lovelace")[-2:])
    assert signature.verify(finals[0], "Ada Lovelace")
    assert not signature.verify(finals[0], "Ada Lovelace ")


def test_patterns_differ() -> None:
    a, b = signature.pattern("alice"), signature.pattern("bob")
    assert a.shape == (signature.STEPS + 2, signature.WIDTH)
    assert (a[-1] != b[-1]).mean() > 0.3


def test_cli_sign_and_verify(tmp_path: Path) -> None:
    runner = CliRunner()
    f = tmp_path / "sig.bin"
    assert runner.invoke(app, ["sign", "Ada Lovelace", "--out", str(f)]).exit_code == 0
    assert f.stat().st_size == 64
    ok = runner.invoke(app, ["verify", str(f), "Ada Lovelace"])
    assert ok.exit_code == 0 and "verified" in ok.output
    bad = runner.invoke(app, ["verify", str(f), "Grace Hopper"])
    assert bad.exit_code == 1
