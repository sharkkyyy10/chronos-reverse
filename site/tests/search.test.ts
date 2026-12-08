import { describe, expect, it } from "vitest";
import vectors from "../public/data/vectors.json";
import { feistelTrajectory, fromHex, rowsToBytes, trajectory } from "../src/ca";
import { type FoundProgram, find } from "../src/search";

function regenerate(prog: FoundProgram): Uint8Array {
  if (prog.construction === "second-order") {
    const s0 = prog.seed[0];
    const s1 = prog.seed[1];
    if (!s0 || !s1) throw new Error("expected 2 seed rows for second-order program");
    const rows = trajectory([s0, s1], prog.rules[0] ?? 0, prog.radius, prog.steps);
    return rowsToBytes(rows.slice(prog.depth));
  }
  const s0 = prog.seed[0];
  if (!s0) throw new Error("expected 1 seed row for feistel program");
  const rows = feistelTrajectory(s0, prog.rules, prog.radius, prog.steps);
  return rowsToBytes(rows.slice(prog.depth));
}

describe("search", () => {
  it.each(vectors.search)("matches search vector: $name", (entry) => {
    const data = fromHex(entry.data_hex);
    const res = find(data, { maxSteps: 512 });
    expect(res.found).toBe(entry.found);
    if (entry.found) {
      expect(res.message).toBe("generator found");
      expect(res.best).not.toBeNull();
      expect(res.best?.construction).toBe(entry.construction);
      expect(res.best?.width).toBe(entry.width);
    } else {
      expect(res.message).toBe("no short generator found within the search space");
    }
  });

  it("regenerates the input exactly for any found program", () => {
    for (const entry of vectors.search) {
      const data = fromHex(entry.data_hex);
      const res = find(data, { maxSteps: 512 });
      if (res.found) {
        if (!res.best) throw new Error(`expected best program for ${entry.name}`);
        expect(res.best.programBytes).toBeLessThan(res.zlibBytes - 32);
        expect(regenerate(res.best)).toEqual(data);
      }
    }
  });
});
