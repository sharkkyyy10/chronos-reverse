// The signature panel: grow a name into a pattern, then verify a claimed name by running it backwards.
import type { Row } from "./ca";
import { pattern, verify, WIDTH } from "./signature";

const INK = [31, 35, 40];
const ACCENT = [138, 28, 124];
const PAPER = [251, 250, 246];

export function initSignature(): void {
  const section = document.getElementById("signature");
  const form = document.getElementById("sig-form") as HTMLFormElement | null;
  const nameEl = document.getElementById("sig-name") as HTMLInputElement | null;
  const checkEl = document.getElementById("sig-check") as HTMLInputElement | null;
  const verifyBtn = document.getElementById("sig-verify");
  const canvas = document.getElementById("sig-canvas") as HTMLCanvasElement | null;
  const status = document.getElementById("sig-status");
  if (!section || !form || !nameEl || !checkEl || !verifyBtn || !canvas || !status) return;
  section.hidden = false;
  let finalPair: [Row, Row] | null = null;
  let signedName = "";

  const grow = async () => {
    signedName = nameEl.value;
    const rows = await pattern(signedName);
    finalPair = [rows[rows.length - 2] as Row, rows[rows.length - 1] as Row];
    draw(canvas, rows);
    status.dataset.state = "signed";
    status.textContent = `Signature grown for “${signedName}”: ${rows.length} rows of ${WIDTH} cells. The last two rows are the signature.`;
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void grow();
  });
  verifyBtn.addEventListener("click", async () => {
    if (!finalPair) await grow();
    if (!finalPair) return;
    const ok = await verify(finalPair, checkEl.value);
    status.dataset.state = ok ? "verified" : "rejected";
    status.textContent = ok
      ? `Verified: running rule 30 backwards 256 steps lands exactly on the seed of “${checkEl.value}”.`
      : `Does not match: running backwards from the signature of “${signedName}” does not reach the seed of “${checkEl.value}”.`;
  });
  void grow();
}

function draw(canvas: HTMLCanvasElement, rows: Row[]): void {
  canvas.width = WIDTH;
  canvas.height = rows.length;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(WIDTH, rows.length);
  rows.forEach((row, r) => {
    for (let c = 0; c < WIDTH; c++) {
      const col = row[c] ? (r < 2 || r >= rows.length - 2 ? ACCENT : INK) : PAPER;
      const k = 4 * (r * WIDTH + c);
      img.data[k] = col[0] ?? 0;
      img.data[k + 1] = col[1] ?? 0;
      img.data[k + 2] = col[2] ?? 0;
      img.data[k + 3] = 255;
    }
  });
  ctx.putImageData(img, 0, 0);
}
