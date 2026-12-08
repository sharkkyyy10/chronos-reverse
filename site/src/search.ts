import { zlibSync } from "fflate";
import { bytesToRows, feistelTrajectory, type Row, rowsToBytes, tableSize, trajectory } from "./ca";

export interface FoundProgram {
  construction: "second-order" | "feistel";
  radius: number;
  rules: number[];
  width: number;
  steps: number;
  rows: number;
  depth: number;
  programBytes: number;
  seed: Uint8Array[];
}

export interface SearchResult {
  found: boolean;
  message: string;
  inputBytes: number;
  zlibBytes: number;
  best: FoundProgram | null;
  widths: number[];
  searchSpace: string;
  seconds: number;
}

type Construction = "second-order" | "feistel";

interface Tables {
  phases: number;
  tableSize: number;
  value: Uint8Array;
  seen: Uint8Array;
}

const MIN_WIDTH = 32;
const MAX_WIDTH = 4096;
const SUFFIX_ROWS = 64;
const RANK_STEPS = 64;
const TOP_K = 16;
const MAX_PERIOD = 8;
const MAX_COMPLETIONS = 256;
const DEFAULT_MAX_STEPS = 8192;
const MARGIN = 32;
const DEFAULT_CONSTRUCTIONS: readonly Construction[] = ["second-order", "feistel"];
const DEFAULT_RADII: readonly number[] = [1, 2];
const NOT_FOUND = "no short generator found within the search space";

function dl(bytes: Uint8Array): number {
  return zlibSync(bytes, { level: 9 }).length;
}

function headerSize(nRules: number): number {
  return 4 + 1 + 1 + 1 + 1 + 4 * nRules + 2 + 4 + 4 + 2 + 4;
}

function candidateWidths(nBits: number): number[] {
  const limit = Math.min(MAX_WIDTH, nBits);
  const widths: number[] = [];
  for (let w = MIN_WIDTH; w <= limit; w++) {
    if (nBits % w === 0) widths.push(w);
  }
  return widths;
}

function formatSearchSpace(
  widths: number[],
  constructions: readonly Construction[],
  radii: readonly number[],
  maxSteps: number,
): string {
  const first = widths[0];
  const last = widths[widths.length - 1];
  const wStr =
    widths.length === 0
      ? "none"
      : widths.length > 3 && first !== undefined && last !== undefined
        ? `${widths.length} widths (${first}..${last})`
        : `[${widths.join(", ")}]`;
  return (
    `widths ${wStr}; constructions ${constructions.join(", ")}; ` +
    `rule radius ${radii.join(", ")} (every truth table, read from the data); ` +
    `Feistel schedules of period <= ${MAX_PERIOD}; up to ${maxSteps} backward steps from the ` +
    "last row (every data row is always checked, even past that limit)"
  );
}

function secondOrderTables(rows: Row[], radius: number): Tables | null {
  const m = rows.length;
  if (m < 3) return null;
  const width = rows[0]?.length ?? 0;
  const k = tableSize(radius);
  const seen = new Uint8Array(k);
  const value = new Uint8Array(k);

  for (let t = 1; t < m - 1; t++) {
    const prevRow = rows[t - 1];
    const curRow = rows[t];
    const nextRow = rows[t + 1];
    if (!prevRow || !curRow || !nextRow) return null;

    if (radius === 1) {
      let prev = curRow[width - 1] ?? 0;
      let cur = curRow[0] ?? 0;
      for (let i = 0; i < width; i++) {
        const next: number = curRow[i + 1 === width ? 0 : i + 1] ?? 0;
        const idx = (prev << 2) | (cur << 1) | next;
        const tgt = (nextRow[i] ?? 0) ^ (prevRow[i] ?? 0);
        if (seen[idx] === 0) {
          seen[idx] = 1;
          value[idx] = tgt;
        } else if (value[idx] !== tgt) {
          return null;
        }
        prev = cur;
        cur = next;
      }
    } else {
      let b4 = curRow[width - 2] ?? 0;
      let b3 = curRow[width - 1] ?? 0;
      let b2 = curRow[0] ?? 0;
      let b1 = curRow[1] ?? 0;
      for (let i = 0; i < width; i++) {
        const b0: number = curRow[i + 2 >= width ? i + 2 - width : i + 2] ?? 0;
        const idx = (b4 << 4) | (b3 << 3) | (b2 << 2) | (b1 << 1) | b0;
        const tgt = (nextRow[i] ?? 0) ^ (prevRow[i] ?? 0);
        if (seen[idx] === 0) {
          seen[idx] = 1;
          value[idx] = tgt;
        } else if (value[idx] !== tgt) {
          return null;
        }
        b4 = b3;
        b3 = b2;
        b2 = b1;
        b1 = b0;
      }
    }
  }

  return { phases: 1, tableSize: k, value, seen };
}

