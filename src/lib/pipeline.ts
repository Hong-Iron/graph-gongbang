import { AiError, cancelAi, type Thinking } from "./ai";
import { buildChartData } from "./chartdata";
import { computeFacts } from "./facts";
import { svgToDataUrl } from "./export";
import { aiDescribe, aiPickXY, aiPlan, aiPolish, aiReview, applyPlan, codeLint, selectionFragment } from "./stages";
import { amend, commit, currentDoc, defaultSpec, getState, setState, toast, uid } from "./store";
import type { ChartSpec, Doc } from "./types";

let chartSvg: SVGSVGElement | null = null;
export const setChartSvg = (el: SVGSVGElement | null) => { chartSvg = el; };

const base = () => getState().settings.aiBase;
const aiOn = () => getState().ai.state === "ok";

function step(steps: string[], i: number, note?: string) { setState({ job: { steps, step: i, note } }); }
function endJob(error?: string) {
  if (error) { setState({ job: null }); toast(error, "error"); }
  else setState({ job: null });
}
const message = (e: unknown) => (e instanceof AiError ? e.message : "AI 요청을 완료하지 못했어요. 다시 시도해 주세요.");

export function cancel() { cancelAi(); setState({ job: null }); toast("요청을 멈췄어요. 이전 그래프 그대로예요."); }

/** ② only when the rule-based pick is unsure. */
export async function maybePickXY() {
  const s = getState();
  if (!s.ds || s.ds.confidence === "high" || !aiOn()) return;
  const steps = ["표 확인"];
  step(steps, 0);
  try {
    const r = await aiPickXY(base(), s.ds);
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
    endJob();
  } catch (e) {
    endJob(e instanceof AiError && e.kind === "cancelled" ? undefined : message(e));
  }
}

/** ③ a sentence typed in the bottom bar or in the selection's 의견 box. */
export async function runRequest(request: string, thinking: Thinking = "low") {
  const s = getState();
  const doc = currentDoc();
  if (!s.ds || !doc || !s.current) return;
  if (!aiOn()) { toast("내 PC AI에 연결되지 않았어요. AI 없이 직접 고르거나, 연결 방법을 확인해 주세요.", "error"); return; }
  const steps = ["기획", "그리기", "점검", "설명"];
  step(steps, 0);
  const cd = buildChartData(s.ds, doc);
  const facts = computeFacts(cd);
  const sel = s.sel.points;
  try {
    const r = await aiPlan({
      base: base(), ds: s.ds, doc, nodes: s.nodes, current: s.current, request, thinking,
      selection: selectionFragment(sel, cd, s.ds), facts, onProgress: (m) => step(steps, 0, m),
    });
    const plan = r.value;
    if (r.shrunk) toast("데이터가 커서 일부만 AI에게 보여 줬어요. 결과가 이상하면 열을 직접 골라 주세요.");
    if (plan.intent === "answer") {
      setState({ proposal: { doc, changes: [], label: request, answer: plan.answer }, job: null });
      return;
    }
    step(steps, 1);
    const next = applyPlan(doc, plan, sel, uid, s.ds);
    const changes = plan.summary.length ? plan.summary : ["그래프 설정 변경"];
    setState({ proposal: { doc: next, changes, label: shortLabel(request), answer: plan.answer || undefined }, job: null });
  } catch (e) {
    if (e instanceof AiError && e.kind === "cancelled") return;
    endJob(message(e));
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
  const s = getState();
  if (!aiOn() || !s.ds) return;
  const steps = ["기획", "그리기", "점검", "설명"];
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    if (review && s.settings.reviewPasses > 0 && s.ai.vision && chartSvg) {
      for (let pass = 0; pass < s.settings.reviewPasses; pass++) {
        step(steps, 2, s.settings.reviewPasses > 1 ? `${pass + 1}/${s.settings.reviewPasses}회` : undefined);
        const doc = currentDoc()!;
        const lint = codeLint(buildChartData(s.ds, doc), doc.spec);
        const img = await svgToDataUrl(chartSvg);
        const r = await aiReview(base(), img, doc.spec, s.ds, lint);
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
    if (s.settings.autoDescribe) await describe(steps);
    endJob();
  } catch (e) {
    if (e instanceof AiError && e.kind === "cancelled") return;
    endJob(message(e));
  }
}

export async function describe(steps = ["설명"]) {
  const s = getState();
  const doc = currentDoc();
  if (!s.ds || !doc) return;
  step(steps, steps.indexOf("설명"));
  const facts = computeFacts(buildChartData(s.ds, doc));
  const r = await aiDescribe(base(), doc.spec, s.ds, facts);
  let template = r.value.sentences.join(" ");
  let polished = false;
  if (getState().settings.polish) {
    step(steps, steps.indexOf("설명"), "문장 다듬는 중");
    // polishing is optional: if it fails, the checked draft stays
    const p = await aiPolish(base(), template, s.ds.columns.map((c) => c.name)).catch((e) => { if (e instanceof AiError && e.kind === "cancelled") throw e; return null; });
    if (p && !p.kept) { template = p.text; polished = true; }
  }
  amend((d) => ({ ...d, description: { template, polished } }));
}

export async function describeNow() {
  if (!aiOn()) { toast("내 PC AI에 연결되지 않았어요.", "error"); return; }
  try { await describe(); endJob(); } catch (e) { if (!(e instanceof AiError && e.kind === "cancelled")) endJob(message(e)); }
}

const shortLabel = (s: string) => (s.length > 18 ? s.slice(0, 17) + "…" : s);
