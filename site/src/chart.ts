// Pareto chart (quality against budget) and results table, drawn from mbb.json.
import type { MbbDoc } from "./data";

const NS = "http://www.w3.org/2000/svg";

const STYLE: Record<
  string,
  {
    label: string;
    color: string;
    dash: string;
    marker: "circle" | "square" | "diamond" | "triangle" | "cross";
  }
> = {
  ours: { label: "ChronosReverse: .crev program", color: "#8A1C7C", dash: "", marker: "circle" },
  "baseline:zlib-9": { label: "zlib, level 9", color: "#1F2328", dash: "2 3", marker: "square" },
  "baseline:bz2-9": { label: "bzip2, level 9", color: "#545B64", dash: "8 4", marker: "triangle" },
  "baseline:lzma-9": { label: "LZMA (xz), preset 9", color: "#6B7079", dash: "1 2", marker: "cross" },
};

export function styleOf(method: string) {
  return STYLE[method] ?? { label: method, color: "#545B64", dash: "4 2", marker: "circle" as const };
}

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function marker(kind: string, x: number, y: number, color: string): SVGElement {
  const s = 4.5;
  if (kind === "square") return svg("rect", { x: x - s, y: y - s, width: 2 * s, height: 2 * s, fill: color });
  if (kind === "diamond")
    return svg("path", {
      d: `M${x} ${y - s - 1}L${x + s + 1} ${y}L${x} ${y + s + 1}L${x - s - 1} ${y}Z`,
      fill: color,
    });
  if (kind === "triangle")
    return svg("path", { d: `M${x} ${y - s - 1}L${x + s + 1} ${y + s}L${x - s - 1} ${y + s}Z`, fill: color });
  if (kind === "cross") {
    return svg("path", {
      d: `M${x - s} ${y - s}L${x + s} ${y + s}M${x - s} ${y + s}L${x + s} ${y - s}`,
      stroke: color,
      "stroke-width": 2,
    });
  }
  return svg("circle", { cx: x, cy: y, r: s, fill: color });
}

export function paretoChart(doc: MbbDoc): SVGSVGElement {
  const W = 760;
  const H = 440;
  const m = { l: 64, r: 16, t: 16, b: 56 };
  const all = doc.runs.flatMap((r) => r.points);
  const budgets = all.length ? all.map((p) => p.budget) : [1, 10];
  const lo = Math.floor(Math.log10(Math.min(...budgets)));
  const hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(...budgets))));
  const x = (b: number) => m.l + ((Math.log10(b) - lo) / (hi - lo)) * (W - m.l - m.r);
  const y = (q: number) => H - m.b - q * (H - m.t - m.b);
  const root = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    class: "chart",
    "aria-labelledby": "chart-title chart-desc",
  });
  const title = svg("title", { id: "chart-title" });
  title.textContent = "Exact recovery rate against stored size, per method";
  const desc = svg("desc", { id: "chart-desc" });
  desc.textContent =
    "Log-scale stored size in bytes on the horizontal axis, share of generated cases reproduced exactly from that many bytes on the vertical axis; one line per method.";
  root.append(title, desc);
  for (let e = lo; e <= hi; e++) {
    const gx = x(10 ** e);
    root.append(svg("line", { x1: gx, x2: gx, y1: m.t, y2: H - m.b, stroke: "#E6E2D8" }));
    const t = svg("text", { x: gx, y: H - m.b + 18, "text-anchor": "middle", class: "tick" });
    t.textContent = e >= 6 ? `${10 ** (e - 6)} MB` : e >= 3 ? `${10 ** (e - 3)} kB` : `${10 ** e} B`;
    root.append(t);
  }
  for (let q = 0; q <= 1.0001; q += 0.2) {
    const gy = y(q);
    root.append(svg("line", { x1: m.l, x2: W - m.r, y1: gy, y2: gy, stroke: "#E6E2D8" }));
    const t = svg("text", { x: m.l - 8, y: gy + 4, "text-anchor": "end", class: "tick" });
    t.textContent = q.toFixed(1);
    root.append(t);
  }
  const xl = svg("text", { x: (m.l + W - m.r) / 2, y: H - 12, "text-anchor": "middle", class: "axis" });
  xl.textContent = "Stored size (bytes, log scale)";
  const yl = svg("text", {
    x: 16,
    y: (m.t + H - m.b) / 2,
    "text-anchor": "middle",
    class: "axis",
    transform: `rotate(-90 16 ${(m.t + H - m.b) / 2})`,
  });
  yl.textContent = "Share of cases reproduced exactly";
  root.append(xl, yl);
  for (const run of doc.runs) {
    const st = styleOf(run.method);
    const g = svg("g", { "data-method": run.method });
    const d = run.points
      .map((p, i) => `${i ? "L" : "M"}${x(p.budget).toFixed(1)} ${y(p.quality).toFixed(1)}`)
      .join("");
    g.append(
      svg("path", { d, fill: "none", stroke: st.color, "stroke-width": 2, "stroke-dasharray": st.dash }),
    );
    for (const p of run.points) {
      g.append(
        svg("line", {
          x1: x(p.budget),
          x2: x(p.budget),
          y1: y(p.ci_low),
          y2: y(p.ci_high),
          stroke: st.color,
          "stroke-width": 1,
        }),
      );
      g.append(marker(st.marker, x(p.budget), y(p.quality), st.color));
    }
    root.append(g);
  }
  return root;
}

export function legend(doc: MbbDoc): HTMLElement {
  const ul = document.createElement("ul");
  ul.className = "legend";
  for (const run of doc.runs) {
    const st = styleOf(run.method);
    const li = document.createElement("li");
    const sw = document.createElementNS(NS, "svg");
    sw.setAttribute("viewBox", "0 0 36 12");
    sw.setAttribute("aria-hidden", "true");
    sw.append(
      svg("line", {
        x1: 0,
        x2: 36,
        y1: 6,
        y2: 6,
        stroke: st.color,
        "stroke-width": 2,
        "stroke-dasharray": st.dash,
      }),
    );
    sw.append(marker(st.marker, 18, 6, st.color));
    li.append(sw, document.createTextNode(` ${st.label}`));
    ul.append(li);
  }
  return ul;
}

export function resultsTable(doc: MbbDoc): HTMLTableElement {
  const t = document.createElement("table");
  t.className = "results";
  const cap = document.createElement("caption");
  cap.textContent = `Share of the ${doc.runs[0]?.points[0]?.n ?? 0} generated cases reproduced exactly from at most this many bytes (95% bootstrap interval)`;
  t.append(cap);
  const head = t.createTHead().insertRow();
  for (const h of ["Budget (bytes)", ...doc.runs.map((r) => styleOf(r.method).label)]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = h;
    head.append(th);
  }
  const body = t.createTBody();
  const budgets = doc.runs[0]?.points.map((p) => p.budget) ?? [];
  budgets.forEach((b) => {
    const r = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = b.toLocaleString("en");
    r.append(th);
    for (const run of doc.runs) {
      const p = run.points.find((pt) => pt.budget === b);
      r.insertCell().textContent = p
        ? `${p.quality.toFixed(3)} (${p.ci_low.toFixed(2)}–${p.ci_high.toFixed(2)})`
        : "–";
    }
  });
  return t;
}
