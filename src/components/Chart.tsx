import { scaleBand, scaleLinear, scaleLog, scaleTime } from "d3-scale";
import { line as d3line } from "d3-shape";
import { forwardRef, useMemo, useRef, useState } from "react";
import { describeOp } from "../lib/ops";
import { buildChartData, tickFormat, fmt, fmtDate, fmtX, linearFit, lttb, type ChartData, type Pt } from "../lib/chartdata";
import { amend, commit, getState, select, useStore } from "../lib/store";
import type { Annotation, Dataset, Doc, PointRef } from "../lib/types";

const INK = "#1E2328", PENCIL = "#5D656D", RULE = "#D9DCDD", ACTION = "#1F5FBF", RED = "#C8322A";
export const CHART_FONT = '"Wanted Sans Variable", "Wanted Sans", Pretendard, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

export interface View { x?: [number, number]; y?: [number, number] }
interface Props {
  ds: Dataset;
  doc: Doc;
  width: number;
  height: number;
  interactive?: boolean;
  view?: View;
  onView?: (v: View | undefined) => void;
  onHoverRow?: (row: number | null) => void;
  onEditText?: (field: "title" | "subtitle" | "xTitle" | "yTitle", rect: DOMRect) => void;
  mini?: boolean;
  /** 논문용: mono = 흑백 인쇄(선 모양·점 모양으로 구분), bare = 제목·출처 줄 없이 (그림 설명이 대신함) */
  paper?: { mono: boolean; bare: boolean };
}

const DASHES = ["", "6 3", "2 2.5", "9 3 2 3", "4 2 1 2", "1.5 3"];
const GRAYS = ["#1E2328", "#7A8087", "#B4B8BC", "#4A5056", "#D6D8DA", "#9A9FA4"];
type Shape = "circle" | "triangle" | "square" | "diamond" | "down" | "cross";
const SHAPES: Shape[] = ["circle", "triangle", "square", "diamond", "down", "cross"];
export function markerPath(shape: Shape, x: number, y: number, r: number): string {
  const k = r * 1.15;
  switch (shape) {
    case "circle": return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
    case "triangle": return `M${x},${y - k}L${x + k},${y + k * 0.8}L${x - k},${y + k * 0.8}Z`;
    case "down": return `M${x},${y + k}L${x + k},${y - k * 0.8}L${x - k},${y - k * 0.8}Z`;
    case "square": return `M${x - r},${y - r}h${2 * r}v${2 * r}h${-2 * r}Z`;
    case "diamond": return `M${x},${y - k}L${x + k},${y}L${x},${y + k}L${x - k},${y}Z`;
    case "cross": return `M${x - r},${y - r}L${x + r},${y + r}M${x + r},${y - r}L${x - r},${y + r}`;
  }
}

interface Proj { sx: number; sy: number; row: number; series: string; p: Pt }
type Drag =
  | { kind: "brush"; x0: number; y0: number; x1: number; y1: number; add: boolean; axis?: "x" | "y" }
  | { kind: "lasso"; pts: [number, number][]; add: boolean }
  | { kind: "ann"; id: string; startX: number; startY: number; orig: Annotation; moved: boolean }
  | { kind: "memo"; id: string; startX: number; startY: number; ox: number; oy: number; moved: boolean }
  | { kind: "pan"; startX: number; startY: number; view: Required<View> };

