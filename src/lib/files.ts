import { buildDataset, readWorkbook, ReadError } from "./parse";
import { maybePickXY } from "./pipeline";
import { commit, currentDoc, defaultSpec, getState, setState, toast } from "./store";
import { bufferOf, findTab, keepBuffer, MAX_TABS, offerReread, openTab, reattach, replaceTable, switchTab, takePending } from "./tabs";
import { matchTemplate, opsFromTemplate, specFromTemplate } from "./templates";
import { mergedCsv, shortName, type ColMap, type Source } from "./merge";
import { viewOf } from "./ops";
import type { ChartSpec, Column, Dataset } from "./types";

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

export class OpenError extends Error {}
const FORMAT_MSG = "이 형식은 읽을 수 없어요. 엑셀(.xlsx, .xls)이나 CSV로 저장해서 다시 놓아 주세요.";
const isTable = (name: string) => /\.(xlsx|xls|xlsm|csv|tsv|txt)$/i.test(name);

// ---------- one queue: files are read one at a time, in the order they were dropped ----------
interface Item { name: string; size: number; file?: File; buf?: ArrayBuffer }
const queue: Item[] = [];
let pumping = false;
let total = 0, done = 0;
let failures: { name: string; why: string }[] = [];

function enqueue(items: Item[]) {
  queue.push(...items);
  total += items.length;
  if (!pumping) void pump();
}

async function pump() {
  pumping = true;
  let pick = false;
  while (queue.length) {
    const it = queue.shift()!;
    done++;
    setState({ loading: total > 1 ? `${total}개 중 ${done}번째 읽는 중 · ${it.name}` : `${it.name} 읽는 중` });
    try {
      pick = await openOne(it);
    } catch (e) {
      failures.push({ name: it.name, why: e instanceof ReadError || e instanceof OpenError ? e.message : "파일을 읽지 못했어요." });
    }
  }
  setState({ loading: null });
  const opened = done - failures.length;
  if (failures.length === 1 && total === 1) toast(failures[0].why, "error");
  else if (failures.length) {
    // one line per reason: "추가10.csv 외 2개: 열린 파일이 12개라…"
    const byWhy = new Map<string, string[]>();
    for (const f of failures) byWhy.set(f.why, [...(byWhy.get(f.why) ?? []), f.name]);
    const lines = [...byWhy].slice(0, 2).map(([why, names]) => `${names[0]}${names.length > 1 ? ` 외 ${names.length - 1}개` : ""}: ${why}`);
    toast(`${total}개 중 ${failures.length}개를 열지 못했어요. ${lines.join(" ")}`, "error");
  }
  else if (total > 1) toast(`파일 ${opened}개를 탭으로 열었어요. 위쪽 탭으로 오가세요.`);
  total = 0; done = 0; failures = [];
  pumping = false;
  // AI checks the table pick only for the file on screen, after the queue is empty
  if (pick && !queue.length) void maybePickXY();
}

/** Reads one file into a tab. Returns whether the AI should check the x·y pick. */
async function openOne(it: Item): Promise<boolean> {
  if (!isTable(it.name)) throw new OpenError(FORMAT_MSG);
  const same = findTab(it.name);
  if (same && !same.missing && same.size === it.size) {
    await switchTab(same.id);
    if (total === 1) toast("이미 열려 있는 파일이라 그 탭으로 옮겼어요.");
    return false;
  }
  const buf = it.buf ?? (await it.file!.arrayBuffer());
  if (same && !same.missing) {
    // same name, different content: the user probably edited it in Excel
    await switchTab(same.id);
    offerReread(same.id, buf, it.size);
    return false;
  }
  const ds = await datasetFromBuffer(buf, it.name);
  if (same?.missing) { await reattach(same.id, ds, buf, it.size); return false; }
  if (getState().tabs.length >= MAX_TABS) throw new OpenError(`열린 파일이 ${MAX_TABS}개라 더 열 수 없어요. 안 쓰는 탭을 닫아 주세요.`);
  const t = matchTemplate(ds);
  if (t) {
    openTab(it.name, it.size, ds, buf, specFromTemplate(t, ds), opsFromTemplate(t, ds));
    setState({ view: "chart" });
    toast(`양식 「${t.name}」을 적용했어요. 되돌리려면 오른쪽에서 직접 바꾸세요.`);
    return false;
  }
  openTab(it.name, it.size, ds, buf);
  if (ds.confidence === "high") setState({ view: "chart" });
  if (ds.rows.length > 200_000) toast("큰 파일이라 그래프는 점을 줄여서 그려요.");
  return true;
}

/** A file already in memory (the sample, a paste). */
export function openBuffer(buf: ArrayBuffer, name: string) {
  enqueue([{ name, size: buf.byteLength, buf }]);
}

/** Several files at once: ask whether to open them as tabs or draw them with one template. */
export function openFiles(files: File[], opts: { each?: boolean } = {}) {
  if (!files.length) return;
  if (files.length > 1 && !opts.each) { setState({ batch: files, panel: "batch" }); return; }
  enqueue(files.map((f) => ({ name: f.name, size: f.size, file: f })));
}