function feistelTables(rows: Row[], radius: number): Tables | null {
  const m = rows.length;
  const width = rows[0]?.length ?? 0;
  if (m < 2 || width % 2 !== 0) return null;
  const h = width >> 1;

  for (let t = 0; t < m - 1; t++) {
    const cur = rows[t];
    const nxt = rows[t + 1];
    if (!cur || !nxt) return null;
    for (let i = 0; i < h; i++) {
      if ((nxt[i] ?? 0) !== (cur[h + i] ?? 0)) return null;
    }
  }

  const rounds = m - 1;
  const idxBuf = new Int32Array(rounds * h);
  const tgtBuf = new Uint8Array(rounds * h);

  for (let t = 0; t < rounds; t++) {
    const cur = rows[t];
    const nxt = rows[t + 1];
    if (!cur || !nxt) return null;
    const base = t * h;

    if (radius === 1) {
      let prev = cur[width - 1] ?? 0;
      let mid = cur[h] ?? 0;
      for (let i = 0; i < h; i++) {
        const next = cur[h + (i + 1 === h ? 0 : i + 1)] ?? 0;
        idxBuf[base + i] = (prev << 2) | (mid << 1) | next;
        tgtBuf[base + i] = (nxt[h + i] ?? 0) ^ (cur[i] ?? 0);
        prev = mid;
        mid = next;
      }
    } else {
      let b4 = cur[width - 2] ?? 0;
      let b3 = cur[width - 1] ?? 0;
      let b2 = cur[h] ?? 0;
      let b1 = cur[h + 1] ?? 0;
      for (let i = 0; i < h; i++) {
        const nextOff = i + 2 >= h ? i + 2 - h : i + 2;
        const b0 = cur[h + nextOff] ?? 0;
        idxBuf[base + i] = (b4 << 4) | (b3 << 3) | (b2 << 2) | (b1 << 1) | b0;
        tgtBuf[base + i] = (nxt[h + i] ?? 0) ^ (cur[i] ?? 0);
        b4 = b3;
        b3 = b2;
        b2 = b1;
        b1 = b0;
      }
    }
  }

  const k = tableSize(radius);
  const maxP = Math.min(MAX_PERIOD, rounds);

  for (let p = 1; p <= maxP; p++) {
    const seen = new Uint8Array(p * k);
    const value = new Uint8Array(p * k);
    let ok = true;

    for (let t = 0; t < rounds && ok; t++) {
      const phaseOffset = (t % p) * k;
      const base = t * h;
      for (let i = 0; i < h; i++) {
        const slot = phaseOffset + (idxBuf[base + i] ?? 0);
        const tgt = tgtBuf[base + i] ?? 0;
        if (seen[slot] === 0) {
          seen[slot] = 1;
          value[slot] = tgt;
        } else if (value[slot] !== tgt) {
          ok = false;
          break;
        }
      }
    }

    if (ok) {
      return { phases: p, tableSize: k, value, seen };
    }
  }

  return null;
}

function tablesFor(construction: Construction, rows: Row[], radius: number): Tables | null {
  return construction === "second-order" ? secondOrderTables(rows, radius) : feistelTables(rows, radius);
}

