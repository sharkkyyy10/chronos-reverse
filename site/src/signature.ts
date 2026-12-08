// Proof-of-generation signatures, mirroring src/chronos_reverse/signature.py: the SHA-256 of a name
// (UTF-8, most significant bit first) is the second seed row, zeros the first; rule 30 in the
// second-order form runs 256 steps over 256 cells. Verification runs the rule backwards from the last
// two rows and must land exactly on the claimed name's seed.
import { bytesToRows, type Row, trajectory, unstep } from "./ca";

export const WIDTH = 256;
export const RULE = 30;
export const STEPS = 256;

export async function nameSeed(name: string): Promise<[Row, Row]> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)));
  return [new Uint8Array(WIDTH), bytesToRows(digest, WIDTH)[0] as Row];
}

export async function pattern(name: string, rule = RULE, steps = STEPS): Promise<Row[]> {
  return trajectory(await nameSeed(name), rule, 1, steps);
}

export async function verify(
  finalPair: [Row, Row],
  name: string,
  rule = RULE,
  steps = STEPS,
): Promise<boolean> {
  let [a, b] = finalPair;
  for (let t = 0; t < steps; t++) [a, b] = unstep(a, b, rule, 1);
  const [s0, s1] = await nameSeed(name);
  return same(a, s0) && same(b, s1);
}

function same(a: Row, b: Row): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
