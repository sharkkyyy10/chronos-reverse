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
svg{position:absolute;right:80px;top:120px}
</style></head><body>
<svg width="360" height="400" viewBox="0 0 360 400">${Array.from({ length: 20 }, (_, r) =>
  Array.from({ length: 18 }, (_, c) => {
    const on = ((c * 7 + r * r * 3) ^ (r * 5 + c)) % 3 === 0 && Math.abs(c - 9) <= r / 2 + 1;
    return on
      ? `<rect x="${c * 20}" y="${r * 20}" width="18" height="18" fill="${r < 3 ? "#8A1C7C" : "#1F2328"}"/>`
      : "";
  }).join(""),
).join("")}</svg>
<div class="c"><div class="k">Meaning Budget Lab</div><h1>ChronosReverse</h1>
<p>Is this data secretly a tiny program? Reversible automata, run backwards, recover the seed.</p></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.waitForTimeout(200);
writeFileSync(join(here, "..", "public", "og.png"), await page.screenshot({ type: "png" }));
await browser.close();
console.log("wrote public/og.png");
