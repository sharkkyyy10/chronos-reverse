// Reversible cellular automata on unpacked rows (one Uint8Array of 0/1 per row), mirroring
// src/chronos_reverse/{eca,second_order,feistel}.py. Rows are cyclic. The neighbourhood of cell i for
// radius r is x[i-r] .. x[i+r] read as a binary number, x[i-r] most significant; the rule's output is
// bit `index` of the rule number. Radius-2 rules are 32-bit tables, so rule bits use `>>>`.

export type Row = Uint8Array;

export function tableSize(radius: number): number {
  if (radius !== 1 && radius !== 2) throw new Error("radius must be 1 or 2");
  return 1 << (2 * radius + 1);
}

export function ruleBit(rule: number, k: number): number {
  return (rule >>> k) & 1;
}

export function neighbourhoodIndex(row: Row, radius: number): Int32Array {
  const n = row.length;
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let idx = 0;
    for (let off = -radius; off <= radius; off++) idx = (idx << 1) | (row[(((i + off) % n) + n) % n] ?? 0);
    out[i] = idx;
  }
  return out;
}

export function applyRule(row: Row, rule: number, radius: number): Row {
  const idx = neighbourhoodIndex(row, radius);
  const out = new Uint8Array(row.length);
  for (let i = 0; i < row.length; i++) out[i] = ruleBit(rule, idx[i] ?? 0);
  return out;
}

export function xor(a: Row, b: Row): Row {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] ?? 0) ^ (b[i] ?? 0);
  return out;
}

/** Second-order step forward: (x[t-1], x[t]) -> (x[t], x[t+1]). */
export function step(prev: Row, cur: Row, rule: number, radius: number): [Row, Row] {
  return [cur, xor(applyRule(cur, rule, radius), prev)];
}

/** Second-order step backward: (x[t], x[t+1]) -> (x[t-1], x[t]). */
export function unstep(cur: Row, next: Row, rule: number, radius: number): [Row, Row] {
  return [xor(applyRule(cur, rule, radius), next), cur];
}

/** The seed pair followed by `steps` forward steps (steps + 2 rows). */
export function trajectory(seed: [Row, Row], rule: number, radius: number, steps: number): Row[] {
  const rows: Row[] = [seed[0], seed[1]];
  let [a, b] = seed;
  for (let t = 0; t < steps; t++) {
    [a, b] = step(a, b, rule, radius);
    rows.push(b);
  }
  return rows;
}

/** One Feistel round on a row holding L (first half) and R (second half). */
export function feistelRound(row: Row, rule: number, radius: number, forward: boolean): Row {
  if (row.length % 2) throw new Error("Feistel rows need an even width");
  const h = row.length / 2;
  const l = row.subarray(0, h);
  const r = row.subarray(h);
  const out = new Uint8Array(row.length);
  if (forward) {
    out.set(r, 0);
    out.set(xor(l, applyRule(r, rule, radius)), h);
  } else {
    out.set(xor(r, applyRule(l, rule, radius)), 0);
    out.set(l, h);
  }
  return out;
}

/** The seed row followed by the state after each of `rounds` rounds; round t uses schedule[t % p]. */
export function feistelTrajectory(seed: Row, schedule: number[], radius: number, rounds: number): Row[] {
  if (seed.length % 2) throw new Error("Feistel rows need an even width");
  if (schedule.length === 0) throw new Error("the rule schedule is empty");
  const rows: Row[] = [seed];
  let row = seed;
  for (let t = 0; t < rounds; t++) {
    row = feistelRound(row, schedule[t % schedule.length] ?? 0, radius, true);
    rows.push(row);
  }
  return rows;
}

/** Rows to bytes, most significant bit first (matches numpy.packbits). */
export function rowsToBytes(rows: Row[]): Uint8Array {
  const n = rows.reduce((s, r) => s + r.length, 0);
  const out = new Uint8Array(Math.ceil(n / 8));
  let k = 0;
  for (const r of rows) {
    for (let i = 0; i < r.length; i++, k++) if (r[i]) out[k >> 3] = (out[k >> 3] ?? 0) | (0x80 >> (k & 7));
  }
  return out;
}

/** Bytes to rows of `width` cells (8 * bytes.length must be a multiple of width). */
export function bytesToRows(bytes: Uint8Array, width: number): Row[] {
  const nBits = bytes.length * 8;
  if (width < 1 || nBits % width) throw new Error(`${nBits} bits do not split into rows of ${width}`);
  const rows: Row[] = [];
  for (let start = 0; start < nBits; start += width) {
    const row = new Uint8Array(width);
    for (let i = 0; i < width; i++) {
      const k = start + i;
      row[i] = ((bytes[k >> 3] ?? 0) >> (7 - (k & 7))) & 1;
    }
    rows.push(row);
  }
  return rows;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 || /[^0-9a-f]/i.test(hex)) throw new Error("invalid hex string");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}
