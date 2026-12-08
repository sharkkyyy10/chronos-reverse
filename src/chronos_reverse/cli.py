"""Command-line interface."""

from __future__ import annotations

import json
from pathlib import Path

import typer

from chronos_reverse import bench as bench_mod

app = typer.Typer(add_completion=False, no_args_is_help=True, help="Is this data secretly a tiny program?")


@app.command()
def bench(
    quick: bool = typer.Option(False, "--quick", help="CI configuration (under 2 minutes)."),
    full: bool = typer.Option(False, "--full", help="Full configuration (local)."),
    out: Path = typer.Option(Path("results/mbb.json"), "--out", help="Where to write the MBB file."),
) -> None:
    """Run the Meaning Budget Benchmark."""
    if quick == full:
        raise typer.BadParameter("pass exactly one of --quick or --full")
    doc = bench_mod.run(quick=quick)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, indent=2) + "\n")
    typer.echo(f"wrote {out}")


@app.command()
def version() -> None:
    """Print the version."""
    from chronos_reverse import __version__

    typer.echo(__version__)
