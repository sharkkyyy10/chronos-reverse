// "Un-baking the cake": a reversible rule grows a tiny seed into a dense pattern, then the inverse rule
// runs it back down to the seed while a description-length meter drops. On noise the same search
// finds nothing and the meter stays flat.
import { bytesToRows, fromHex, type Row, rowsToBytes, trajectory, unstep } from "./ca";
import { HEADER_BYTES_ONE_RULE, stateDl } from "./dl";
import { motionAllowed } from "./motion";
import { find } from "./search";

const PAPER = "#FBFAF6";
const INK = "#1F2328";
const ACCENT = "#8A1C7C";
const NOISE_INK = "#545B64";

export interface FigureElements {
  canvas: HTMLCanvasElement;
  bar: HTMLElement;
  meter: HTMLMeterElement;
  readout: HTMLElement;
  status: HTMLElement;
  bake: HTMLButtonElement;
  unbake: HTMLButtonElement;
  noise: HTMLButtonElement;
}

export interface Demo {
  rule: number;
  width: number;
  steps: number;
  seed_hex: string;
}

type Mode = "demo" | "noise";

export class UnbakeFigure {
  private rows: Row[];
  private shown = 0;
  private highlight = -1;
  private mode: Mode = "demo";
  private timer = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly seedDl: number;
  private readonly maxDl: number;

  constructor(
    private readonly el: FigureElements,
    private readonly demo: Demo,
  ) {
    const seed = bytesToRows(fromHex(demo.seed_hex), demo.width);
    this.rows = trajectory([seed[0] as Row, seed[1] as Row], demo.rule, 1, demo.steps);
    el.canvas.width = demo.width;
    el.canvas.height = this.rows.length;
    const ctx = el.canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d context unavailable");
    this.ctx = ctx;
    this.seedDl = stateDl(seed);
    this.maxDl = Math.ceil(((2 * Math.ceil(demo.width / 64) * 8 + 11) * 1.1) / 8) * 8;
    el.bake.addEventListener("click", () => this.bake());
    el.unbake.addEventListener("click", () => this.unbake());
    el.noise.addEventListener("click", () => this.noise());
  }

  /** Draw the final baked state without animation (initial view and reduced motion). */
  showBaked(): void {
    this.stop();
    this.loadDemo();
    this.shown = this.rows.length;
    this.draw();
    this.setMeter(this.pairDl(this.shown));
    this.setStatus(
      "baked",
      `Baked: ${this.rows.length} rows from a 2-row seed. Press “Un-bake” to run the rule backwards.`,
    );
  }

  bake(): void {
    this.stop();
    this.loadDemo();
    this.shown = 2;
    this.setStatus("baking", "Baking: running the rule forward from the seed…");
    this.animate(
      () => {
        this.shown = Math.min(this.rows.length, this.shown + 2);
        this.setMeter(this.pairDl(this.shown));
        return this.shown < this.rows.length;
      },
      () =>
        this.setStatus(
          "baked",
          `Baked: ${this.rows.length} rows (${rowsToBytes(this.rows).length.toLocaleString("en")} bytes) from a 2-row seed.`,
        ),
    );
  }

  unbake(): void {
    this.stop();
    if (this.mode !== "demo" || this.shown <= 2) this.showBaked();
    let a = this.rows[this.shown - 2] as Row;
    let b = this.rows[this.shown - 1] as Row;
    this.setStatus("unbaking", "Un-baking: running the inverse rule x[t−1] = f(x[t]) ⊕ x[t+1]…");
    this.animate(
      () => {
        for (let k = 0; k < 2 && this.shown > 2; k++) {
          [a, b] = unstep(a, b, this.demo.rule, 1);
          this.shown -= 1;
          // the inverse really recomputes each earlier row; it must match the row the forward run drew
          if (!sameRow(a, this.rows[this.shown - 2] as Row)) throw new Error("inverse diverged");
        }
        this.highlight = this.shown - 2;
        this.setMeter(stateDl([a, b]));
        return this.shown > 2;
      },
      () => {
        this.highlight = -1;
        const total = rowsToBytes(this.rows).length;
        this.setStatus(
          "seed",
          `Back at the seed: its description length is ${this.seedDl} bytes. A ${HEADER_BYTES_ONE_RULE + this.seedDl}-byte program (rule ${this.demo.rule}, ${this.demo.steps} steps, this seed) regenerates all ${total.toLocaleString("en")} bytes.`,
        );
      },
    );
  }

