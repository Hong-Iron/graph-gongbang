// Open files as tabs. The screen state (ds, nodes, current …) always belongs to the active tab;
// the others wait in memory or in IndexedDB. Each tab's table and flow are stored under their
// own keys, so a change in one file rewrites only that file's flow, and the table only once.
import { idbDel, idbGet, idbSet } from "./idb";
import type { Op } from "./ops";
import { stopAi } from "./pipeline";
import { emptySelection, getState, loadDataset, onEmit, setState, toast, uid, type Settings, type State, type TabMeta, type Template } from "./store";
import type { ChartSpec, Dataset, FlowNode } from "./types";

export const MAX_TABS = 12;
const KEEP_IN_MEMORY = 3;

interface Flow { nodes: Record<string, FlowNode>; current: string | null; redo: string[]; view: State["view"]; notice: string | null; needsConfirm: boolean }
interface Session extends Flow { ds: Dataset | null }
interface Meta { tabs: TabMeta[]; active: string | null; templates: Template[]; settings: Settings }

const cache = new Map<string, Session>();          // inactive tabs still in memory
const buffers = new Map<string, ArrayBuffer>();     // the file as read this run (sheet switching, 다시 읽기)
const pending = new Map<string, { buf: ArrayBuffer; size: number }>(); // a changed file waiting for 「다시 읽기」
const savedDs = new Map<string, Dataset>();         // table object last written per tab
const savedFlow = new Map<string, Flow>();          // flow object last written per tab
const closed = new Set<string>();

const flowOf = (s: Session | State): Flow => ({ nodes: s.nodes, current: s.current, redo: s.redo, view: s.view, notice: s.notice, needsConfirm: s.needsConfirm });
const snapshot = (s: State = getState()): Session => ({ ds: s.ds, ...flowOf(s) });
const sameFlow = (a: Flow | undefined, b: Flow) => !!a && a.nodes === b.nodes && a.current === b.current && a.redo === b.redo && a.view === b.view && a.notice === b.notice && a.needsConfirm === b.needsConfirm;
const tabOf = (id: string) => getState().tabs.find((t) => t.id === id);
export const patchTab = (id: string, p: Partial<TabMeta>) => setState((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
export const findTab = (name: string) => getState().tabs.find((t) => t.name === name);
export const bufferOf = (id: string) => buffers.get(id);

const STOP_SWITCH = "다른 파일로 옮겨서 AI 요청을 멈췄어요.";

// ---------- saving ----------
async function saveTable(id: string, ds: Dataset) {
  savedDs.set(id, ds);
  for (let i = 0; i <= MAX_TABS; i++) {
    try { await idbSet(`ds:${id}`, ds); return; } catch { /* storage full: make room below */ }
    if (closed.has(id)) return;
    // make room: the table of the tab not looked at for longest goes; its flow stays
    const victim = getState().tabs.filter((t) => t.id !== id && !t.missing).sort((a, b) => a.viewedAt - b.viewedAt)[0];
    if (!victim) break;
    await idbDel(`ds:${victim.id}`).catch(() => {});
    savedDs.delete(victim.id); buffers.delete(victim.id);
    const c = cache.get(victim.id);
    if (c) cache.set(victim.id, { ...c, ds: null });
    patchTab(victim.id, { missing: true });
  }
  toast(`저장 공간이 모자라 「${tabOf(id)?.name ?? "이 파일"}」의 원본 표는 저장하지 못했어요. 다음에 열 때 파일을 다시 놓아 주세요.`, "error");
}

async function saveTab(id: string, s: Session) {
  if (closed.has(id)) return;
  const flow = flowOf(s);
  if (!sameFlow(savedFlow.get(id), flow)) { savedFlow.set(id, flow); await idbSet(`tab:${id}`, flow).catch(() => {}); }
  if (s.ds && savedDs.get(id) !== s.ds) await saveTable(id, s.ds);
}

let timer: number | undefined;
let lastMeta: unknown[] = [];
function scheduleSave() {
  if (!getState().restored) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    const s = getState();
    const meta = [s.tabs, s.active, s.templates, s.settings];
    if (meta.some((v, i) => v !== lastMeta[i])) {
      lastMeta = meta;
      void idbSet("workspace2", { tabs: s.tabs, active: s.active, templates: s.templates, settings: s.settings } satisfies Meta).catch(() => {});
    }
    if (s.active) void saveTab(s.active, snapshot(s));
  }, 400);
}
onEmit(scheduleSave);