/** Another sheet of the file in the active tab. */
export async function openSheet(sheet: string) {
  const s = getState();
  const buf = s.active ? bufferOf(s.active) : undefined;
  if (!buf || !s.ds) { toast("시트를 바꾸려면 파일을 한 번 더 놓아 주세요. 앱을 다시 켜면 원본 파일은 기억하지 않아요."); return; }
  setState({ loading: `${s.ds.fileName} · ${sheet} 읽는 중` });
  try {
    replaceTable(await datasetFromBuffer(buf, s.ds.fileName, sheet));
    void maybePickXY();
  } catch (e) {
    toast(e instanceof ReadError ? e.message : "그 시트를 읽지 못했어요.", "error");
  } finally { setState({ loading: null }); }
}

/** 「새 내용으로 다시 읽기」: the flow is kept when the columns it uses are still there. */
export async function rereadActive(asNewTab = false) {
  const s = getState();
  const id = s.reread;
  const tab = id ? s.tabs.find((t) => t.id === id) : undefined;
  const p = id ? takePending(id) : undefined;
  if (!id || !tab || !p) return;
  setState({ loading: `${tab.name} 다시 읽는 중` });
  try {
    const ds = await datasetFromBuffer(p.buf, tab.name);
    if (asNewTab) {
      if (s.tabs.length >= MAX_TABS) throw new OpenError(`열린 파일이 ${MAX_TABS}개라 더 열 수 없어요. 안 쓰는 탭을 닫아 주세요.`);
      const dot = tab.name.lastIndexOf(".");
      let name = tab.name;
      for (let n = 2; findTab(name); n++) name = dot > 0 ? `${tab.name.slice(0, dot)} (${n})${tab.name.slice(dot)}` : `${tab.name} (${n})`;
      openTab(name, p.size, ds, p.buf);
      return;
    }
    keepBuffer(id, p.buf, p.size);
    const doc = currentDoc();
    const keys = new Set(ds.columns.map((c) => c.key));
    const used = doc ? [doc.spec.x, ...doc.spec.y, doc.spec.color].filter(Boolean) as string[] : [];
    if (doc && used.every((k) => keys.has(k))) {
      setState({ ds });
      // row numbers may have moved: per-row exclusions and cell fixes do not carry over
      commit("새 내용으로 다시 읽음", (d) => ({ ...d, excluded: {}, edits: {}, description: null }));
      toast("새 내용으로 다시 읽었어요. 작업 흐름은 이어져요.");
    } else {
      replaceTable(ds);
      toast("열 구성이 바뀌어서 작업 흐름을 새로 시작했어요.");
    }
  } catch (e) {
    toast(e instanceof ReadError || e instanceof OpenError ? e.message : "파일을 다시 읽지 못했어요.", "error");
  } finally { setState({ loading: null }); }
}

/** A table copied from Excel arrives as tab-separated text. Each paste is its own tab. */
export function openPasted(text: string) {
  const enc = new TextEncoder().encode(text);
  let name = "붙여 넣은 표.csv";
  for (let n = 2; findTab(name); n++) name = `붙여 넣은 표 ${n}.csv`;
  openBuffer(enc.buffer.slice(0) as ArrayBuffer, name);
}

/** 탭 합치기: the combined table opens as a new tab, colored by 「파일」, drawn like the first tab's graph. */
export async function openMerged(sources: Source[], keep: Column[], maps: Record<string, ColMap>) {
  if (getState().tabs.length >= MAX_TABS) { toast(`열린 파일이 ${MAX_TABS}개라 새 탭을 만들 수 없어요. 안 쓰는 탭을 닫아 주세요.`, "error"); return false; }
  const first = sources[0];
  const base = `합친 표 · ${shortName(first.name)} 외 ${sources.length - 1}개`;
  let name = `${base}.csv`;
  for (let n = 2; findTab(name); n++) name = `${base} (${n}).csv`;
  setState({ loading: `${sources.length}개 탭 합치는 중` });
  try {
    const fc = first.doc.spec.color;
    const group = fc ? keep.find((c) => c.key === fc && c.type === "text") ?? null : null;
    const { csv, pairCol } = mergedCsv(sources, keep, maps, group);
    const buf = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const ds = await datasetFromBuffer(buf, name);
    ds.sheetName = `(${sources.map((s) => shortName(s.name)).join(", ")})`;
    ds.sheetNames = [ds.sheetName];
    const fileKey = (pairCol ? ds.columns.find((c) => c.name === pairCol)?.key : null) ?? ds.columns[0]?.key ?? null;
    const byName = (k: string | null) => {
      const c = k ? first.ds.columns.find((x) => x.key === k) ?? viewOf(first.ds, first.doc).columns.find((x) => x.key === k) : undefined;
      return c ? ds.columns.find((x) => x.name === c.name)?.key ?? null : null;
    };
    const fs = first.doc.spec;
    const ys = fs.y.map(byName).filter((k): k is string => !!k);
    const spec = { ...defaultSpec(ds), mark: fs.mark, agg: fs.agg, legend: fs.legend, logY: fs.logY, color: fileKey, title: fs.title ? `파일별 ${fs.title}` : "파일별 비교", subtitle: fs.subtitle, xTitle: fs.xTitle, yTitle: fs.yTitle } as ChartSpec;
    const x = byName(fs.x);
    if (x) spec.x = x;
    if (ys.length) spec.y = ys.slice(0, 1);
    openTab(name, buf.byteLength, ds, buf, spec);
    setState({ view: "chart" });
    toast(`${sources.length}개 탭을 합쳐 새 탭을 만들었어요. 원래 탭은 그대로예요.`);
    return true;
  } catch (e) {
    toast(e instanceof ReadError ? e.message : "합치지 못했어요. 다시 시도해 주세요.", "error");
    return false;
  } finally { setState({ loading: null }); }
}
