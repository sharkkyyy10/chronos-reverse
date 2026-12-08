// Runs the generator search off the main thread for "Try your own file".
import { find } from "./search";

export interface WorkerRequest {
  bytes: Uint8Array;
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const result = find(e.data.bytes, {
    onProgress: (done, total) => self.postMessage({ type: "progress", done, total }),
  });
  self.postMessage({
    type: "result",
    result: { ...result, best: result.best ? { ...result.best, seed: [] } : null },
  });
};