export const Chart = forwardRef<SVGSVGElement, Props>(function Chart({ ds, doc, width, height, interactive = false, view, onView, onHoverRow, onEditText, mini, paper }, ref) {
  const sel = useStore((s) => s.sel);
  const cd = useMemo(() => buildChartData(ds, doc), [ds, doc]);
  const { spec } = doc;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Proj | null>(null);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [livePos, setLivePos] = useState<Record<string, Partial<Annotation>>>({});
  const svgRef = useRef<SVGSVGElement | null>(null);
  const spaceRef = useRef(false);

  const mono = !!paper?.mono, bare = !!paper?.bare;
  const visible = cd.series.filter((s) => !spec.hidden.includes(s.key)).map((s, i) => (mono ? { ...s, color: spec.mark === "bar" ? GRAYS[i % GRAYS.length] : INK } : s));
  const seriesIx = (key: string) => visible.findIndex((v) => v.key === key);
  const showTitle = !bare && !!spec.title, showSub = !bare && !!spec.subtitle;
  const direct = !mini && spec.legend === "direct" && visible.length > 1 && visible.length <= 4 && spec.mark !== "bar" && cd.xType !== "band";
  const topLegend = !mini && visible.length > 1 && !direct && spec.legend !== "none";
  const M = mini
    ? { top: 6, right: 6, bottom: 6, left: 6 }
    : { top: (bare ? 8 : 20) + (showTitle ? 26 : 0) + (showSub ? 20 : 0) + (topLegend ? 26 : 0) + 12, right: direct ? 120 : 28, bottom: bare ? 52 : 74, left: 68 };
  const iw = Math.max(40, width - M.left - M.right), ih = Math.max(40, height - M.top - M.bottom);

  // ---------- scales ----------
  const allPts = visible.flatMap((s) => s.points);
  const xs = useMemo(() => {
    if (cd.xType === "band") {
      const dom = [...new Set(allPts.map((p) => String(p.x)))];
      return { band: scaleBand<string>().domain(dom).range([0, iw]).padding(0.2) };
    }
    let lo = Infinity, hi = -Infinity;
    for (const p of allPts) { const v = p.x as number; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (lo === hi) { lo -= 1; hi += 1; }
    const d0 = view?.x?.[0] ?? spec.xMin ?? lo, d1 = view?.x?.[1] ?? spec.xMax ?? hi;
    const s = cd.xType === "time" ? scaleTime().domain([new Date(d0), new Date(d1)]).range([0, iw]) : scaleLinear().domain([d0, d1]).range([0, iw]);
    if (!view?.x && spec.xMin == null && spec.xMax == null && cd.xType === "linear") (s as ReturnType<typeof scaleLinear>).nice();
    return { lin: s as unknown as ((v: number | Date) => number) & { invert(px: number): number | Date; ticks(n: number): (number | Date)[]; domain(): (number | Date)[] } };
  }, [cd.xType, allPts, iw, view?.x, spec.xMin, spec.xMax]);

  const ys = useMemo(() => {
    let lo = Infinity, hi = -Infinity;
    for (const p of allPts) { if (p.y < lo) lo = p.y; if (p.y > hi) hi = p.y; }
    for (const a of doc.annotations) if (a.kind === "hline" && a.y != null) { lo = Math.min(lo, a.y); hi = Math.max(hi, a.y); }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (spec.mark === "bar") lo = Math.min(0, lo);
    if (lo === hi) { lo -= 1; hi += 1; }
    const d0 = view?.y?.[0] ?? spec.yMin ?? lo, d1 = view?.y?.[1] ?? spec.yMax ?? hi;
    if (spec.logY && d0 > 0) return scaleLog().domain([d0, d1]).range([ih, 0]).nice();
    const s = scaleLinear().domain([d0, d1]).range([ih, 0]);
    return view?.y || spec.yMin != null || spec.yMax != null ? s : s.nice();
  }, [allPts, ih, view?.y, spec.yMin, spec.yMax, spec.logY, spec.mark, doc.annotations]);

  const X = (v: number | string): number => (xs.band ? (xs.band(String(v)) ?? 0) + xs.band.bandwidth() / 2 : xs.lin!(cd.xType === "time" ? new Date(v as number) : (v as number)));
  const invX = (px: number): number => (xs.band ? NaN : +xs.lin!.invert(px));

  const barW = xs.band ? xs.band.bandwidth() / Math.max(1, visible.length) : 0;
  const proj: Proj[] = useMemo(() => {
    const out: Proj[] = [];
    visible.forEach((s, si) => {
      const pts = spec.mark === "line" && cd.xType !== "band" ? lttb(s.points, Math.max(400, Math.floor(iw * 1.5))) : s.points;
      for (const p of pts) {
        let sx = X(p.x);
        if (spec.mark === "bar" && xs.band) sx = (xs.band(String(p.x)) ?? 0) + barW * si + barW / 2;
        out.push({ sx, sy: ys(p.y) as number, row: p.row, series: s.key, p });
      }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, xs, ys, spec.mark, barW, iw]);

  const selSet = useMemo(() => new Set(sel.points.map((p) => `${p.row}|${p.series}`)), [sel.points]);
  const hl = spec.highlight.length ? new Set(spec.highlight) : null;
  const many = proj.length > 5000;

  // ---------- interaction ----------
  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const r = (svgRef.current as SVGSVGElement).getBoundingClientRect();
    return [e.clientX - r.left - M.left, e.clientY - r.top - M.top] as [number, number];
  };
  const inPlot = (x: number, y: number) => x >= 0 && x <= iw && y >= 0 && y <= ih;

  function finishSelection(refs: PointRef[], add: boolean) {
    const prev = add ? getState().sel.points : [];
    const map = new Map(prev.map((p) => [`${p.row}|${p.series}`, p]));
    for (const r of refs) map.set(`${r.row}|${r.series}`, r);
    select({ points: [...map.values()] });
  }

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive || e.button !== 0) return;
    const [x, y] = local(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (spaceRef.current && !xs.band) {
      const xd = xs.lin!.domain().map(Number) as [number, number];
      setDrag({ kind: "pan", startX: x, startY: y, view: { x: xd, y: ys.domain() as [number, number] } });
      return;
    }
    const t = e.target as Element;
    const annId = t.closest("[data-ann]")?.getAttribute("data-ann");
    if (annId) {
      const a = doc.annotations.find((q) => q.id === annId)!;
      select({ annotation: annId });
      setDrag({ kind: "ann", id: annId, startX: x, startY: y, orig: a, moved: false });
      return;
    }
    const memoId = t.closest("[data-memo]")?.getAttribute("data-memo");
    if (memoId) {
      const m = doc.memos.find((q) => q.id === memoId)!;
      select({ memo: memoId });
      setDrag({ kind: "memo", id: memoId, startX: x, startY: y, ox: m.x, oy: m.y, moved: false });
      return;
    }
    const seriesKey = t.closest("[data-series]")?.getAttribute("data-series");
    if (seriesKey) {
      const s = visible.find((v) => v.key === seriesKey);
      if (s) select({ series: seriesKey, points: s.points.map((p) => ({ row: p.row, series: s.key })) });
      return;
    }
    const pr = t.closest("[data-pt]")?.getAttribute("data-pt");
    if (pr) {
      const [row, series] = [Number(pr.split("|")[0]), pr.slice(pr.indexOf("|") + 1)];
      const key = `${row}|${series}`;
      if (e.ctrlKey || e.metaKey) select({ points: getState().sel.points.filter((p) => `${p.row}|${p.series}` !== key) });
      else finishSelection([{ row, series }], e.shiftKey);
      return;
    }
    const add = e.shiftKey;
    if (y > ih && y < ih + 40 && x >= 0 && x <= iw) { setDrag({ kind: "brush", x0: x, y0: 0, x1: x, y1: ih, add, axis: "x" }); return; }
    if (x < 0 && x > -60 && y >= 0 && y <= ih) { setDrag({ kind: "brush", x0: 0, y0: y, x1: iw, y1: y, add, axis: "y" }); return; }
    if (!inPlot(x, y)) { select({}); return; }
    if (e.altKey) setDrag({ kind: "lasso", pts: [[x, y]], add });
    else setDrag({ kind: "brush", x0: x, y0: y, x1: x, y1: y, add });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive) return;
    const [x, y] = local(e);
    if (!drag) {
      const t = (e.target as Element).closest("[data-pt]")?.getAttribute("data-pt");
      const h = t ? proj.find((p) => `${p.row}|${p.series}` === t) ?? null : null;
      if (h?.row !== hover?.row || h?.series !== hover?.series) { setHover(h); onHoverRow?.(h?.row ?? null); }
      return;
    }
    if (drag.kind === "brush") {
      if (drag.axis === "x") setDrag({ ...drag, x1: clamp(x, 0, iw) });
      else if (drag.axis === "y") setDrag({ ...drag, y1: clamp(y, 0, ih) });
      else setDrag({ ...drag, x1: clamp(x, 0, iw), y1: clamp(y, 0, ih) });
    } else if (drag.kind === "lasso") {
      setDrag({ ...drag, pts: [...drag.pts, [clamp(x, 0, iw), clamp(y, 0, ih)]] });
    } else if (drag.kind === "pan") {
      const dx = x - drag.startX, dy = y - drag.startY;
      const kx = (drag.view.x[1] - drag.view.x[0]) / iw, ky = (drag.view.y[1] - drag.view.y[0]) / ih;
      onView?.({ x: [drag.view.x[0] - dx * kx, drag.view.x[1] - dx * kx], y: [drag.view.y[0] + dy * ky, drag.view.y[1] + dy * ky] });
    } else if (drag.kind === "ann") {
      const a = drag.orig, dx = x - drag.startX, dy = y - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !drag.moved) return;
      const patch: Partial<Annotation> = {};
      const g: { x?: number; y?: number } = {};
      if (a.kind === "note" || a.kind === "label") {
        // move the label; snap to plot edges and to other notes
        const ax = a.x != null && !xs.band ? X(a.x) : 0, ay = a.y != null ? (ys(a.y) as number) : 0;
        let nx = ax + (a.dx ?? 0) + dx, ny = ay + (a.dy ?? 0) + dy;
        const targetsX = [0, iw, ...doc.annotations.filter((o) => o.id !== a.id && (o.kind === "note" || o.kind === "label")).map((o) => (o.x != null && !xs.band ? X(o.x) : 0) + (o.dx ?? 0))];
        const targetsY = [0, ih, ...doc.annotations.filter((o) => o.id !== a.id && (o.kind === "note" || o.kind === "label")).map((o) => (o.y != null ? (ys(o.y) as number) : 0) + (o.dy ?? 0))];
        for (const t of targetsX) if (Math.abs(nx - t) < 6) { nx = t; g.x = t; break; }
        for (const t of targetsY) if (Math.abs(ny - t) < 6) { ny = t; g.y = t; break; }
        patch.dx = nx - ax; patch.dy = ny - ay;
      } else if (a.kind === "hline") {
        patch.y = +ys.invert((ys(a.y!) as number) + dy);
      } else if ((a.kind === "vline" || a.kind === "band") && !xs.band) {
        const nx = invX(X(a.x!) + dx);
        patch.x = nx;
        if (a.kind === "band" && a.x2 != null) patch.x2 = invX(X(a.x2) + dx);
      }
      setGuides(g);
      setLivePos({ [a.id]: patch });
      setDrag({ ...drag, moved: true });
    } else if (drag.kind === "memo") {
      const dx = x - drag.startX, dy = y - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !drag.moved) return;
      const m = doc.memos.find((q) => q.id === drag.id)!;
      const nx = xs.band ? m.x : invX(X(drag.ox) + dx);
      setLivePos({ [drag.id]: { x: nx, y: +ys.invert((ys(drag.oy) as number) + dy) } });
      setDrag({ ...drag, moved: true });
    }
  };

  const onPointerUp = () => {
    if (!drag) return;
    if (drag.kind === "brush") {
      const [x0, x1] = [Math.min(drag.x0, drag.x1), Math.max(drag.x0, drag.x1)];
      const [y0, y1] = [Math.min(drag.y0, drag.y1), Math.max(drag.y0, drag.y1)];
      if (x1 - x0 < 3 && y1 - y0 < 3 && !drag.axis) select({});
      else finishSelection(proj.filter((p) => p.sx >= x0 && p.sx <= x1 && p.sy >= y0 && p.sy <= y1).map((p) => ({ row: p.row, series: p.series })), drag.add);
    } else if (drag.kind === "lasso" && drag.pts.length > 3) {
      finishSelection(proj.filter((p) => inPoly(p.sx, p.sy, drag.pts)).map((p) => ({ row: p.row, series: p.series })), drag.add);
    } else if (drag.kind === "ann" && drag.moved) {
      const patch = livePos[drag.id];
      commit(labelForMove(drag.orig.kind), (d) => ({ ...d, annotations: d.annotations.map((a) => (a.id === drag.id ? { ...a, ...patch } : a)) }), { keepSel: true });
    } else if (drag.kind === "memo" && drag.moved) {
      const patch = livePos[drag.id];
      commit("메모 핀 옮김", (d) => ({ ...d, memos: d.memos.map((m) => (m.id === drag.id ? { ...m, ...(patch as object) } : m)) }), { keepSel: true });
    }
    setDrag(null); setGuides({}); setLivePos({});
  };

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (!interactive || xs.band || !onView) return;
    const [x, y] = local(e);
    if (!inPlot(x, y)) return;
    const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    const xd = xs.lin!.domain().map(Number), yd = ys.domain() as number[];
    const cx = +xs.lin!.invert(x), cy = +ys.invert(y);
    onView({ x: [cx - (cx - xd[0]) * k, cx + (xd[1] - cx) * k], y: [cy - (cy - yd[0]) * k, cy + (yd[1] - cy) * k] });
  };

  // ---------- render helpers ----------
  const ann = (a: Annotation): Annotation => ({ ...a, ...(livePos[a.id] ?? {}) });
  const xTicks = xs.band ? xs.band.domain().filter((_, i, arr) => arr.length <= 16 || i % Math.ceil(arr.length / 16) === 0) : xs.lin!.ticks(Math.max(2, Math.floor(iw / 90)));
  const yTicks = (ys.ticks as (n: number) => number[])(Math.max(2, Math.floor(ih / 50)));
  const yFmt = tickFormat(yTicks, !!spec.logY);
  const xFmt = tickFormat(xs.band || cd.xType === "time" ? [] : (xTicks as number[]));
  const sourceLine = `자료: ${ds.fileName} ${ds.sheetName} ${rangeLabel(ds)}${cd.excludedCount ? ` · ${cd.excludedCount}개 점 제외(${[...new Set(Object.values(doc.excluded))].slice(0, 2).join(", ")})` : ""}${doc.ops?.length ? ` · ${doc.ops.slice(0, 3).map((o) => describeOp(o, ds.columns)).join(", ")}${doc.ops.length > 3 ? ` 외 ${doc.ops.length - 3}개` : ""}` : ""}`;

  return (
    <svg
      ref={(el) => { svgRef.current = el; if (typeof ref === "function") ref(el); else if (ref) ref.current = el; }}
      width={width} height={height} viewBox={`0 0 ${width} ${height}`}
      role="img" aria-label={`${spec.title}. ${markName(spec.mark)}, x축 ${spec.xTitle}, y축 ${spec.yTitle}, 계열 ${visible.length}개, 점 ${allPts.length}개`}
      style={{ fontFamily: CHART_FONT, userSelect: "none", touchAction: "none", display: "block", cursor: drag?.kind === "pan" ? "grabbing" : undefined }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => { if (!drag) { setHover(null); onHoverRow?.(null); } }}
      onWheel={onWheel}
      onKeyDown={(e) => { if (e.key === " ") spaceRef.current = true; }} onKeyUp={(e) => { if (e.key === " ") spaceRef.current = false; }}
      tabIndex={interactive ? 0 : -1}
      data-chart-root=""
    >
      <rect width={width} height={height} fill="#FFFFFF" />
      {!mini && (
        <g transform="translate(20,0)">
          {showTitle && <text x={0} y={34} fontSize={20} fontWeight={650} fill={INK} style={{ cursor: interactive ? "text" : undefined }} onDoubleClick={(e) => onEditText?.("title", (e.target as SVGTextElement).getBoundingClientRect())}>{spec.title}</text>}
          {showSub && <text x={0} y={showTitle ? 58 : 34} fontSize={13} fill={PENCIL} onDoubleClick={(e) => onEditText?.("subtitle", (e.target as SVGTextElement).getBoundingClientRect())}>{spec.subtitle}</text>}
          {topLegend && (
            <g transform={`translate(0,${M.top - 26})`}>
              {visible.reduce<{ x: number; el: React.ReactNode[] }>((acc, s) => {
                const sw = mono && spec.mark !== "bar" ? 26 : 12;
                const w = sw + 10 + s.name.length * 12;
                const ix = seriesIx(s.key);
                acc.el.push(
                  <g key={s.key} transform={`translate(${acc.x},0)`} data-series={s.key} style={{ cursor: interactive ? "pointer" : undefined }}>
                    {mono && spec.mark !== "bar" ? (
                      <>
                        {spec.mark === "line" && <line x1={0} x2={sw} y1={-4} y2={-4} stroke={INK} strokeWidth={1.5} strokeDasharray={DASHES[ix % DASHES.length]} />}
                        <path d={markerPath(SHAPES[ix % SHAPES.length], sw / 2, -4, 3.5)} fill={SHAPES[ix % SHAPES.length] === "cross" ? "none" : INK} stroke={INK} strokeWidth={SHAPES[ix % SHAPES.length] === "cross" ? 1.5 : 0} />
                      </>
                    ) : <rect width={12} height={12} y={-10} rx={2} fill={s.color} stroke={mono ? INK : "none"} strokeWidth={mono ? 0.75 : 0} />}
                    <text x={sw + 6} y={0} fontSize={12} fill={INK}>{s.name}</text>
                  </g>,
                );
                acc.x += w;
                return acc;
              }, { x: 0, el: [] }).el}
            </g>
          )}
        </g>
      )}
      <g transform={`translate(${M.left},${M.top})`}>
        {/* grid + axes */}
        {!mini && yTicks.map((t) => (
          <g key={t} transform={`translate(0,${ys(t)})`}>
            <line x1={0} x2={iw} stroke={RULE} strokeWidth={t === 0 ? 1 : 0.75} />
            <text x={-8} dy="0.32em" textAnchor="end" fontSize={12} fill={PENCIL} style={{ fontVariantNumeric: "tabular-nums" }}>{yFmt(t)}</text>
          </g>
        ))}
        {!mini && (
          <>
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke={INK} />
            {xTicks.map((t, i) => {
              const v = t instanceof Date ? t.getTime() : t;
              const px = xs.band ? X(String(t)) : xs.lin!(t as number);
              return (
                <g key={i} transform={`translate(${px},${ih})`}>
                  <line y2={5} stroke={INK} />
                  <text y={20} textAnchor="middle" fontSize={12} fill={PENCIL} style={{ fontVariantNumeric: "tabular-nums" }}>{typeof v === "number" ? (cd.xType === "time" ? fmtDate(v) : xFmt(v)) : cut(String(v), 10)}</text>
                </g>
              );
            })}
            <text x={iw / 2} y={ih + 44} textAnchor="middle" fontSize={13} fill={INK} onDoubleClick={(e) => onEditText?.("xTitle", (e.target as SVGTextElement).getBoundingClientRect())} style={{ cursor: interactive ? "text" : undefined }}>{spec.xTitle}</text>
            <text transform={`translate(${-52},${ih / 2}) rotate(-90)`} textAnchor="middle" fontSize={13} fill={INK} onDoubleClick={(e) => onEditText?.("yTitle", (e.target as SVGTextElement).getBoundingClientRect())} style={{ cursor: interactive ? "text" : undefined }}>{spec.yTitle}</text>
          </>
        )}

        <defs><clipPath id={`clip-${ds.id}-${mini ? "m" : "f"}`}><rect width={iw} height={ih + 1} /></clipPath></defs>
        <g clipPath={`url(#clip-${ds.id}-${mini ? "m" : "f"})`}>
          {/* bands + reference lines under the data */}
          {doc.annotations.map(ann).filter((a) => a.kind === "band" && a.x != null && a.x2 != null && !xs.band).map((a) => (
            <g key={a.id} data-ann={a.id} style={{ cursor: interactive ? "move" : undefined }}>
              <rect x={Math.min(X(a.x!), X(a.x2!))} width={Math.abs(X(a.x2!) - X(a.x!))} y={0} height={ih} fill="#1E2328" opacity={0.06} stroke={sel.annotation === a.id ? ACTION : "none"} strokeWidth={2} />
              {a.text && <text x={Math.min(X(a.x!), X(a.x2!)) + 6} y={14} fontSize={12} fill={PENCIL}>{a.text}</text>}
            </g>
          ))}

          {/* data */}
          {spec.mark === "line" && cd.xType !== "band" && visible.map((s) => {
            const pts = proj.filter((p) => p.series === s.key);
            const d = d3line<Proj>().x((p) => p.sx).y((p) => p.sy)(pts) ?? "";
            return <path key={s.key} d={d} fill="none" stroke={s.color} strokeWidth={mini ? 1.5 : mono ? 1.5 : 2} strokeDasharray={mono ? DASHES[seriesIx(s.key) % DASHES.length] : undefined} opacity={hl ? 0.35 : 1} data-series={s.key} style={{ cursor: interactive ? "pointer" : undefined }} />;
          })}
          {spec.mark === "bar" && xs.band && proj.map((p) => {
            const s = visible.find((v) => v.key === p.series)!;
            const y0 = ys(Math.max(0, (ys.domain() as number[])[0])) as number;
            const isSel = selSet.has(`${p.row}|${p.series}`);
            return (
              <rect key={`${p.row}|${p.series}|${p.p.x}`} data-pt={`${p.row}|${p.series}`} x={p.sx - barW / 2 + 1} width={Math.max(1, barW - 2)} y={Math.min(p.sy, y0)} height={Math.abs(y0 - p.sy)}
                fill={s.color} opacity={hl && !p.p.rows.some((r) => hl.has(r)) ? 0.25 : 1} stroke={isSel ? ACTION : mono ? INK : "none"} strokeWidth={isSel ? 2.5 : mono ? 0.75 : 0} />
            );
          })}
          {spec.mark !== "bar" && (many ? (
            visible.map((s) => (
              <path key={s.key} fill={s.color} opacity={0.6} d={proj.filter((p) => p.series === s.key).map((p) => `M${p.sx - 1.5},${p.sy}a1.5,1.5 0 1,0 3,0a1.5,1.5 0 1,0 -3,0`).join("")} />
            ))
          ) : (
            proj.filter((p) => spec.mark === "point" || proj.length < 300 || selSet.has(`${p.row}|${p.series}`)).map((p) => {
              const s = visible.find((v) => v.key === p.series)!;
              const isSel = selSet.has(`${p.row}|${p.series}`);
              const dim = hl && !p.p.rows.some((r) => hl.has(r));
              if (mono) {
                const shape = SHAPES[seriesIx(s.key) % SHAPES.length];
                return <path key={`${p.row}|${p.series}`} d={markerPath(shape, p.sx, p.sy, spec.mark === "line" ? 2.6 : 3.2)} fill={shape === "cross" ? "none" : INK} stroke={INK} strokeWidth={shape === "cross" ? 1.4 : 0} />;
              }
              return (
                <circle key={`${p.row}|${p.series}`} data-pt={`${p.row}|${p.series}`} cx={p.sx} cy={p.sy} r={mini ? 1.6 : isSel ? 5 : spec.mark === "line" ? 3 : 4}
                  fill={s.color} fillOpacity={dim ? 0.2 : 0.9} stroke={isSel ? ACTION : "#fff"} strokeWidth={isSel ? 2.5 : 1} />
              );
            })
          ))}

          {/* trend lines and reference lines above data */}
          {doc.annotations.map(ann).map((a) => {
            const on = sel.annotation === a.id;
            if (a.kind === "hline" && a.y != null) {
              const y = ys(a.y) as number;
              return (
                <g key={a.id} data-ann={a.id} style={{ cursor: interactive ? "ns-resize" : undefined }}>
                  <line x1={0} x2={iw} y1={y} y2={y} stroke="transparent" strokeWidth={12} />
                  <line x1={0} x2={iw} y1={y} y2={y} stroke={on ? ACTION : INK} strokeDasharray="4 3" strokeWidth={on ? 2 : 1.25} />
                  <text x={iw - 4} y={y - 6} textAnchor="end" fontSize={12} fill={INK}>{a.text ?? fmt(a.y)}</text>
                </g>
              );
            }
            if (a.kind === "vline" && a.x != null && !xs.band) {
              const x = X(a.x);
              return (
                <g key={a.id} data-ann={a.id} style={{ cursor: interactive ? "ew-resize" : undefined }}>
                  <line x1={x} x2={x} y1={0} y2={ih} stroke="transparent" strokeWidth={12} />
                  <line x1={x} x2={x} y1={0} y2={ih} stroke={on ? ACTION : INK} strokeDasharray="4 3" strokeWidth={on ? 2 : 1.25} />
                  <text x={x + 6} y={14} fontSize={12} fill={INK}>{a.text ?? fmtX(a.x, cd.xType)}</text>
                </g>
              );
            }
            if (a.kind === "trend" && !xs.band) {
              const pts = trendPoints(cd, a);
              const fit = linearFit(pts.map((p) => p.x as number), pts.map((p) => p.y));
              if (!fit || pts.length < 2) return null;
              const xa = Math.min(...pts.map((p) => p.x as number)), xb = Math.max(...pts.map((p) => p.x as number));
              const y1 = fit.intercept + fit.slope * xa, y2 = fit.intercept + fit.slope * xb;
              return (
                <g key={a.id} data-ann={a.id}>
                  <line x1={X(xa)} x2={X(xb)} y1={ys(y1) as number} y2={ys(y2) as number} stroke="transparent" strokeWidth={12} />
                  <line x1={X(xa)} x2={X(xb)} y1={ys(y1) as number} y2={ys(y2) as number} stroke={on ? ACTION : INK} strokeWidth={on ? 2.5 : 1.5} />
                  <text x={X(xb) - 4} y={(ys(y2) as number) - 8} textAnchor="end" fontSize={12} fill={INK}>{a.text ?? `추세선 R² ${fit.r2.toFixed(3)}`}</text>
                </g>
              );
            }
            return null;
          })}
        </g>

        {/* notes (outside the clip so they can sit in the margin) */}
        {doc.annotations.map(ann).filter((a) => a.kind === "note" || a.kind === "label").map((a) => {
          const ax = a.x != null && !xs.band ? X(a.x) : iw / 2, ay = a.y != null ? (ys(a.y) as number) : ih / 2;
          const lx = ax + (a.dx ?? 0), ly = ay + (a.dy ?? -24);
          const on = sel.annotation === a.id;
          const text = a.text ?? "";
          const w = Math.max(24, measure(text) + 12);
          const overlap = !mini && proj.some((p) => p.sx > lx - 4 && p.sx < lx + w && p.sy > ly - 16 && p.sy < ly + 6);
          return (
            <g key={a.id} data-ann={a.id} style={{ cursor: interactive ? "move" : undefined }}
              onDoubleClick={() => { if (!interactive) return; const t = window.prompt("메모 글자", a.text ?? ""); if (t != null && t !== a.text) commit("메모 글자 고침", (d) => ({ ...d, annotations: d.annotations.map((q) => (q.id === a.id ? { ...q, text: t } : q)) }), { keepSel: true }); }}>
              {a.kind === "note" && (Math.abs(a.dx ?? 0) + Math.abs(a.dy ?? 0) > 10) && <line x1={ax} y1={ay} x2={lx + 4} y2={ly - 4} stroke={INK} strokeWidth={1} />}
              {a.kind === "note" && <circle cx={ax} cy={ay} r={2.5} fill={INK} />}
              <rect x={lx - 2} y={ly - 15} width={w} height={20} rx={2} fill="#fff" fillOpacity={0.92} stroke={overlap ? RED : on ? ACTION : "transparent"} strokeWidth={on || overlap ? 1.5 : 0} />
              <text x={lx + 4} y={ly} fontSize={12} fill={INK}>{text}</text>
            </g>
          );
        })}

        {/* memo pins */}
        {!mini && doc.memos.map((m, i) => {
          const mm = { ...m, ...(livePos[m.id] ?? {}) } as typeof m;
          const px = xs.band ? iw - 12 : X(mm.x), py = ys(mm.y) as number;
          return (
            <g key={m.id} data-memo={m.id} transform={`translate(${px},${py})`} style={{ cursor: interactive ? "move" : undefined }}>
              <title>{m.text}</title>
              <circle r={9} fill={sel.memo === m.id ? ACTION : INK} />
              <text textAnchor="middle" dy="0.35em" fontSize={11} fontWeight={650} fill="#fff">{i + 1}</text>
            </g>
          );
        })}

        {/* direct labels */}
        {direct && visible.map((s, i) => {
          const last = proj.filter((p) => p.series === s.key).at(-1);
          if (!last) return null;
          const others = visible.slice(0, i).map((o) => proj.filter((p) => p.series === o.key).at(-1)?.sy ?? -99);
          let y = last.sy;
          for (const o of others) if (Math.abs(o - y) < 14) y = o + 14;
          return (
            <text key={s.key} data-series={s.key} x={iw + 8} y={y} dy="0.32em" fontSize={12} fontWeight={500} fill={s.color} style={{ cursor: interactive ? "pointer" : undefined }}>
              {cut(s.name, 12)}
            </text>
          );
        })}

        {/* selection overlay */}
        {drag?.kind === "brush" && (
          <rect x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} fill={ACTION} fillOpacity={0.08} stroke={ACTION} strokeDasharray="4 3" />
        )}
        {drag?.kind === "lasso" && <path d={`M${drag.pts.map((p) => p.join(",")).join("L")}Z`} fill={ACTION} fillOpacity={0.08} stroke={ACTION} strokeDasharray="4 3" />}
        {guides.x != null && <line x1={guides.x} x2={guides.x} y1={-M.top} y2={ih + 40} stroke={ACTION} strokeWidth={1} />}
        {guides.y != null && <line x1={-M.left} x2={iw + M.right} y1={guides.y} y2={guides.y} stroke={ACTION} strokeWidth={1} />}

        {hover && !drag && (
          <g transform={`translate(${Math.min(hover.sx + 12, iw - 150)},${Math.max(hover.sy - 46, 0)})`} pointerEvents="none">
            <rect width={150} height={42} rx={4} fill={INK} />
            <text x={8} y={17} fontSize={12} fill="#fff">{cut(visible.find((s) => s.key === hover.series)?.name ?? "", 14)} · {hover.row + 1}행</text>
            <text x={8} y={33} fontSize={12} fill="#fff" style={{ fontVariantNumeric: "tabular-nums" }}>x {fmtX(hover.p.x, cd.xType)}  y {fmt(hover.p.y)}</text>
          </g>
        )}
      </g>
      {!mini && !bare && <text x={20} y={height - 12} fontSize={12} fill={PENCIL}>{sourceLine}</text>}
    </svg>
  );
});

