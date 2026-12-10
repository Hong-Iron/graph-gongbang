import { AiError, cancelAi, onSpeed, type Thinking } from "./ai";
import { viewOf } from "./ops";
import { buildChartData } from "./chartdata";
import { computeFacts } from "./facts";
import { svgToDataUrl } from "./export";
import { aiCandidates, aiCaption, aiDerive, aiDescribe, aiPickXY, aiPlan, aiPolish, aiReportSummary, aiReview, applyPlan, codeLint, selectionFragment, type Candidate, type DeriveAnswer } from "./stages";
import type { Fact } from "./facts";
import { amend, commit, currentDoc, defaultSpec, getState, setState, toast, uid } from "./store";
import type { ChartSpec, Doc } from "./types";

let chartSvg: SVGSVGElement | null = null;
export const setChartSvg = (el: SVGSVGElement | null) => { chartSvg = el; };

const base = () => getState().settings.aiBase;
const aiOn = () => getState().ai.state === "ok";
onSpeed((tps) => setState({ ai: { ...getState().ai, tps } }));

/** An AI answer belongs to the graph it was asked about. If the user moved on meanwhile, it is dropped. */
const unchanged = (node: string | null, doc: Doc | null) => getState().current === node && currentDoc() === doc;
class Stale extends Error {}
const STALE_MSG = "AI가 답하는 동안 그래프가 바뀌어서 그 답은 쓰지 않았어요. 다시 요청해 주세요.";

/** Every stop (취소, another tab, another file) moves the epoch; a flow from an older epoch may not touch the screen again. */
let epoch = 0;
function step(ep: number, steps: string[], i: number, note?: string) {
  if (ep !== epoch) throw new AiError("cancelled", "");
  setState({ job: { steps, step: i, note, started: getState().job?.started ?? Date.now() } });
}
function endJob(ep: number, error?: string) {
  if (ep !== epoch) return;
  if (error) { setState({ job: null }); toast(error, "error"); }
  else setState({ job: null });
}
const message = (e: unknown) => {
  if (e instanceof AiError) return e.message;
  console.error("[그래프공방] AI 단계 실패", e);
  return "AI 답을 처리하다 문제가 생겼어요. 다시 시도해 주세요.";
};

export function cancel() { epoch++; cancelAi(); setState({ job: null }); toast("요청을 멈췄어요. 이전 그래프 그대로예요."); }
/** Stops a running AI job when the user moves to another file. Returns whether one was running. */
export function stopAi(note?: string) {
  if (!getState().job) return false;
  epoch++; cancelAi(); setState({ job: null });
  if (note) toast(note);
  return true;
}

/** ② only when the rule-based pick is unsure. */
export async function maybePickXY() {
  const ep = epoch;
  const s = getState();
  if (!s.ds || s.ds.confidence === "high" || !aiOn()) return;
  const steps = ["표 확인"];
  step(ep, steps, 0);
  const node = s.current, before = currentDoc();
  try {
    const r = await aiPickXY(base(), s.ds);
    if (getState().ds !== s.ds || !unchanged(node, before)) { endJob(ep); return; } // the user already chose or opened another file
    const ds = getState().ds!;
    const spec = defaultSpec(ds);
    const col = (k: string | null) => ds.columns.find((c) => c.key === k);
    const ys = r.value.y.map(col).filter(Boolean) as NonNullable<ReturnType<typeof col>>[];
    const x = col(r.value.x);
    const next: ChartSpec = { ...spec, x: r.value.x, y: r.value.y, color: r.value.color,
      xTitle: x ? `${x.name}${x.unit ? ` (${x.unit})` : ""}` : "", yTitle: ys.map((c) => `${c.name}${c.unit && ys.length === 1 ? ` (${c.unit})` : ""}`).join(", "),
      title: `${x?.name ?? "행"}에 따른 ${ys.map((c) => c.name).join(", ")}` };
    amend((d) => ({ ...d, spec: next }));
    setState({ notice: "AI가 고른 범위예요. 맞는지 확인해 주세요.", needsConfirm: ds.confidence === "low" });
    endJob(ep);
  } catch (e) {
    endJob(ep, e instanceof AiError && e.kind === "cancelled" ? undefined : message(e));
  }
}

