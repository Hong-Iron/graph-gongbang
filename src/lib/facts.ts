import { fmt, fmtX, linearFit, type ChartData } from "./chartdata";

export interface Fact {
  id: string;          // F1, F2…
  label: string;       // "시료 B 전압 최댓값"
  value: number;
  text: string;        // formatted with unit, what the description shows
  rows: number[];      // sheet rows (0-based) the value came from
  colKey?: string;
}

/** Every number a description may quote, computed by code. The model only cites {F#}. */
export function computeFacts(cd: ChartData): Fact[] {
  const facts: Fact[] = [];
  const unit = cd.yCols[0]?.unit ?? "";
  const xu = cd.xCol?.unit ?? "";
  const add = (label: string, value: number, rows: number[], u = unit, kind: "num" | "pct" | "raw" = "num", colKey?: string) => {
    const text = kind === "pct" ? `${fmt(value, 2)}%` : kind === "raw" ? fmt(value, 3) : `${fmt(value)}${u ? u : ""}`;
    facts.push({ id: `F${facts.length + 1}`, label, value, text, rows, colKey });
  };
  for (const s of cd.series.slice(0, 6)) {
    const p = s.points;
    if (!p.length) continue;
    const yKey = cd.colorCol ? cd.yCols[0]?.key : s.key;
    let hi = p[0], lo = p[0], sum = 0;
    for (const q of p) { if (q.y > hi.y) hi = q; if (q.y < lo.y) lo = q; sum += q.y; }
    add(`${s.name} 최댓값 (x=${fmtX(hi.x, cd.xType)}${xu})`, hi.y, hi.rows, unit, "num", yKey);
    add(`${s.name} 최솟값 (x=${fmtX(lo.x, cd.xType)}${xu})`, lo.y, lo.rows, unit, "num", yKey);
    add(`${s.name} 평균`, sum / p.length, p.flatMap((q) => q.rows).slice(0, 50), unit, "num", yKey);
    add(`${s.name} 데이터 개수`, p.length, [], "개", "num");
    if (p.length >= 2 && cd.xType !== "band") {
      const first = p[0], last = p[p.length - 1];
      add(`${s.name} 처음 값`, first.y, first.rows, unit, "num", yKey);
      add(`${s.name} 마지막 값`, last.y, last.rows, unit, "num", yKey);
      if (first.y !== 0) add(`${s.name} 처음 대비 변화율`, ((last.y - first.y) / Math.abs(first.y)) * 100, [...first.rows, ...last.rows], "", "pct");
      const fit = linearFit(p.map((q) => q.x as number), p.map((q) => q.y));
      if (fit) {
        add(`${s.name} 추세선 기울기 (x 1${xu}당)`, fit.slope, [], unit ? `${unit}` : "", "raw");
        add(`${s.name} 추세선 R²`, fit.r2, [], "", "raw");
      }
    }
  }
  return facts;
}

export function fillFacts(template: string, facts: Fact[]): string {
  return template.replace(/\{(F\d+)\}/g, (m, id) => facts.find((f) => f.id === id)?.text ?? m);
}

export interface CheckResult { total: number; bad: { text: string; at: number }[]; unknownRefs: string[] }

/** Numbers that were typed into the sentence (not through {F#}) must equal some fact. */
export function checkNumbers(template: string, facts: Fact[]): CheckResult {
  const refs = [...template.matchAll(/\{(F\d+)\}/g)].map((m) => m[1]);
  const unknownRefs = refs.filter((r) => !facts.some((f) => f.id === r));
  const bare = template.replace(/\{F\d+\}/g, " ");
  const bad: CheckResult["bad"] = [];
  for (const m of bare.matchAll(/[-+]?\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    if (Number.isInteger(n) && n >= 1 && n <= 12 && /^\d+$/.test(m[0])) {
      const after = bare.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 2);
      if (/^(개|가지|번|월|단계|종|계열)/.test(after.trim())) continue;
    }
    const ok = facts.some((f) => {
      const tol = Math.max(Math.abs(f.value) * 0.01, 1e-9);
      return Math.abs(f.value - n) <= tol || Math.abs(Number(f.text.replace(/[^\d.-]/g, "")) - n) <= tol;
    });
    if (!ok) bad.push({ text: m[0], at: m.index ?? 0 });
  }
  return { total: refs.length + bad.length, bad, unknownRefs };
}
