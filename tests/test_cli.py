import json
from pathlib import Path

from typer.testing import CliRunner

from chronos_reverse.cli import app

runner = CliRunner()


def test_generate_find_expand_roundtrip(tmp_path: Path) -> None:
    data = tmp_path / "data.bin"
    found = tmp_path / "found.crev"
    restored = tmp_path / "restored.bin"
    r = runner.invoke(
        app,
        [
            "generate",
            "--rule",
            "30",
            "--construction",
            "second-order",
            "--width",
            "256",
            "--steps",
            "512",
            "--seed-random",
            "7",
            "--out",
            str(data),
        ],
    )
    assert r.exit_code == 0, r.output
    r = runner.invoke(app, ["find", str(data), "--max-steps", "600", "--jobs", "2", "--out", str(found)])
    assert r.exit_code == 0, r.output
    assert "generator found" in r.output
    assert found.stat().st_size < 64
    r = runner.invoke(app, ["expand", str(found), "--out", str(restored)])
    assert r.exit_code == 0, r.output
    assert restored.read_bytes() == data.read_bytes()


def test_find_json_on_random(tmp_path: Path) -> None:
    f = tmp_path / "noise.bin"
    f.write_bytes(bytes((i * 7919 + 13) % 251 for i in range(4096)))
    r = runner.invoke(app, ["find", str(f), "--json"])
    assert r.exit_code == 0, r.output
    d = json.loads(r.output)
    assert d["found"] is False
    assert d["message"] == "no short generator found within the search space"
    assert "random" not in r.output.lower()


def test_expand_rejects_corrupt(tmp_path: Path) -> None:
    f = tmp_path / "bad.crev"
    f.write_bytes(b"CREV\x01garbage")
    r = runner.invoke(app, ["expand", str(f), "--out", str(tmp_path / "x")])
    assert r.exit_code == 1


def test_generate_rejects_bad_rule(tmp_path: Path) -> None:
    r = runner.invoke(app, ["generate", "--rule", "300", "--out", str(tmp_path / "x")])
    assert r.exit_code != 0
