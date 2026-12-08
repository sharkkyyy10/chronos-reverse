// "Try your own file": reads a file locally and searches it in a Web Worker.
import type { SearchResult } from "./search";

export const MAX_FILE_BYTES = 64 * 1024;

type Reply = { type: "progress"; done: number; total: number } | { type: "result"; result: SearchResult };

export function describe(result: SearchResult): string {
  const lines: string[] = [];
  lines.push(result.found ? "Generator found." : "No short generator found in this search space.");
  lines.push(
    `Input ${result.inputBytes.toLocaleString("en")} bytes; zlib ${result.zlibBytes.toLocaleString("en")} bytes.`,
  );
  if (result.best) {
    const b = result.best;
    lines.push(
      `Best verified program: ${b.construction}, rule${b.rules.length > 1 ? "s" : ""} ${b.rules.join(", ")} (radius ${b.radius}), width ${b.width}, ${b.steps} steps, ${b.programBytes} bytes.`,
    );
  }
  lines.push(
    result.widths.length
      ? `Searched: ${result.searchSpace}.`
      : "No row width between 32 and 4,096 divides this file's length in bits, so there was nothing to search.",
  );
  return lines.join(" ");
}

export function initFileTry(input: HTMLInputElement, out: HTMLElement): void {
  let active: Worker | null = null;
  let runId = 0;
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    active?.terminate();
    active = null;
    const run = ++runId;
    out.removeAttribute("aria-busy");
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      out.dataset.state = "too-large";
      out.textContent = `That file is ${file.size.toLocaleString("en")} bytes; the in-browser search takes files up to 64 kB. The command-line tool has no such limit.`;
      return;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      if (run !== runId) return;
      out.dataset.state = "error";
      out.textContent = "The file could not be read.";
      return;
    }
    if (run !== runId) return;
    out.dataset.state = "searching";
    out.setAttribute("aria-busy", "true");
    out.textContent = `Searching ${file.name} (${bytes.length.toLocaleString("en")} bytes)…`;
    const worker = new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" });
    active = worker;
    const finish = () => {
      worker.terminate();
      out.removeAttribute("aria-busy");
      if (active === worker) active = null;
    };
    worker.onmessage = (e: MessageEvent<Reply>) => {
      if (run !== runId) return;
      if (e.data.type === "progress") {
        out.textContent = `Searching ${file.name}: ${e.data.done} of ${e.data.total} candidate layouts checked…`;
        return;
      }
      out.dataset.state = e.data.result.found ? "found" : "not-found";
      out.textContent = describe(e.data.result);
      finish();
    };
    worker.onerror = () => {
      if (run !== runId) return;
      out.dataset.state = "error";
      out.textContent = "The search failed in this browser.";
      finish();
    };
    worker.postMessage({ bytes }, [bytes.buffer]);
  });
}