// ---------- moving between tabs ----------
function trimCache() {
  const ids = [...cache.keys()].sort((a, b) => (tabOf(a)?.viewedAt ?? 0) - (tabOf(b)?.viewedAt ?? 0));
  for (const id of ids.slice(0, Math.max(0, ids.length - KEEP_IN_MEMORY))) {
    const c = cache.get(id)!;
    // only what is safely stored may leave memory
    if ((!c.ds || savedDs.get(id) === c.ds) && sameFlow(savedFlow.get(id), flowOf(c))) cache.delete(id);
  }
}

/** Puts the active tab aside (memory + storage) before another one takes the screen. */
function stash() {
  const s = getState();
  if (!s.active || closed.has(s.active)) return;
  const id = s.active, sess = snapshot(s);
  cache.set(id, sess);
  void saveTab(id, sess).then(trimCache);
}

function show(id: string, sess: Session) {
  setState((s) => ({
    ...sess, active: id, sel: emptySelection, proposal: null, job: null, reread: pending.has(id) ? id : null, hoverRow: null,
    tabs: s.tabs.map((t) => (t.id === id ? { ...t, viewedAt: Date.now(), missing: !sess.ds } : t)),
  }));
}

async function load(id: string): Promise<Session> {
  const c = cache.get(id);
  if (c) return c;
  const [flow, ds] = await Promise.all([idbGet<Flow>(`tab:${id}`).catch(() => undefined), idbGet<Dataset>(`ds:${id}`).catch(() => undefined)]);
  if (ds) savedDs.set(id, ds);
  if (flow) savedFlow.set(id, flow);
  return { ds: ds ?? null, ...(flow ?? { nodes: {}, current: null, redo: [], view: "sheet", notice: null, needsConfirm: false }) };
}

let switchSeq = 0;
export async function switchTab(id: string) {
  const s = getState();
  if (id === s.active || !tabOf(id)) return;
  stopAi(STOP_SWITCH);
  stash();
  const seq = ++switchSeq;
  const t = tabOf(id)!;
  if (!cache.has(id)) setState({ loading: `${t.name} 불러오는 중` });
  const sess = await load(id);
  if (seq !== switchSeq || !tabOf(id)) { if (tabOf(id)) cache.set(id, sess); return; }
  cache.delete(id);
  setState({ loading: null });
  show(id, sess);
  // a stored table without a flow (should not happen): start one
  if (sess.ds && !sess.current) loadDataset(sess.ds);
}

/** A newly read file becomes a new tab and takes the screen. */
export function openTab(name: string, size: number, ds: Dataset, buf: ArrayBuffer | null, spec?: ChartSpec, ops?: Op[]) {
  stopAi("새 파일을 열어서 AI 요청을 멈췄어요.");
  stash();
  switchSeq++;
  const id = uid();
  closed.delete(id);
  if (buf) buffers.set(id, buf);
  setState((s) => ({ tabs: [...s.tabs, { id, name, size, sheet: ds.sheetName, viewedAt: Date.now() }], active: id, reread: null }));
  loadDataset(ds, spec, ops);
  return id;
}

/** Same tab, new table (another sheet of the same file): the flow starts again. */
export function replaceTable(ds: Dataset, spec?: ChartSpec, ops?: Op[]) {
  const id = getState().active;
  if (!id) return;
  stopAi();
  patchTab(id, { sheet: ds.sheetName, missing: false });
  loadDataset(ds, spec, ops);
}

