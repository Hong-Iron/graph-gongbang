// 볼 만한 그래프 찾기: four other ways to look at the table. The AI only plans; code draws.
import type { Candidate } from "./stages";
import type { ChartSpec, Column, Dataset, Doc } from "./types";

const SEQ = /시간|사이클|cycle|time|회차|일자|날짜|순번|step|day|분|초/i;
const titleOf = (c: Column) => `${c.name}${c.unit ? ` (${c.unit})` : ""}`;

function kinds(view: Dataset, c: Column) {
  const s = new Set<unknown>();
  for (const r of view.rows) { s.add(r[c.key]); if (s.size > 13) break; }
  return s.size;
}

const same = (a: Candidate, spec: ChartSpec) => a.x === spec.x && a.y[0] === spec.y[0] && a.color === spec.color && a.mark === spec.mark;

/** Rule candidates by column kinds; used when the AI is off and to fill up an AI answer. */
export function ruleCandidates(view: Dataset, spec: ChartSpec): Candidate[] {
  const nums = view.columns.filter((c) => c.type === "number");
  const group = view.columns.find((c) => c.type === "text" && kinds(view, c) >= 2 && kinds(view, c) <= 12) ?? null;
  const seq = view.columns.find((c) => c.type === "date") ?? nums.find((c) => SEQ.test(c.name)) ?? nums[0];
  const ys = nums.filter((c) => c.key !== seq?.key);
  const out: Candidate[] = [];
  const n = (c: Column) => c.name;
  if (seq) for (const y of ys.slice(0, 3)) out.push({ title: `${n(seq)}에 따른 ${n(y)}`, mark: "line", x: seq.key, y: [y.key], color: group?.key ?? null, agg: "none", why: `${n(y)}이(가) ${n(seq)}에 따라 어떻게 바뀌는지 봐요.` });
  if (ys.length >= 2) out.push({ title: `${n(ys[0])}와 ${n(ys[1])}의 관계`, mark: "point", x: ys[0].key, y: [ys[1].key], color: group?.key ?? null, agg: "none", why: `두 값이 함께 움직이는지 점으로 봐요.` });
  if (group && ys[0]) out.push({ title: `${n(group)}별 평균 ${n(ys[0])}`, mark: "bar", x: group.key, y: [ys[0].key], color: null, agg: "mean", why: `${n(group)}끼리 평균을 견줘요.` });
  if (group && ys[1]) out.push({ title: `${n(group)}별 최댓값 ${n(ys[1])}`, mark: "bar", x: group.key, y: [ys[1].key], color: null, agg: "max", why: `${n(group)}마다 가장 높은 값을 견줘요.` });
  if (seq && ys[0] && !group) out.push({ title: `${n(seq)}에 따른 ${n(ys[0])} 점 분포`, mark: "point", x: seq.key, y: [ys[0].key], color: null, agg: "none", why: `흩어진 정도와 튀는 점을 봐요.` });
  return out.map((c) => tidy(c, view)).filter((c) => !same(c, spec)).slice(0, 4);
}

/** A line through rows that share x within one series zigzags (several files or runs in one line): average them per x. */
function tidy(c: Candidate, view: Dataset): Candidate {
  if (c.mark !== "line" || c.agg !== "none" || !c.x) return c;
  const seen = new Set<string>();
  for (const r of view.rows) {
    const k = `${c.color ? r[c.color] : ""}|${r[c.x]}`;
    if (seen.has(k)) return { ...c, agg: "mean", why: c.why.includes("평균") ? c.why : `${c.why} 같은 x의 값은 평균으로 이었어요.` };
    seen.add(k);
  }
  return c;
}

/** Keeps only AI candidates that make sense for this table, then fills up to four with rules. */
export function mergeCandidates(ai: Candidate[], view: Dataset, spec: ChartSpec): Candidate[] {
  const col = (k: string | null) => (k ? view.columns.find((c) => c.key === k) : undefined);
  const ok = ai.filter((c) => (c.x == null || col(c.x)) && c.y.length && c.y.every((k) => col(k)?.type === "number") && (c.color == null || col(c.color)?.type === "text") && !same(c, spec))
    .map((c) => tidy({ ...c, agg: col(c.x)?.type === "text" && c.agg === "none" ? "mean" as const : c.agg }, view));
  const seen = new Set(ok.map((c) => `${c.mark}|${c.x}|${c.y[0]}|${c.color}`));
  for (const r of ruleCandidates(view, spec)) { if (ok.length >= 4) break; if (!seen.has(`${r.mark}|${r.x}|${r.y[0]}|${r.color}`)) ok.push(r); }
  return ok.slice(0, 4);
}

export function docFor(c: Candidate, doc: Doc, view: Dataset): Doc {
  const col = (k: string | null) => (k ? view.columns.find((x) => x.key === k) : undefined);
  const x = col(c.x), y = col(c.y[0]);
  return {
    ...doc,
    spec: {
      ...doc.spec, mark: c.mark, x: c.x, y: c.y, color: c.color, agg: c.agg, title: c.title, subtitle: y?.unit ? `단위: ${y.unit}` : "",
      xTitle: x ? titleOf(x) : "", yTitle: y ? titleOf(y) : "", xMin: null, xMax: null, yMin: null, yMax: null, logY: false, hidden: [], highlight: [],
    },
    annotations: [], memos: [], description: null, aiChanges: [],
  };
}