function ruleNumber(bits: Uint8Array): number {
  let r = 0;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) r |= 1 << i;
  }
  return r >>> 0;
}

function phaseCompletions(value: Uint8Array, seen: Uint8Array, radius: number): number[] {
  const k = value.length;
  const free: number[] = [];
  const base = new Uint8Array(k);
  for (let i = 0; i < k; i++) {
    if (seen[i]) {
      base[i] = value[i] ?? 0;
    } else {
      free.push(i);
    }
  }

  if (free.length === 0) {
    return [ruleNumber(base)];
  }

  if (radius === 1 || free.length <= 8) {
    const out: number[] = [];
    const total = 1 << free.length;
    const t = new Uint8Array(k);
    for (let mask = 0; mask < total && out.length < MAX_COMPLETIONS; mask++) {
      t.set(base);
      for (let j = 0; j < free.length; j++) {
        const idx = free[j];
        if (idx !== undefined) {
          t[idx] = (mask >> (free.length - 1 - j)) & 1;
        }
      }
      out.push(ruleNumber(t));
    }
    return out;
  }

  const seenRules = new Set<number>();
  const t = new Uint8Array(k);
  for (const fill of [0, 1]) {
    t.set(base);
    for (const idx of free) t[idx] = fill;
    seenRules.add(ruleNumber(t));
  }

  for (let r1 = 0; r1 < 256; r1++) {
    let agrees = true;
    for (let idx = 0; idx < k; idx++) {
      if (seen[idx]) {
        const inner = (idx >> 1) & 7;
        if (((r1 >>> inner) & 1) !== (value[idx] ?? 0)) {
          agrees = false;
          break;
        }
      }
    }
    if (agrees) {
      let r2 = 0;
      for (let idx = 0; idx < k; idx++) {
        const inner = (idx >> 1) & 7;
        if ((r1 >>> inner) & 1) r2 |= 1 << idx;
      }
      seenRules.add(r2 >>> 0);
    }
  }

  return Array.from(seenRules).sort((a, b) => a - b);
}

function completions(tables: Tables, radius: number): number[][] {
  const k = tables.tableSize;
  const perPhase: number[][] = [];
  for (let ph = 0; ph < tables.phases; ph++) {
    const start = ph * k;
    const vals = tables.value.subarray(start, start + k);
    const seen = tables.seen.subarray(start, start + k);
    const list = phaseCompletions(vals, seen, radius);
    if (list.length === 0) return [];
    perPhase.push(list);
  }

  const result: number[][] = [];
  const current = new Array<number>(tables.phases).fill(0);

  function emit(depth: number): void {
    if (result.length >= MAX_COMPLETIONS) return;
    if (depth === perPhase.length) {
      result.push(current.slice());
      return;
    }
    const choices = perPhase[depth];
    if (!choices) return;
    for (let i = 0; i < choices.length; i++) {
      current[depth] = choices[i] ?? 0;
      emit(depth + 1);
      if (result.length >= MAX_COMPLETIONS) return;
    }
  }

  emit(0);
  return result;
}

function applyRuleXorInto(
  row: Uint8Array,
  other: Uint8Array,
  out: Uint8Array,
  rule: number,
  radius: number,
): void {
  const n = row.length;
  if (radius === 1) {
    let prev = row[n - 1] ?? 0;
    let cur = row[0] ?? 0;
    for (let i = 0; i < n; i++) {
      const next = row[i + 1 === n ? 0 : i + 1] ?? 0;
      const idx = (prev << 2) | (cur << 1) | next;
      out[i] = ((rule >>> idx) & 1) ^ (other[i] ?? 0);
      prev = cur;
      cur = next;
    }
  } else {
    let b4 = row[n - 2] ?? 0;
    let b3 = row[n - 1] ?? 0;
    let b2 = row[0] ?? 0;
    let b1 = row[1] ?? 0;
    for (let i = 0; i < n; i++) {
      const b0 = row[i + 2 >= n ? i + 2 - n : i + 2] ?? 0;
      const idx = (b4 << 4) | (b3 << 3) | (b2 << 2) | (b1 << 1) | b0;
      out[i] = ((rule >>> idx) & 1) ^ (other[i] ?? 0);
      b4 = b3;
      b3 = b2;
      b2 = b1;
      b1 = b0;
    }
  }
}

