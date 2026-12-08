// Results text and the negative-controls table, built from the committed result files.
import type { DetailsDoc, MbbDoc } from "./data";

export function summaryText(mbb: MbbDoc, d: DetailsDoc): string {
  const inSpace = Object.entries(d.recovery_by_group).filter(([k]) => !k.startsWith("outside"));
  const outside = Object.entries(d.recovery_by_group).filter(([k]) => k.startsWith("outside"));
  const nIn = inSpace.reduce((s, [, v]) => s + v.n, 0);
  const okIn = inSpace.reduce((s, [, v]) => s + v.exact, 0);
  const nOut = outside.reduce((s, [, v]) => s + v.n, 0);
  const okOut = outside.reduce((s, [, v]) => s + v.exact, 0);
  const zlib = mbb.runs.find((r) => r.method === "baseline:zlib-9");
  const zlibAt1k = zlib?.points.find((p) => p.budget === 1024)?.quality;
  const zlibClause =
    zlibAt1k === undefined ? "" : `; zlib fits ${(100 * zlibAt1k).toFixed(0)}% of cases in 1 kB`;
  return (
    `Of ${d.cases} generated cases, ${okIn} of the ${nIn} inside the search space were reproduced exactly ` +
    `from a program of median ${d.median_program_bytes ?? "–"} bytes (the generating programs: median ` +
    `${d.median_true_program_bytes} bytes). The data itself had a median of ${d.median_data_bytes.toLocaleString("en")} ` +
    `bytes, ${d.median_zlib_bytes.toLocaleString("en")} after zlib and ${d.median_lzma_bytes.toLocaleString("en")} after LZMA` +
    `${zlibClause}. Of the ${nOut} cases from simple rules outside the ` +
    `search space, ${okOut} were recovered. False claims on the ${d.negatives.length} negative controls: ` +
    `${d.false_claims_on_negatives}. A search took a median of ${d.median_seconds_per_find.toFixed(1)} s ` +
    `(at most ${d.max_seconds_per_find.toFixed(1)} s) on one CPU core.`
  );
}

export function negativesTable(d: DetailsDoc): HTMLTableElement {
  const t = document.createElement("table");
  t.className = "results";
  const cap = document.createElement("caption");
  cap.textContent = "Negative controls: every input must report not found";
  t.append(cap);
  const head = t.createTHead().insertRow();
  for (const h of ["Input", "Size (bytes)", "zlib size / size", "Row widths tried", "Verdict"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = h;
    head.append(th);
  }
  const body = t.createTBody();
  for (const n of d.negatives) {
    const r = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = n.input;
    r.append(th);
    r.insertCell().textContent = n.bytes.toLocaleString("en");
    r.insertCell().textContent = n.zlib_ratio.toFixed(3);
    r.insertCell().textContent = String(n.widths_tried);
    r.insertCell().textContent = n.found ? "generator found" : "not found";
  }
  return t;
}