/** ③ a sentence typed in the bottom bar or in the selection's 의견 box. */
export async function runRequest(request: string, thinking: Thinking = "low") {
  const ep = epoch;
  const s = getState();
  const doc = currentDoc();
  if (!s.ds || !doc || !s.current) return;
  if (!aiOn()) { toast("내 PC AI에 연결되지 않았어요. AI 없이 직접 고르거나, 연결 방법을 확인해 주세요.", "error"); return; }
  const steps = ["기획", "그리기", "점검", "설명"];
  step(ep, steps, 0);
  const cd = buildChartData(s.ds, doc);
  const facts = computeFacts(cd);
  const sel = s.sel.points;
  try {
    const r = await aiPlan({
      base: base(), ds: s.ds, doc, nodes: s.nodes, current: s.current, request, thinking,
      selection: selectionFragment(sel, cd, s.ds), facts, onProgress: (m) => step(ep, steps, 0, m),
    });
    const plan = r.value;
    if (!unchanged(s.current, doc)) { endJob(ep, STALE_MSG); return; }
    if (r.shrunk) toast("데이터가 커서 일부만 AI에게 보여 줬어요. 결과가 이상하면 열을 직접 골라 주세요.");
    if (ep !== epoch) return;
    if (plan.intent === "answer") {
      setState({ proposal: { doc, changes: [], label: request, answer: plan.answer }, job: null });
      return;
    }
    step(ep, steps, 1);
    const next = applyPlan(doc, plan, sel, uid, s.ds);
    const changes = plan.summary.length ? plan.summary : ["그래프 설정 변경"];
    setState({ proposal: { doc: next, changes, label: shortLabel(request), answer: plan.answer || undefined }, job: null });
  } catch (e) {
    if (e instanceof AiError && e.kind === "cancelled") return;
    endJob(ep, message(e));
  }
}

export async function applyProposal() {
  const p = getState().proposal;
  if (!p) return;
  if (!p.changes.length) { setState({ proposal: null }); return; }
  commit(p.label, () => p.doc);
  await afterChange(true);
}

/** ⑤ then ⑥⑦, run after a structural change once the new chart is on screen. */
export async function afterChange(review: boolean) {
  const ep = epoch;
  const s = getState();
  if (!aiOn() || !s.ds) return;
  const steps = ["기획", "그리기", "점검", "설명"];
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    if (review && s.settings.reviewPasses > 0 && s.ai.vision && chartSvg) {
      for (let pass = 0; pass < s.settings.reviewPasses; pass++) {
        step(ep, steps, 2, s.settings.reviewPasses > 1 ? `${pass + 1}/${s.settings.reviewPasses}회` : undefined);
        const doc = currentDoc()!;
        const lint = codeLint(buildChartData(s.ds, doc), doc.spec);
        const img = await svgToDataUrl(chartSvg);
        const node = getState().current;
        const r = await aiReview(base(), img, doc.spec, viewOf(s.ds, doc), lint);
        if (!unchanged(node, doc)) throw new Stale();
        const fixes = Object.entries(r.value.fixes ?? {}).filter(([k, v]) => v !== undefined && ["legend", "title", "xTitle", "yTitle", "yMin", "yMax"].includes(k));
        if (!fixes.length) break;
        const tried: Doc = structuredClone(doc);
        for (const [k, v] of fixes) {
          tried.aiChanges.push({ id: uid(), text: `점검: ${r.value.issues[0] ?? k}`, field: k as keyof ChartSpec, before: (doc.spec as unknown as Record<string, unknown>)[k] });
          (tried.spec as unknown as Record<string, unknown>)[k] = v;
        }
        // stop rule: keep the fix only if the code check does not get worse
        if (codeLint(buildChartData(s.ds, tried), tried.spec).length > lint.length) break;
        amend(() => tried);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }
    }
    if (s.settings.autoDescribe) await describe(steps, ep);
    endJob(ep);
  } catch (e) {
    if (e instanceof AiError && e.kind === "cancelled") return;
    endJob(ep, e instanceof Stale ? STALE_MSG : message(e));
  }
}

