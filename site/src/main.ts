import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/600.css";
import "@fontsource/newsreader/400-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./styles.css";
import { legend, paretoChart, resultsTable } from "./chart";
import { type DetailsDoc, loadJson, type MbbDoc, type VectorsDoc } from "./data";
import { UnbakeFigure } from "./figure";
import { initFileTry } from "./filetry";
import { initMotion } from "./motion";
import { negativesTable, summaryText } from "./summary";

const motion = initMotion();

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
}

async function main(): Promise<void> {
  const [vectors, mbb, details] = await Promise.all([
    loadJson<VectorsDoc>("/data/vectors.json"),
    loadJson<MbbDoc>("/data/mbb.json"),
    loadJson<DetailsDoc>("/data/bench_details.json"),
  ]);
  const fig = new UnbakeFigure(
    {
      canvas: byId("fig-canvas"),
      bar: byId("dl-bar"),
      meter: byId("dl-meter"),
      readout: byId("dl-readout"),
      status: byId("fig-status"),
      bake: byId("fig-bake"),
      unbake: byId("fig-unbake"),
      noise: byId("fig-noise"),
    },
    vectors.demo,
  );
  if (motion) fig.bake();
  else fig.showBaked();

  initFileTry(byId("file-input"), byId("file-result"));
  byId("chart-root").append(paretoChart(mbb), legend(mbb));
  byId("table-root").append(resultsTable(mbb));
  byId("negatives-root").append(negativesTable(details));
  byId("results-summary").textContent = summaryText(mbb, details);
  if (__MOONSHOT__) {
    const { initSignature } = await import("./signature-ui");
    initSignature();
  }
}

main().catch((e: unknown) => {
  const s = document.getElementById("fig-status");
  if (s) s.textContent = `Could not load the data files: ${String(e)}`;
});
