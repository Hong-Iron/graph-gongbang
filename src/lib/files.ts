import { buildDataset, readWorkbook, ReadError } from "./parse";
import { maybePickXY } from "./pipeline";
import { loadDataset, setState, toast } from "./store";
import { matchTemplate, opsFromTemplate, specFromTemplate } from "./templates";
import type { Dataset } from "./types";

export const ACCEPT = ".xlsx,.xls,.xlsm,.csv,.tsv,.txt";

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (d: Dataset) => void; fail: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; ds?: Dataset; message?: string }>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.ok) w.ok(e.data.ds!); else w.fail(new ReadError(e.data.message ?? "표를 찾지 못했어요."));
    };
    worker.onerror = () => { for (const w of waiting.values()) w.fail(new ReadError("파일을 읽다가 멈췄어요. 다시 열어 주세요.")); waiting.clear(); worker = null; };
  } catch { worker = null; }
  return worker;
}

function readHere(buf: ArrayBuffer, name: string, sheet?: string): Dataset {
  const { names, grids } = readWorkbook(buf, name);
  const order = sheet ? [names.indexOf(sheet)] : names.map((_, i) => i);
  let lastErr: unknown;
  for (const i of order) {
    try { return buildDataset(name, names, names[i], grids[i]); } catch (e) { lastErr = e; }
  }
  throw lastErr ?? new ReadError("표를 찾지 못했어요.");
}

export async function datasetFromBuffer(buf: ArrayBuffer, name: string, sheet?: string): Promise<Dataset> {
  const w = getWorker();
  if (!w) return readHere(buf, name, sheet);
  const id = ++seq;
  return new Promise<Dataset>((ok, fail) => {
    waiting.set(id, { ok, fail });
    w.postMessage({ id, buf, name, sheet });
  });
}

let lastBuffer: { buf: ArrayBuffer; name: string } | null = null;
export const getLastBuffer = () => lastBuffer;

export async function openBuffer(buf: ArrayBuffer, name: string, sheet?: string) {
  setState({ loading: `${name}${sheet ? ` · ${sheet}` : ""} 읽는 중` });
  try {
    const ds = await datasetFromBuffer(buf, name, sheet);
    setState({ loading: null });
    lastBuffer = { buf, name };
    const t = matchTemplate(ds);
    if (t) {
      loadDataset(ds, specFromTemplate(t, ds), opsFromTemplate(t, ds));
      setState({ view: "chart" });
      toast(`양식 「${t.name}」을 적용했어요. 되돌리려면 오른쪽에서 직접 바꾸세요.`);
      return;
    }
    loadDataset(ds);
    if (ds.confidence === "high") setState({ view: "chart" });
    if (ds.rows.length > 200_000) toast("큰 파일이라 그래프는 점을 줄여서 그려요.");
    void maybePickXY();
  } catch (e) {
    setState({ loading: null });
    toast(e instanceof ReadError ? e.message : "파일을 읽지 못했어요. 엑셀이나 CSV인지 확인해 주세요.", "error");
  }
}

export async function openFiles(files: File[]) {
  if (!files.length) return;
  if (files.length > 1) { setState({ batch: files, panel: "batch" }); return; }
  const f = files[0];
  if (!/\.(xlsx|xls|xlsm|csv|tsv|txt)$/i.test(f.name)) { toast("이 형식은 읽을 수 없어요. 엑셀(.xlsx, .xls)이나 CSV로 저장해서 다시 놓아 주세요.", "error"); return; }
  await openBuffer(await f.arrayBuffer(), f.name);
}

/** A table copied from Excel arrives as tab-separated text. */
export async function openPasted(text: string) {
  const enc = new TextEncoder().encode(text);
  await openBuffer(enc.buffer.slice(0) as ArrayBuffer, "붙여 넣은 표.csv");
}
