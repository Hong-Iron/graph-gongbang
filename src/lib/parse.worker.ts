// Reads the workbook off the main thread so a large file never freezes the screen.
import { buildDataset, readWorkbook } from "./parse";

self.onmessage = (e: MessageEvent<{ id: number; buf: ArrayBuffer; name: string; sheet?: string }>) => {
  const { id, buf, name, sheet } = e.data;
  try {
    const { names, grids } = readWorkbook(buf, name);
    const order = sheet ? [names.indexOf(sheet)] : names.map((_, i) => i);
    let lastErr: unknown;
    for (const i of order) {
      try { self.postMessage({ id, ok: true, ds: buildDataset(name, names, names[i], grids[i]) }); return; } catch (err) { lastErr = err; }
    }
    throw lastErr ?? new Error("표를 찾지 못했어요.");
  } catch (err) {
    self.postMessage({ id, ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
