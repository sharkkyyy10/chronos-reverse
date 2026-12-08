// Description length of a state exactly as the .crev container stores a seed: each row packed into
// ceil(width / 64) little-endian uint64 words (cell 8j + b is bit b of byte j), rows concatenated,
// then zlib at level 9.
import { zlibSync } from "fflate";
import type { Row } from "./ca";

export const HEADER_BYTES_ONE_RULE = 28;

export function packWordsLE(rows: Row[]): Uint8Array {
  const w = rows[0]?.length ?? 0;
  const per = Math.ceil(w / 64) * 8;
  const out = new Uint8Array(per * rows.length);
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i]) out[r * per + (i >> 3)] = (out[r * per + (i >> 3)] ?? 0) | (1 << (i & 7));
    }
  });
  return out;
}

export function stateDl(rows: Row[]): number {
  return zlibSync(packWordsLE(rows), { level: 9 }).length;
}

export function dl(bytes: Uint8Array): number {
  return zlibSync(bytes, { level: 9 }).length;
}
