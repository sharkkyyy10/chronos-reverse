// Render the 1200x630 Open Graph card to public/og.png with the Playwright browser.
// Run with `npm run og`; the PNG is committed as a designed asset.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));
const font = (p) => readFileSync(join(here, "..", "node_modules", p)).toString("base64");
const serif = font("@fontsource/newsreader/files/newsreader-latin-600-normal.woff2");
const mono = font("@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2");

const html = `<!doctype html><html><head><style>
@font-face{font-family:S;src:url(data:font/woff2;base64,${serif})}
@font-face{font-family:M;src:url(data:font/woff2;base64,${mono})}
body{margin:0;width:1200px;height:630px;background:#FBFAF6;color:#1F2328;font-family:M;overflow:hidden;position:relative;
background-image:linear-gradient(#E6E2D8 1px,transparent 1px),linear-gradient(90deg,#E6E2D8 1px,transparent 1px);background-size:40px 40px}
.c{position:absolute;left:88px;top:96px;width:640px}
.k{color:#7A1870;letter-spacing:.12em;text-transform:uppercase;font-size:22px}
h1{font-family:S;font-weight:600;font-size:76px;line-height:1.05;margin:24px 0}
p{font-size:26px;color:#545B64;margin:0;line-height:1.4}
canvas{position:absolute;right:72px;top:95px;width:384px;height:320px;image-rendering:pixelated;border:1px solid #E6E2D8;background:#FBFAF6}
</style></head><body>
<canvas id="ca" width="192" height="160"></canvas>
<div class="c"><div class="k">Meaning Budget Lab</div><h1>ChronosReverse</h1>
<p>Is this data secretly a tiny program? Reversible automata, run backwards, recover the seed.</p></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
const demo = JSON.parse(readFileSync(join(here, "..", "public", "data", "vectors.json"), "utf8")).demo;
await page.evaluate((d) => {
  const w = d.width;
  const bits = [];
  for (const ch of d.seed_hex.match(/../g))
    for (let b = 7; b >= 0; b--) bits.push((parseInt(ch, 16) >> b) & 1);
  let a = bits.slice(0, w),
    c = bits.slice(w, 2 * w);
  const rows = [a, c];
  for (let t = 0; t < d.steps; t++) {
    const n = c.map((_, i) => (d.rule >> ((c[(i - 1 + w) % w] << 2) | (c[i] << 1) | c[(i + 1) % w])) & 1);
    const next = n.map((v, i) => v ^ a[i]);
    a = c;
    c = next;
    rows.push(c);
  }
  const ctx = document.getElementById("ca").getContext("2d");
  rows.forEach((row, r) => {
    row.forEach((v, i) => {
      if (v) {
        ctx.fillStyle = r < 2 ? "#8A1C7C" : "#1F2328";
        ctx.fillRect(i, r, 1, 1);
      }
    });
  });
}, demo);
await page.waitForTimeout(200);
writeFileSync(join(here, "..", "public", "og.png"), await page.screenshot({ type: "png" }));
await browser.close();
console.log("wrote public/og.png");
