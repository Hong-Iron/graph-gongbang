import type { Op } from "./ops";
import { useSyncExternalStore } from "react";
import { guessXY, isMonotonicByGroup } from "./parse";
import type { AiStatus } from "./ai";
import type { ChartSpec, Dataset, Doc, FlowNode, PointRef } from "./types";

export interface Selection { points: PointRef[]; annotation: string | null; series: string | null; memo: string | null }
export interface Proposal { doc: Doc; changes: string[]; label: string; answer?: string }
export interface Template {
  id: string; name: string; headers: string[]; spec: ChartSpec; byName: Record<string, string>;
  withDescription: boolean; createdAt: number; ops?: Op[];
}
export interface Settings { aiBase: string; polish: boolean; reviewPasses: 0 | 1 | 2; autoDescribe: boolean }

/** One open file. Its table and flow are saved apart from the others. */
export interface TabMeta {
  id: string; name: string; size: number; sheet?: string;
  missing?: boolean;   // the table was not kept (storage full): the flow is, the file must be dropped again
  viewedAt: number;
}

export interface State {
  tabs: TabMeta[];
  active: string | null;
  reread: string | null;          // tab id: a changed file with the same name was dropped, offer to read it again
  ds: Dataset | null;
  nodes: Record<string, FlowNode>;
  current: string | null;
  redo: string[];
  sel: Selection;
  proposal: Proposal | null;
  view: "sheet" | "chart";
  templates: Template[];
  settings: Settings;
  toast: { text: string; tone: "ok" | "error"; at: number } | null;
  restored: boolean;
  job: Job | null;
  loading: string | null;         // a file being read ("예시.xlsx 읽는 중")
  notice: string | null;          // a line above the sheet ("AI가 고른 범위예요…")
  needsConfirm: boolean;          // low-confidence pick: chart waits for the user's OK
  ai: AiStatus;
  hoverRow: number | null;
  panel: Panel;
  batch: File[] | null;
}
export type Panel = null | "export" | "template" | "diagnostics" | "palette" | "help" | "batch" | "compare" | "merge" | "candidates" | "report";
export interface Job { steps: string[]; step: number; note?: string; error?: string; started?: number }

const emptySel: Selection = { points: [], annotation: null, series: null, memo: null };

let state: State = {
  tabs: [], active: null, reread: null,
  ds: null, nodes: {}, current: null, redo: [], sel: emptySel, proposal: null, view: "sheet",
  templates: [], settings: { aiBase: "", polish: true, reviewPasses: 1, autoDescribe: true }, toast: null, restored: false,
  job: null, loading: null, notice: null, needsConfirm: false, ai: { state: "checking" }, hoverRow: null, panel: null, batch: null,
};
const subs = new Set<() => void>();
let afterEmit: (() => void) | null = null;
/** The tab module saves after every change (debounced there). */
export const onEmit = (f: () => void) => { afterEmit = f; };
const emit = () => { subs.forEach((f) => f()); afterEmit?.(); };

export const getState = () => state;
export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  emit();
}
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => pick(state));
}

export const uid = () => Math.random().toString(36).slice(2, 10);

export function defaultSpec(ds: Dataset): ChartSpec {
  const g = guessXY(ds);
  const x = ds.columns.find((c) => c.key === g.x);
  const ys = g.y.map((k) => ds.columns.find((c) => c.key === k)!);
  const mark = x?.type === "text" ? "bar" : x?.type === "date" || (x && isMonotonicByGroup(ds, x.key)) ? "line" : "point";
  return {
    mark, x: g.x, y: g.y, color: g.color, agg: "none",
    title: ys[0] ? `${x?.name ?? "행"}에 따른 ${ys.map((c) => c.name).join(", ")}` : ds.fileName,
    subtitle: ys[0]?.unit ? `단위: ${ys[0].unit}` : "",
    xTitle: x ? `${x.name}${x.unit ? ` (${x.unit})` : ""}` : "",
    yTitle: ys.length === 1 ? `${ys[0].name}${ys[0].unit ? ` (${ys[0].unit})` : ""}` : ys.map((c) => c.name).join(", "),
    xMin: null, xMax: null, yMin: null, yMax: null, logY: false, legend: "direct", hidden: [], highlight: [],
  };
}

export const emptyDoc = (spec: ChartSpec): Doc => ({ spec, excluded: {}, annotations: [], memos: [], edits: {}, description: null, aiChanges: [], ops: [] });

export function loadDataset(ds: Dataset, spec?: ChartSpec, ops: Op[] = []) {
  const root: FlowNode = { id: uid(), parent: null, label: "원본", doc: { ...emptyDoc(spec ?? defaultSpec(ds)), ops }, at: Date.now() };
  setState({ ds, nodes: { [root.id]: root }, current: root.id, redo: [], sel: emptySel, proposal: null, view: "sheet", notice: null, needsConfirm: false, job: null });
}

export const currentDoc = (s: State = state): Doc | null => (s.current ? s.nodes[s.current]?.doc ?? null : null);

/** Every edit becomes a step in the flow tree; undo walks to the parent. */
export function commit(label: string, mutate: (d: Doc) => Doc, opts: { failed?: boolean; keepSel?: boolean } = {}) {
  const doc = currentDoc();
  if (!doc || !state.current) return;
  const next = mutate(structuredClone(doc));
  const node: FlowNode = { id: uid(), parent: state.current, label, doc: next, at: Date.now(), failed: opts.failed };
  setState((s) => ({ nodes: { ...s.nodes, [node.id]: node }, current: node.id, redo: [], sel: opts.keepSel ? s.sel : emptySel, proposal: null }));
}

/** Replaces the current step in place (typing in a title): no new node per keystroke. */
export function amend(mutate: (d: Doc) => Doc) {
  const id = state.current;
  if (!id) return;
  const node = state.nodes[id];
  setState((s) => ({ nodes: { ...s.nodes, [id]: { ...node, doc: mutate(structuredClone(node.doc)) } } }));
}

export function undo() {
  const cur = state.current ? state.nodes[state.current] : undefined;
  if (!cur?.parent) return;
  setState((s) => ({ current: cur.parent, redo: [cur.id, ...s.redo], sel: emptySel, proposal: null }));
}
export function redo() {
  const [next, ...rest] = state.redo;
  if (!next) return;
  setState({ current: next, redo: rest, sel: emptySel, proposal: null });
}
export const goTo = (id: string) => setState({ current: id, redo: [], sel: emptySel, proposal: null });

export function removeNode(id: string) {
  const n = state.nodes[id];
  if (!n?.parent) return;
  const drop = new Set([id]);
  let grew = true;
  while (grew) { grew = false; for (const m of Object.values(state.nodes)) if (m.parent && drop.has(m.parent) && !drop.has(m.id)) { drop.add(m.id); grew = true; } }
  const nodes = Object.fromEntries(Object.entries(state.nodes).filter(([k]) => !drop.has(k)));
  setState({ nodes, current: drop.has(state.current ?? "") ? n.parent : state.current, redo: [] });
}

export const select = (sel: Partial<Selection>) => setState({ sel: { ...emptySel, ...sel } });
export const clearSel = () => setState({ sel: emptySel });

export function toast(text: string, tone: "ok" | "error" = "ok") {
  const at = Date.now();
  setState({ toast: { text, tone, at } });
  setTimeout(() => { if (state.toast?.at === at) setState({ toast: null }); }, 4000);
}

export const emptySelection = emptySel;
