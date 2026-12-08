# Deviations from the build plan

Everything below differs from `docs/BUILD_PLAN.md`, with the reason.

## Toolkit and site

- **CSP:** the meta tag omits `frame-ancestors`. Browsers ignore that directive in a `<meta>` tag
  and log a console error, which would fail the required zero-console-errors test.
- **`scripts/deploy.sh` accepts HTTP 202 for asset-upload buckets.** The live Cloudflare API
  answers 202 for every bucket except the last; the verbatim script stopped with "unexpected HTTP
  202" on the first real deploy.
- **`scripts/deploy.sh` SPA smoke check uses `grep … >/dev/null` instead of `grep -q`.** Under
  `set -o pipefail`, `grep -q` exits at the first match, curl then fails writing (exit 23) and the
  check reported a failure on a healthy deployment. Nothing else in the appendix files changed.
- **Performance, measured on the live site:** Largest Contentful Paint 0.21–0.45 s (three desktop
  Chromium loads); initial JavaScript 13 kB gzipped. Recorded in `results/site_perf.json`.
- **MBB validator:** section 12 names `scripts/validate_mbb.py`; the appendix and `check.sh` use
  `scripts/validate_mbb.mjs`. The appendix version is the one shipped.

## Python package

- **Extra module `rng.py`:** the single seeded-randomness helper (`rng(seed)`) the principles require.
- **Extra module `generate.py`:** builds the known-generator test data (tiny seed, optional burn-in)
  shared by the CLI, the tests and the benchmark.
- **Extra script `scripts/make_fixtures.py`:** draws the PNG and WAV negative controls, so their
  provenance is plain. The text control is two public-domain texts typed in.

## Search (section 6)

- **Rules are read from the data, not ranked by enumeration.** In the second-order form every
  interior row gives `f(x[t]) = x[t+1] XOR x[t-1]`, so the rule's truth table is visible: each
  neighbourhood's output is read off, and a single neighbourhood seen with both outputs rejects the
  radius outright. This covers all 2^32 radius-2 tables (the plan's enumeration cannot) and needs
  no DL ranking to identify the rule. The Feistel form exposes `F_k(R[t]) = R[t+1] XOR L[t]` the same
  way, one table per schedule phase (period ≤ 8).
- **Ranking and the top 16 still apply, to the free table entries.** Neighbourhoods that never
  occur in the data leave entries free; those completions are ranked by DL slope over 64 backward
  steps beyond the first row, and only the top 16 get the full run. The suffix check (last 64
  rows) runs first, as the plan says, and rejects most widths before the full data is touched.
- **The data region is checked in bulk.** Running backwards through known rows can only reproduce
  them, so those steps are replaced by one vectorised consistency check; `--max-steps` still counts
  them, and data longer than `--max-steps` rows is checked in full with no steps beyond its start.
- **Widths:** the plan lists "divisors of the length in 32–4096, plus power-of-two widths". A
  width that does not divide the bit length cannot be reproduced exactly, so only divisors are
  searched (the power-of-two divisors are among them).
- **`--jobs` parallelises across (width, construction, radius) tasks**, not across rules, because
  rules are no longer enumerated.
- **Seed DL is measured on the packed uint64 words**, the same bytes the `.crev` container stores,
  so the minimum-DL state tracked during search has exactly the size the container will have.

## Benchmark (section 8)

- **Out-of-space positives:** the full benchmark adds 16 generated cases the search space does
  not contain (first-order rules 30, 90, 110 and 184, and radius-3 second-order rules), so the
  curve shows where recovery stops rather than a trivial 100%.
- **Extra negative control:** rule 30 output with one bit flipped, which shows that recovery is
  exact or nothing.
- **Details file:** `bench` also writes `bench_details.json` beside the MBB file (per-case results
  and the negative controls); the README and site numbers come from it and from `mbb.json`.
- **Python versions:** results were produced on Python 3.14 locally; CI runs 3.12 as the plan's
  workflow specifies.

## Site (sections 9 and 14)

- **The browser search measures DL with fflate's zlib**, not CPython's. Both are level-9 deflate,
  but their outputs can differ by a few bytes, so a program found in the browser can differ in
  size from the CLI's by a few bytes. Verification is byte-exact in both. The browser search
  matches the Python search on every search vector (`site/tests/search.test.ts`).
- **"Try random noise" draws fresh noise each click** (`crypto.getRandomValues`), so it isn't
  seeded; the claim it demonstrates (nothing found) doesn't depend on the draw.
- **The figure's demo program** (rule 150, width 192, 158 steps, seed 7) comes from
  `vectors.json`, so it is the same program the Python tests use.

## Moonshot: proof-of-generation signatures (section 4)

- **Flag:** on by default (`MOONSHOT=1` for the site build and the CLI), because its acceptance
  checks pass: 1,000 random names verify only against their own signature, and the TypeScript
  patterns are byte-identical to Python's (`vectors.json` holds the final rows and a SHA-256 of
  each full pattern). `MOONSHOT=0` hides the panel and the `sign`/`verify` commands.
- **Seed layout:** the plan says "SHA-256 of the name to seed bits"; the seed pair is (zeros,
  SHA-256 bits) over 256 cells, rule 30, 256 steps. Verification needs the last two rows, the
  rule and the name.