function packRowInto(row: Uint8Array, width: number, out: Uint8Array, byteOffset: number): void {
  const fullBytes = width >> 3;
  let i = 0;
  for (let j = 0; j < fullBytes; j++) {
    let b = 0;
    if (row[i++]) b |= 1;
    if (row[i++]) b |= 2;
    if (row[i++]) b |= 4;
    if (row[i++]) b |= 8;
    if (row[i++]) b |= 16;
    if (row[i++]) b |= 32;
    if (row[i++]) b |= 64;
    if (row[i++]) b |= 128;
    out[byteOffset + j] = b;
  }
  if (i < width) {
    let b = 0;
    let bit = 1;
    for (; i < width; i++, bit <<= 1) {
      if (row[i]) b |= bit;
    }
    out[byteOffset + fullBytes] = b;
  }
}

function backwardDl(
  construction: Construction,
  rows: Row[],
  rules: number[][],
  radius: number,
  steps: number,
): Int32Array[] {
  const c = rules.length;
  const width = rows[0]?.length ?? 0;
  const rowBytes = Math.ceil(width / 64) * 8;
  const series: Int32Array[] = Array.from({ length: c }, () => new Int32Array(steps + 1));

  if (construction === "second-order") {
    const r0 = rows[0];
    const r1 = rows[1];
    if (!r0 || !r1) return series;

    const seedBuf = new Uint8Array(2 * rowBytes);
    packRowInto(r0, width, seedBuf, 0);
    packRowInto(r1, width, seedBuf, rowBytes);
    const dl0 = dl(seedBuf);

    const cur = new Uint8Array(width);
    const nxt = new Uint8Array(width);
    const tmp = new Uint8Array(width);

    for (let i = 0; i < c; i++) {
      const s = series[i];
      const rule = rules[i]?.[0] ?? 0;
      if (!s) continue;
      s[0] = dl0;
      cur.set(r0);
      nxt.set(r1);

      for (let d = 1; d <= steps; d++) {
        applyRuleXorInto(cur, nxt, tmp, rule, radius);
        nxt.set(cur);
        cur.set(tmp);
        seedBuf.fill(0);
        packRowInto(cur, width, seedBuf, 0);
        packRowInto(nxt, width, seedBuf, rowBytes);
        s[d] = dl(seedBuf);
      }
    }
    return series;
  }

  const r0 = rows[0];
  if (!r0) return series;
  const h = width >> 1;
  const seedBuf = new Uint8Array(rowBytes);
  packRowInto(r0, width, seedBuf, 0);
  const dl0 = dl(seedBuf);

  const left = new Uint8Array(h);
  const right = new Uint8Array(h);
  const tmp = new Uint8Array(h);
  const joined = new Uint8Array(width);

  for (let i = 0; i < c; i++) {
    const s = series[i];
    const ruleTuple = rules[i];
    if (!s || !ruleTuple) continue;
    const p = ruleTuple.length;
    s[0] = dl0;
    left.set(r0.subarray(0, h));
    right.set(r0.subarray(h));

    for (let d = 1; d <= steps; d++) {
      const phase = ((-d % p) + p) % p;
      const rule = ruleTuple[phase] ?? 0;
      applyRuleXorInto(left, right, tmp, rule, radius);
      right.set(left);
      left.set(tmp);
      joined.set(left, 0);
      joined.set(right, h);
      seedBuf.fill(0);
      packRowInto(joined, width, seedBuf, 0);
      s[d] = dl(seedBuf);
    }
  }

  return series;
}

