import { viewOf } from "./ops";
import type { Agg, Column, Dataset, Doc, Row } from "./types";

// Okabe–Ito, safe for colour-vision deficiency. x/y highlighter colours never appear in a chart.
export const SERIES_COLORS = ["#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00", "#56B4E9", "#7A6A00", "#000000"];

export interface Pt { x: number | string; y: number; row: number; rows: number[] }
export interface Series { name: string; key: string; color: string; points: Pt[] }
export interface ChartData {
  series: Series[];
  xType: "linear" | "time" | "band";
  xCol: Column | null;
  yCols: Column[];
  colorCol: Column | null;
  excludedCount: number;
}

export function effectiveRows(ds: Dataset, doc: Doc): Row[] {
  const hasEdits = Object.keys(doc.edits).length > 0;
  if (!hasEdits) return ds.rows;
  return ds.rows.map((r) => {
    let o: Row | null = null;
    for (const c of ds.columns) {
      const k = `${r.__row}:${c.key}`;
      if (k in doc.edits) { o ??= { ...r }; o[c.key] = doc.edits[k]; }
    }
    return o ?? r;
  });
}

export function buildChartData(ds: Dataset, doc: Doc): ChartData {
  const { spec } = doc;
  const v = viewOf(ds, doc);
  const col = (k: string | null) => v.columns.find((c) => c.key === k) ?? null;
  const xCol = col(spec.x), colorCol = col(spec.color);
  const yCols = spec.y.map(col).filter((c): c is Column => !!c);
  const kept = v.rows;
  const xType: ChartData["xType"] = !xCol ? "band" : spec.mark === "bar" && xCol.type !== "date" ? "band" : xCol.type === "number" ? "linear" : xCol.type === "date" ? "time" : "band";
  const series: Series[] = [];
  const push = (name: string, key: string, rs: Row[], yKey: string) => {
    let pts: Pt[] = [];
    for (const r of rs) {
      const y = r[yKey];
      const xv = xCol ? r[xCol.key] : r.__row;
      if (typeof y !== "number" || xv == null) continue;
      pts.push({ x: xType === "band" ? String(xv) : (xv as number), y, row: r.__row, rows: (r.__members as unknown as number[] | undefined) ?? [r.__row] });
    }
    if (spec.agg !== "none" || (spec.mark === "bar" && xType === "band")) pts = aggregate(pts, spec.agg === "none" ? "sum" : spec.agg);
    if (xType !== "band") pts.sort((a, b) => (a.x as number) - (b.x as number));
    series.push({ name, key, color: SERIES_COLORS[series.length % SERIES_COLORS.length], points: pts });
  };
  if (colorCol && yCols[0]) {
    const groups = new Map<string, Row[]>();
    for (const r of kept) { const g = String(r[colorCol.key] ?? "(빈 칸)"); (groups.get(g) ?? groups.set(g, []).get(g)!).push(r); }
    for (const [g, rs] of groups) push(g, `${yCols[0].key}|${g}`, rs, yCols[0].key);
  } else {
    for (const y of yCols) push(y.name, y.key, kept, y.key);
  }
  return { series, xType, xCol, yCols, colorCol, excludedCount: Object.keys(doc.excluded).length };
}

function aggregate(pts: Pt[], agg: Agg): Pt[] {
  const m = new Map<string, Pt[]>();
  for (const p of pts) { const k = String(p.x); (m.get(k) ?? m.set(k, []).get(k)!).push(p); }
  return [...m.values()].map((g) => {
    const ys = g.map((p) => p.y);
    const y = agg === "mean" ? ys.reduce((a, b) => a + b, 0) / ys.length
      : agg === "count" ? ys.length
      : agg === "max" ? Math.max(...ys)
      : agg === "min" ? Math.min(...ys)
      : ys.reduce((a, b) => a + b, 0);
    return { x: g[0].x, y, row: g[0].row, rows: g.flatMap((p) => p.rows) };
  });
}

/** Largest-Triangle-Three-Buckets: keeps the shape of a long line with fewer points. */
export function lttb(pts: Pt[], threshold: number): Pt[] {
  if (pts.length <= threshold || threshold < 3) return pts;
  const out: Pt[] = [pts[0]];
  const every = (pts.length - 2) / (threshold - 2);
  let a = 0;
  for (let i = 0; i < threshold - 2; i++) {
    const s = Math.floor((i + 1) * every) + 1, e = Math.min(Math.floor((i + 2) * every) + 1, pts.length);
    let ax = 0, ay = 0;
    for (let j = s; j < e; j++) { ax += pts[j].x as number; ay += pts[j].y; }
    ax /= e - s || 1; ay /= e - s || 1;
    const rs = Math.floor(i * every) + 1, re = Math.floor((i + 1) * every) + 1;
    let max = -1, pick = rs;
    const px = pts[a].x as number, py = pts[a].y;
    for (let j = rs; j < re; j++) {
      const ar = Math.abs((px - ax) * (pts[j].y - py) - (px - (pts[j].x as number)) * (ay - py));
      if (ar > max) { max = ar; pick = j; }
    }
    out.push(pts[pick]); a = pick;
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function linearFit(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: syy === 0 ? 1 : (sxy * sxy) / (sxx * syy) };
}

export function fmt(n: number, digits = 3): string {
  if (!Number.isFinite(n)) return "-";
  const a = Math.abs(n);
  if (a >= 1e8) return `${trim(n / 1e8)}억`;
  if (a >= 1e5) return `${trim(n / 1e4)}만`;
  const d = a >= 100 ? 1 : a >= 1 ? digits - 1 : digits + 1;
  return n.toLocaleString("ko-KR", { maximumFractionDigits: d });
}
const trim = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 1 });

export function fmtDate(ms: number) {
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fmtX(v: number | string, xType: ChartData["xType"]) {
  if (typeof v === "string") return v;
  return xType === "time" ? fmtDate(v) : fmt(v);
}

/** Axis labels with one number of decimals for the whole axis (1.0, 1.2 … 3.0, not 1, 1.2 … 3). */
export function tickFormat(ticks: number[], log = false): (n: number) => string {
  if (log || ticks.length < 2 || ticks.some((t) => Math.abs(t) >= 1e5)) return (n) => fmt(n);
  const step = Math.abs(ticks[1] - ticks[0]);
  const d = step > 0 ? Math.min(6, Math.max(0, -Math.floor(Math.log10(step) + 1e-9))) : 0;
  return (n) => n.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });
}