/** The file of a tab whose table was not kept is back: the flow continues on it. */
export async function reattach(id: string, ds: Dataset, buf: ArrayBuffer, size: number) {
  if (getState().active !== id) await switchTab(id);
  buffers.set(id, buf);
  patchTab(id, { missing: false, size, sheet: ds.sheetName });
  if (getState().current) setState({ ds });
  else loadDataset(ds);
  toast("원본 표를 다시 붙였어요. 작업 흐름은 그대로예요.");
}

export async function closeTab(id: string) {
  const s = getState();
  const i = s.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  closed.add(id);
  if (s.active === id) stopAi();
  const rest = s.tabs.filter((t) => t.id !== id);
  cache.delete(id); buffers.delete(id); pending.delete(id); savedDs.delete(id); savedFlow.delete(id);
  void idbDel(`ds:${id}`).catch(() => {}); void idbDel(`tab:${id}`).catch(() => {});
  if (s.active !== id) { setState({ tabs: rest }); return; }
  setState({ tabs: rest, active: null, ds: null, nodes: {}, current: null, redo: [], sel: emptySelection, proposal: null, reread: null, notice: null, needsConfirm: false, view: "sheet" });
  const next = rest[Math.min(i, rest.length - 1)];
  if (next) await switchTab(next.id);
}

// ---------- the same name dropped again ----------
export function offerReread(id: string, buf: ArrayBuffer, size: number) {
  pending.set(id, { buf, size });
  setState({ reread: id });
}
export const pendingOf = (id: string) => pending.get(id);
export function dismissReread() {
  const id = getState().reread;
  if (id) pending.delete(id);
  setState({ reread: null });
}
export function takePending(id: string) {
  const p = pending.get(id);
  pending.delete(id);
  setState({ reread: null });
  return p;
}
export function keepBuffer(id: string, buf: ArrayBuffer, size: number) {
  buffers.set(id, buf);
  patchTab(id, { size });
}

// ---------- start ----------
export async function restoreWorkspace() {
  let meta: Meta | undefined;
  try {
    meta = await idbGet<Meta>("workspace2");
    if (!meta) meta = await migrate();
  } catch { /* first run or private mode */ }
  if (meta) {
    setState((s) => ({ tabs: meta!.tabs ?? [], templates: meta!.templates ?? [], settings: { ...s.settings, ...meta!.settings } }));
    const id = meta.active && meta.tabs.some((t) => t.id === meta!.active) ? meta.active : meta.tabs.at(-1)?.id;
    if (id) {
      const sess = await load(id);
      show(id, sess);
      if (sess.ds && !sess.current) loadDataset(sess.ds);
    }
  }
  lastMeta = [];
  setState({ restored: true });
}

/** Before tabs, the whole workspace was one record with one file: it becomes the first tab. */
async function migrate(): Promise<Meta | undefined> {
  const old = await idbGet<Partial<State>>("workspace");
  if (!old) return undefined;
  const meta: Meta = { tabs: [], active: null, templates: old.templates ?? [], settings: old.settings as Settings };
  if (old.ds) {
    const id = uid();
    meta.tabs = [{ id, name: old.ds.fileName, size: 0, sheet: old.ds.sheetName, viewedAt: Date.now() }];
    meta.active = id;
    await idbSet(`ds:${id}`, old.ds);
    await idbSet(`tab:${id}`, { nodes: old.nodes ?? {}, current: old.current ?? null, redo: [], view: old.view ?? "chart", notice: null, needsConfirm: false } satisfies Flow);
  }
  await idbSet("workspace2", meta);
  await idbDel("workspace").catch(() => {});
  return meta;
}

/** The table and current graph of any tab, without switching to it (탭 합치기, 보고서). */
export async function peekTab(id: string): Promise<{ ds: Dataset; doc: import("./types").Doc; name: string } | null> {
  const s = getState();
  const t = tabOf(id);
  if (!t) return null;
  const sess: Session = id === s.active ? snapshot(s) : await load(id);
  if (id !== s.active && !cache.has(id)) cache.set(id, sess);
  const doc = sess.current ? sess.nodes[sess.current]?.doc : undefined;
  if (!sess.ds || !doc) return null;
  return { ds: sess.ds, doc, name: t.name };
}