function stateAtDepth(
  construction: Construction,
  rows: Row[],
  rules: number[],
  radius: number,
  depth: number,
): Uint8Array[] {
  const width = rows[0]?.length ?? 0;
  if (construction === "second-order") {
    const r0 = rows[0];
    const r1 = rows[1];
    if (!r0 || !r1) return [];
    const cur = r0.slice();
    const nxt = r1.slice();
    const tmp = new Uint8Array(width);
    const rule = rules[0] ?? 0;
    for (let d = 0; d < depth; d++) {
      applyRuleXorInto(cur, nxt, tmp, rule, radius);
      nxt.set(cur);
      cur.set(tmp);
    }
    return [cur, nxt];
  }

  const r0 = rows[0];
  if (!r0) return [];
  const h = width >> 1;
  const left = r0.subarray(0, h).slice();
  const right = r0.subarray(h).slice();
  const tmp = new Uint8Array(h);
  const p = rules.length;

  for (let d = 1; d <= depth; d++) {
    const phase = ((-d % p) + p) % p;
    const rule = rules[phase] ?? 0;
    applyRuleXorInto(left, right, tmp, rule, radius);
    right.set(left);
    left.set(tmp);
  }

  const seed = new Uint8Array(width);
  seed.set(left, 0);
  seed.set(right, h);
  return [seed];
}

function seriesStats(s: Int32Array): { slope: number; min: number } {
  const len = s.length;
  if (len === 0) return { slope: 0, min: 0 };
  let min = s[0] ?? 0;
  let ySum = 0;
  for (let t = 0; t < len; t++) {
    const v = s[t] ?? 0;
    if (v < min) min = v;
    ySum += v;
  }
  if (len < 2) return { slope: 0, min };

  const xMean = (len - 1) / 2;
  const yMean = ySum / len;
  let num = 0;
  let den = 0;
  for (let t = 0; t < len; t++) {
    const dx = t - xMean;
    const dy = (s[t] ?? 0) - yMean;
    num += dx * dy;
    den += dx * dx;
  }
  return { slope: num / den, min };
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function verifyProgram(prog: FoundProgram, data: Uint8Array): boolean {
  if (prog.construction === "second-order") {
    const s0 = prog.seed[0];
    const s1 = prog.seed[1];
    if (!s0 || !s1) return false;
    const traj = trajectory([s0, s1], prog.rules[0] ?? 0, prog.radius, prog.steps);
    const out = rowsToBytes(traj.slice(prog.depth));
    return bytesEqual(out, data);
  }
  const s0 = prog.seed[0];
  if (!s0) return false;
  const traj = feistelTrajectory(s0, prog.rules, prog.radius, prog.steps);
  const out = rowsToBytes(traj.slice(prog.depth));
  return bytesEqual(out, data);
}

function solveTask(
  data: Uint8Array,
  rows: Row[],
  width: number,
  construction: Construction,
  radius: number,
  maxSteps: number,
): FoundProgram | null {
  const m = rows.length;
  const seedRows = construction === "second-order" ? 2 : 1;
  if (m < seedRows + 1 || (construction === "feistel" && width % 2 !== 0)) {
    return null;
  }

  if (m > SUFFIX_ROWS && tablesFor(construction, rows.slice(m - SUFFIX_ROWS), radius) === null) {
    return null;
  }

  const tables = tablesFor(construction, rows, radius);
  if (tables === null) return null;

  let rules = completions(tables, radius);
  if (rules.length === 0) return null;

  const pre = Math.max(0, maxSteps - (m - seedRows));
  const rankSteps = Math.min(RANK_STEPS, pre);
  let series: Int32Array[] | null = null;

  if (rules.length > TOP_K) {
    const rankSeries = backwardDl(construction, rows, rules, radius, rankSteps);
    const stats = rankSeries.map((s) => seriesStats(s));
    const order = Array.from({ length: rules.length }, (_, i) => i);
    order.sort((a, b) => {
      const sa = stats[a];
      const sb = stats[b];
      if (!sa || !sb) return a - b;
      if (sa.slope !== sb.slope) return sa.slope - sb.slope;
      if (sa.min !== sb.min) return sa.min - sb.min;
      return a - b;
    });
    const topOrder = order.slice(0, TOP_K);
    rules = topOrder.map((i) => rules[i] ?? []);
    if (rankSteps === pre) {
      series = topOrder.map((i) => rankSeries[i] ?? new Int32Array(0));
    }
  }

  if (series === null) {
    series = backwardDl(construction, rows, rules, radius, pre);
  }

  const firstRule = rules[0];
  if (!firstRule) return null;
  const hdr = headerSize(firstRule.length);
  let best: FoundProgram | null = null;

  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    const s = series[i];
    if (!rule || !s || s.length === 0) continue;

    let bestDepth = 0;
    let bestSeedDl = s[0] ?? 0;
    for (let d = 1; d < s.length; d++) {
      const val = s[d] ?? 0;
      if (val < bestSeedDl) {
        bestSeedDl = val;
        bestDepth = d;
      }
    }

    const size = hdr + bestSeedDl;
    if (best !== null && size >= best.programBytes) continue;

    const seed = stateAtDepth(construction, rows, rule, radius, bestDepth);
    const p = rule.length;
    const progRules =
      construction === "second-order"
        ? rule.slice()
        : rule.map((_, idx) => rule[(((idx - bestDepth) % p) + p) % p] ?? 0);
    const steps = construction === "second-order" ? bestDepth + m - 2 : bestDepth + m - 1;

    const candidate: FoundProgram = {
      construction,
      radius,
      rules: progRules,
      width,
      steps,
      rows: m,
      depth: bestDepth,
      programBytes: size,
      seed,
    };

    if (!verifyProgram(candidate, data)) continue;
    best = candidate;
  }

  return best;
}