export async function describe(steps = ["설명"], ep = epoch) {
  const s = getState();
  const doc = currentDoc();
  if (!s.ds || !doc) return;
  step(ep, steps, steps.indexOf("설명"));
  const node = s.current;
  const view = viewOf(s.ds, doc);
  const facts = computeFacts(buildChartData(s.ds, doc));
  const r = await aiDescribe(base(), doc.spec, view, facts);
  let template = r.value.sentences.join(" ");
  let polished = false;
  if (getState().settings.polish) {
    step(ep, steps, steps.indexOf("설명"), "문장 다듬는 중");
    // polishing is optional: if it fails, the checked draft stays
    const p = await aiPolish(base(), template, view.columns.map((c) => c.name)).catch((e) => { if (e instanceof AiError && e.kind === "cancelled") throw e; return null; });
    if (p && !p.kept) { template = p.text; polished = true; }
  }
  if (!unchanged(node, doc)) throw new Stale();
  amend((d) => ({ ...d, description: { template, polished } }));
}

export async function describeNow() {
  const ep = epoch;
  if (!aiOn()) { toast("내 PC AI에 연결되지 않았어요.", "error"); return; }
  try { await describe(undefined, ep); endJob(ep); } catch (e) { if (!(e instanceof AiError && e.kind === "cancelled")) endJob(ep, e instanceof Stale ? STALE_MSG : message(e)); }
}

const shortLabel = (s: string) => (s.length > 18 ? s.slice(0, 17) + "…" : s);

/** One AI call that only fills a box (새 값, 후보, 그림 설명, 보고서 요약): progress bar, 취소, dropped when the user moves to another file. */
async function single<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  const ep = epoch;
  if (!aiOn()) return null;
  const tab = getState().active;
  setState({ job: { steps: [label], step: 0, started: Date.now() } });
  try {
    const v = await run();
    if (ep !== epoch || getState().active !== tab) return null;
    endJob(ep);
    return v;
  } catch (e) {
    if (e instanceof AiError && e.kind === "cancelled") return null;
    endJob(ep, message(e));
    return null;
  }
}

export const aiReady = aiOn;

export async function deriveFromText(text: string): Promise<DeriveAnswer | null> {
  const s = getState(), doc = currentDoc();
  if (!s.ds || !doc) return null;
  const view = viewOf(s.ds, doc);
  return single("새 값", async () => (await aiDerive(base(), text, view)).value);
}

export async function candidatesFromAi(): Promise<Candidate[] | null> {
  const s = getState(), doc = currentDoc();
  if (!s.ds || !doc) return null;
  const view = viewOf(s.ds, doc);
  return single("후보 찾기", async () => (await aiCandidates(base(), view, doc.spec)).value.candidates);
}

export async function captionFromAi(lang: "ko" | "en"): Promise<string | null> {
  const s = getState(), doc = currentDoc();
  if (!s.ds || !doc) return null;
  const facts = computeFacts(buildChartData(s.ds, doc));
  return single("그림 설명", async () => (await aiCaption(base(), doc.spec, viewOf(s.ds!, doc), facts, lang)).value.caption);
}

export async function reportSummaryFromAi(items: { title: string; spec: string }[], facts: Fact[]): Promise<string | null> {
  return single("보고서 요약", async () => (await aiReportSummary(base(), items, facts)).value.sentences.join(" "));
}
