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
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      out.dataset.state = "too-large";
      out.textContent = `That file is ${file.size.toLocaleString("en")} bytes; the in-browser search takes files up to 64 kB. The command-line tool has no such limit.`;
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    out.dataset.state = "searching";
    out.textContent = `Searching ${file.name} (${bytes.length.toLocaleString("en")} bytes)…`;
    const worker = new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<Reply>) => {
      if (e.data.type === "progress") {
        out.textContent = `Searching ${file.name}: ${e.data.done} of ${e.data.total} candidate layouts checked…`;
        return;
      }
      out.dataset.state = e.data.result.found ? "found" : "not-found";
      out.textContent = describe(e.data.result);
      worker.terminate();
    };
    worker.onerror = () => {
      out.dataset.state = "error";
      out.textContent = "The search failed in this browser.";
      worker.terminate();
    };
    worker.postMessage({ bytes }, [bytes.buffer]);
  });
}
