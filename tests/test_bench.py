import time

from chronos_reverse import bench


def test_quick_bench_under_two_minutes_and_honest() -> None:
    t0 = time.perf_counter()
    results, negs = bench.run_details(quick=True, jobs=2)
    assert time.perf_counter() - t0 < 120
    for r in results:
        if r.case.kind == "in-space":
            assert r.exact, r.case
        else:
            assert not r.found, r.case
    assert negs and not any(n["found"] for n in negs)
    doc = bench.mbb(results, quick=True)
    ours = next(run for run in doc["runs"] if run["method"] == "ours")
    budgets = [p["budget"] for p in ours["points"]]
    assert budgets == sorted(budgets)
    assert all(p["ci_low"] <= p["quality"] <= p["ci_high"] for p in ours["points"])
    details = bench.details_doc(results, negs, quick=True)
    assert details["false_claims_on_negatives"] == 0


def test_bootstrap_ci_is_seeded() -> None:
    import numpy as np

    v = np.array([0, 1, 1, 0, 1, 1, 1, 0], dtype=float)
    assert bench.bootstrap_ci(v, 5) == bench.bootstrap_ci(v, 5)
