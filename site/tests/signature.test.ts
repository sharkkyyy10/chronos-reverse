import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import vectors from "../public/data/vectors.json";
import { type Row, rowsToBytes, toHex } from "../src/ca";
import { pattern, verify } from "../src/signature";

describe("signatures match Python byte for byte", () => {
  for (const v of vectors.signatures) {
    it(`name ${JSON.stringify(v.name.slice(0, 20))}`, async () => {
      const rows = await pattern(v.name, v.rule, v.steps);
      expect(toHex(rowsToBytes(rows.slice(-2)))).toBe(v.final_hex);
      expect(createHash("sha256").update(rowsToBytes(rows)).digest("hex")).toBe(v.pattern_sha256);
    });
  }

  it("verifies the right name and rejects others", async () => {
    const rows = await pattern("Ada Lovelace");
    const pair: [Row, Row] = [rows[rows.length - 2] as Row, rows[rows.length - 1] as Row];
    expect(await verify(pair, "Ada Lovelace")).toBe(true);
    expect(await verify(pair, "Ada lovelace")).toBe(false);
    expect(await verify(pair, "")).toBe(false);
  });
});