export function trendPoints(cd: ChartData, a: Annotation): Pt[] {
  const rows = a.rows ? new Set(a.rows) : null;
  const s = a.series ? cd.series.filter((q) => q.key === a.series) : cd.series.slice(0, 1);
  return s.flatMap((q) => q.points).filter((p) => !rows || rows.has(p.row));
}

const labelForMove = (k: Annotation["kind"]) => (k === "note" || k === "label" ? "메모 옮김" : k === "hline" ? "가로 기준선 옮김" : k === "vline" ? "세로 기준선 옮김" : "구간 옮김");
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const markName = (m: string) => (m === "line" ? "선그래프" : m === "bar" ? "막대그래프" : "산점도");
function measure(s: string) { let w = 0; for (const ch of s) w += ch > "\u1100" ? 12.5 : 7; return w; }
function inPoly(x: number, y: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function rangeLabel(ds: Dataset) {
  const L = (i: number) => ds.columns.find((c) => +c.key.slice(1) === i)?.letter ?? String.fromCharCode(65 + i);
  return `${L(ds.region.left)}${ds.region.top + 1}:${L(ds.region.right)}${ds.region.bottom + 1}`;
}

/** Inline title edit commits on blur/Enter; while typing only the current step changes. */
export function setSpecText(field: "title" | "subtitle" | "xTitle" | "yTitle", value: string) {
  amend((d) => ({ ...d, spec: { ...d.spec, [field]: value } }));
}
