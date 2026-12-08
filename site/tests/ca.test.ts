import { describe, expect, it } from "vitest";
import vectors from "../public/data/vectors.json";
import {
  applyRule,
  bytesToRows,
  feistelRound,
  feistelTrajectory,
  fromHex,
  type Row,
  rowsToBytes,
  toHex,
  trajectory,
  unstep,
} from "../src/ca";
import type { VectorsDoc } from "../src/data";
import { packWordsLE } from "../src/dl";

const doc = vectors as VectorsDoc;

describe("TypeScript automaton matches the Python vectors", () => {
  for (const v of doc.automata) {
    it(`${v.construction} rules ${v.rules.join(",")} radius ${v.radius} width ${v.width}`, () => {
      const seed = bytesToRows(fromHex(v.seed_hex), v.width);
      const rows =
        v.construction === "second-order"
          ? trajectory([seed[0] as Row, seed[1] as Row], v.rules[0] ?? 0, v.radius, v.steps)
          : feistelTrajectory(seed[0] as Row, v.rules, v.radius, v.steps);
      expect(toHex(rowsToBytes(rows))).toBe(v.output_hex);
    });
  }
});

describe("reversibility", () => {
  it("second-order unstep inverts step", () => {
    const v = doc.automata[0];
    if (!v) throw new Error("no vectors");
    const rows = bytesToRows(fromHex(v.output_hex), v.width);
    let a = rows[rows.length - 2] as Row;
    let b = rows[rows.length - 1] as Row;
    for (let t = rows.length - 3; t >= 0; t--) {
      [a, b] = unstep(a, b, v.rules[0] ?? 0, v.radius);
      expect(toHex(rowsToBytes([a]))).toBe(toHex(rowsToBytes([rows[t] as Row])));
    }
  });

  it("Feistel backward round inverts forward round", () => {
    const row = bytesToRows(fromHex("0123456789abcdef"), 64)[0] as Row;
    const back = feistelRound(feistelRound(row, 110, 1, true), 110, 1, false);
    expect(Array.from(back)).toEqual(Array.from(row));
  });

  it("rule 30 from a single cell", () => {
    const row = new Uint8Array(11);
    row[5] = 1;
    expect(Array.from(applyRule(row, 30, 1)).join("")).toBe("00001110000");
  });

  it("packs seed words little-endian like numpy", () => {
    const row = new Uint8Array(70);
    row[0] = 1;
    row[9] = 1;
    row[69] = 1;
    const w = packWordsLE([row]);
    expect(w.length).toBe(16);
    expect(w[0]).toBe(1);
    expect(w[1]).toBe(2);
    expect(w[8]).toBe(32);
  });
});