function isBetterCandidate(a: FoundProgram, b: FoundProgram): boolean {
  if (a.programBytes !== b.programBytes) return a.programBytes < b.programBytes;
  if (a.width !== b.width) return a.width < b.width;
  return a.depth < b.depth;
}

export function find(
  data: Uint8Array,
  opts?: {
    maxSteps?: number;
    radii?: number[];
    constructions?: string[];
    onProgress?: (done: number, total: number) => void;
  },
): SearchResult {
  const t0 = performance.now();
  const maxSteps = opts?.maxSteps ?? DEFAULT_MAX_STEPS;
  const radii = opts?.radii ?? [...DEFAULT_RADII];
  for (const r of radii) {
    if (r !== 1 && r !== 2) throw new Error("radius must be 1 or 2");
  }

  const rawConstructions = opts?.constructions ?? [...DEFAULT_CONSTRUCTIONS];
  const constructions: Construction[] = [];
  for (const c of rawConstructions) {
    if (c === "second-order" || c === "feistel") {
      constructions.push(c);
    } else {
      throw new Error(`unknown construction ${c}`);
    }
  }

  const nBits = 8 * data.length;
  const widths = candidateWidths(nBits);
  const zlibBytes = dl(data);
  const searchSpace = formatSearchSpace(widths, constructions, radii, maxSteps);

  if (28 + 8 >= zlibBytes - MARGIN) {
    return {
      found: false,
      message: NOT_FOUND,
      inputBytes: data.length,
      zlibBytes,
      best: null,
      widths,
      searchSpace,
      seconds: (performance.now() - t0) / 1000,
    };
  }

  const total = widths.length * constructions.length * radii.length;
  let done = 0;
  let best: FoundProgram | null = null;

  for (const width of widths) {
    const rows = bytesToRows(data, width);
    for (const construction of constructions) {
      for (const radius of radii) {
        const candidate = solveTask(data, rows, width, construction, radius, maxSteps);
        if (candidate !== null && (best === null || isBetterCandidate(candidate, best))) {
          best = candidate;
        }
        done++;
        opts?.onProgress?.(done, total);
      }
    }
  }

  const found = best !== null && best.programBytes < zlibBytes - MARGIN;
  return {
    found,
    message: found ? "generator found" : NOT_FOUND,
    inputBytes: data.length,
    zlibBytes,
    best,
    widths,
    searchSpace,
    seconds: (performance.now() - t0) / 1000,
  };
}