  noise(): void {
    this.stop();
    this.mode = "noise";
    const n = this.rows.length;
    const cells = new Uint8Array(n * this.demo.width);
    for (let off = 0; off < cells.length; off += 65536)
      crypto.getRandomValues(cells.subarray(off, off + 65536));
    this.rows = Array.from({ length: n }, (_, r) =>
      cells.subarray(r * this.demo.width, (r + 1) * this.demo.width).map((v) => v & 1),
    );
    this.shown = n;
    this.draw();
    this.setStatus("searching", "Searching noise for a generator…");
    // let the status paint before the (short) synchronous search
    this.timer = requestAnimationFrame(() => {
      this.timer = 0;
      const result = find(rowsToBytes(this.rows), { maxSteps: 1024 });
      this.sweepNoise(result.message, result.searchSpace);
    });
  }

  private sweepNoise(message: string, searchSpace: string): void {
    let cursor = this.rows.length;
    this.animate(
      () => {
        cursor = Math.max(2, cursor - 2);
        this.highlight = cursor - 2;
        this.setMeter(this.pairDl(cursor));
        return cursor > 2;
      },
      () => {
        this.highlight = -1;
        this.setStatus(
          "noise",
          `${capitalise(message)}. The meter stayed flat: no state along the way was simpler than the noise itself. Searched ${searchSpace}.`,
        );
      },
    );
  }

  private loadDemo(): void {
    if (this.mode === "demo") return;
    this.mode = "demo";
    const seed = bytesToRows(fromHex(this.demo.seed_hex), this.demo.width);
    this.rows = trajectory([seed[0] as Row, seed[1] as Row], this.demo.rule, 1, this.demo.steps);
  }

  private pairDl(shown: number): number {
    return stateDl([this.rows[shown - 2] as Row, this.rows[shown - 1] as Row]);
  }

  private animate(frame: () => boolean, done: () => void): void {
    if (!motionAllowed()) {
      while (frame()) {
        /* run to the end without drawing intermediate frames */
      }
      this.draw();
      done();
      return;
    }
    const tick = () => {
      const more = frame();
      this.draw();
      if (more) this.timer = requestAnimationFrame(tick);
      else {
        this.timer = 0;
        done();
      }
    };
    this.timer = requestAnimationFrame(tick);
  }

  private stop(): void {
    if (this.timer) cancelAnimationFrame(this.timer);
    this.timer = 0;
    this.highlight = -1;
  }

  private draw(): void {
    const { ctx } = this;
    const w = this.demo.width;
    const img = ctx.createImageData(w, this.rows.length);
    const paper = rgb(PAPER);
    const ink = rgb(this.mode === "noise" ? NOISE_INK : INK);
    const accent = rgb(ACCENT);
    for (let r = 0; r < this.rows.length; r++) {
      const row = this.rows[r] as Row;
      const visible = r < this.shown;
      const hot = r === this.highlight || r === this.highlight + 1 || (this.mode === "demo" && r < 2);
      for (let c = 0; c < w; c++) {
        const on = visible && row[c] === 1;
        const col = on ? (hot ? accent : ink) : paper;
        const k = 4 * (r * w + c);
        img.data[k] = col[0];
        img.data[k + 1] = col[1];
        img.data[k + 2] = col[2];
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  private setMeter(bytes: number): void {
    const pct = Math.min(100, (100 * bytes) / this.maxDl);
    this.el.bar.style.width = `${pct.toFixed(1)}%`;
    this.el.meter.max = this.maxDl;
    this.el.meter.value = bytes;
    this.el.meter.dataset.dl = String(bytes);
    this.el.readout.textContent = `${bytes} bytes`;
  }

  private setStatus(state: string, text: string): void {
    this.el.status.dataset.state = state;
    this.el.status.textContent = text;
  }
}

function sameRow(a: Row, b: Row): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function rgb(hex: string): [number, number, number] {
  const v = Number.parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
