import type { Agg, Column, Dataset, Doc, Row } from "./types";

// Fixed data commands. The AI only ever emits these as JSON; nothing it writes is executed as code.
export type Cmp = "==" | "!=" | ">" | ">=" | "<" | "<=" | "contains" | "notcontains";
export type Op =
  | { id: string; kind: "filter"; col: string; cmp: Cmp; value: string | number }
  | { id: string; kind: "range"; col: string; min: number | null; max: number | null }
  | { id: string; kind: "sort"; col: string; desc: boolean }
  | { id: string; kind: "group"; by: string[]; agg: Exclude<Agg, "none">; cols: string[] }
  | { id: string; kind: "derive"; name: string; expr: string; unit?: string; by?: string | null }
  | { id: string; kind: "pivot"; index: string; columns: string; values: string; agg: Exclude<Agg, "none"> };

export const AGG_KO: Record<Exclude<Agg, "none">, string> = { mean: "평균", sum: "합계", count: "개수", max: "최댓값", min: "최솟값" };
const CMP_KO: Record<Cmp, string> = { "==": "=", "!=": "≠", ">": ">", ">=": "≥", "<": "<", "<=": "≤", contains: "포함", notcontains: "빼고" };

export const deriveKey = (name: string) => `n_${name.trim()}`;
export const pivotKey = (v: string) => `p_${v}`;

/** One short Korean line per command, for the flow panel and the AI's 작업 흐름. */
export function describeOp(op: Op, cols: Column[]): string {
  const n = (k: string) => cols.find((c) => c.key === k)?.name ?? k;
  switch (op.kind) {
    case "filter": return `${n(op.col)} ${CMP_KO[op.cmp]} ${op.value}인 행만`;
    case "range": return `${n(op.col)} ${op.min ?? ""}~${op.max ?? ""}만`;
    case "sort": return `${n(op.col)} ${op.desc ? "큰 순" : "작은 순"} 정렬`;
    case "group": return `${op.by.map(n).join("·")}별 ${op.cols.map(n).join("·")} ${AGG_KO[op.agg]}`;
    case "derive": return `새 열 ${op.name} = ${readableExpr(op.expr)}${op.by ? ` (${n(op.by)}별로)` : ""}`;
    case "pivot": return `${n(op.columns)}마다 열로 펼치기 (${n(op.values)} ${AGG_KO[op.agg]})`;
  }
}

function agg(vals: number[], a: Exclude<Agg, "none">): number | null {
  if (a === "count") return vals.length;
  if (!vals.length) return null;
  if (a === "sum") return vals.reduce((s, v) => s + v, 0);
  if (a === "mean") return vals.reduce((s, v) => s + v, 0) / vals.length;
  return a === "max" ? Math.max(...vals) : Math.min(...vals);
}
const members = (r: Row) => (r.__members as unknown as number[] | undefined) ?? [r.__row];

/** Applies the commands in order. Throws a Korean message naming the first command that cannot run. */
export function runOps(columns: Column[], rows: Row[], ops: Op[]): { columns: Column[]; rows: Row[] } {
  let cols = columns, rs = rows;
  for (const op of ops) {
    const need = (k: string) => { const c = cols.find((x) => x.key === k); if (!c) throw new Error(`「${describeOp(op, cols)}」: 없는 열이에요 (${k})`); return c; };
    switch (op.kind) {
      case "filter": {
        const c = need(op.col);
        const num = typeof op.value === "number" ? op.value : Number(op.value);
        rs = rs.filter((r) => {
          const v = r[c.key];
          if (op.cmp === "contains" || op.cmp === "notcontains") return String(v ?? "").includes(String(op.value)) === (op.cmp === "contains");
          if (typeof v === "number" && !Number.isNaN(num) && String(op.value).trim() !== "") {
            return op.cmp === "==" ? v === num : op.cmp === "!=" ? v !== num : op.cmp === ">" ? v > num : op.cmp === ">=" ? v >= num : op.cmp === "<" ? v < num : v <= num;
          }
          const s = String(v ?? ""), t = String(op.value);
          return op.cmp === "==" ? s === t : op.cmp === "!=" ? s !== t : op.cmp === ">" ? s > t : op.cmp === ">=" ? s >= t : op.cmp === "<" ? s < t : s <= t;
        });
        break;
      }
      case "range": {
        const c = need(op.col);
        rs = rs.filter((r) => { const v = r[c.key]; return typeof v === "number" && (op.min == null || v >= op.min) && (op.max == null || v <= op.max); });
        break;
      }
      case "sort": {
        const c = need(op.col);
        rs = [...rs].sort((a, b) => {
          const x = a[c.key], y = b[c.key];
          const d = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), "ko");
          return op.desc ? -d : d;
        });
        break;
      }
      case "group": {
        const by = op.by.map(need), vc = op.cols.map(need);
        const m = new Map<string, Row[]>();
        for (const r of rs) { const k = JSON.stringify(by.map((c) => r[c.key])); (m.get(k) ?? m.set(k, []).get(k)!).push(r); }
        rs = [...m.values()].map((g) => {
          const o: Row = { __row: g[0].__row };
          (o as Record<string, unknown>).__members = g.flatMap(members);
          for (const c of by) o[c.key] = g[0][c.key];
          for (const c of vc) o[c.key] = agg(g.map((r) => r[c.key]).filter((v): v is number => typeof v === "number"), op.agg);
          return o;
        });
        cols = [...by, ...vc.map((c) => ({ ...c, type: "number" as const, name: op.agg === "count" ? `${c.name} 개수` : c.name, unit: op.agg === "count" ? undefined : c.unit }))];
        break;
      }
      case "derive": {
        if (op.by) need(op.by);
        const f = compile(op.expr, cols, { rows: rs, by: op.by ?? null });
        const key = deriveKey(op.name);
        rs = rs.map((r) => ({ ...r, [key]: f(r) }));
        cols = [...cols.filter((c) => c.key !== key), { key, name: op.name.trim(), letter: "", type: "number", unit: op.unit || undefined, invalid: 0 }];
        break;
      }
      case "pivot": {
        const ix = need(op.index), cc = need(op.columns), vc = need(op.values);
        const cats = [...new Set(rs.map((r) => String(r[cc.key] ?? "(빈 칸)")))];
        if (cats.length > 12) throw new Error(`「${describeOp(op, cols)}」: ${cc.name}의 종류가 ${cats.length}개라 너무 많아요 (12개까지)`);
        const m = new Map<string, Row[]>();
        for (const r of rs) { const k = String(r[ix.key]); (m.get(k) ?? m.set(k, []).get(k)!).push(r); }
        rs = [...m.values()].map((g) => {
          const o: Row = { __row: g[0].__row, [ix.key]: g[0][ix.key] };
          (o as Record<string, unknown>).__members = g.flatMap(members);
          for (const cat of cats) o[pivotKey(cat)] = agg(g.filter((r) => String(r[cc.key] ?? "(빈 칸)") === cat).map((r) => r[vc.key]).filter((v): v is number => typeof v === "number"), op.agg);
          return o;
        });
        cols = [ix, ...cats.map((cat) => ({ key: pivotKey(cat), name: cat, letter: "", type: "number" as const, unit: op.agg === "count" ? undefined : vc.unit, invalid: 0 }))];
        break;
      }
    }
  }
  return { columns: cols, rows: rs };
}

// ---------- the table as the chart sees it: edits, exclusions, then commands ----------
const cache = new WeakMap<Doc, { ds: Dataset; view: Dataset; error: string | null }>();

export function viewOf(ds: Dataset, doc: Doc): Dataset {
  return viewWithError(ds, doc).view;
}

export function viewWithError(ds: Dataset, doc: Doc): { view: Dataset; error: string | null } {
  const hit = cache.get(doc);
  if (hit && hit.ds === ds) return hit;
  const hasEdits = Object.keys(doc.edits).length > 0;
  let rows = hasEdits ? ds.rows.map((r) => {
    let o: Row | null = null;
    for (const c of ds.columns) { const k = `${r.__row}:${c.key}`; if (k in doc.edits) { o ??= { ...r }; o[c.key] = doc.edits[k]; } }
    return o ?? r;
  }) : ds.rows;
  rows = rows.filter((r) => !(r.__row in doc.excluded));
  const ops = doc.ops ?? [];
  let out: Dataset = { ...ds, rows }, error: string | null = null;
  if (ops.length) {
    // stop at the first command that cannot run; the earlier ones still apply
    for (let n = ops.length; n >= 0; n--) {
      try { const r = runOps(ds.columns, rows, ops.slice(0, n)); out = { ...ds, columns: r.columns, rows: r.rows }; break; }
      catch (e) { if (!error) error = e instanceof Error ? e.message : String(e); }
    }
  }
  const v = { ds, view: out, error };
  cache.set(doc, v);
  return v;
}

// ---------- calculator for 새 열: + - * / ^ ( ), numbers, [열 이름] or c0, and a few functions ----------
const FNS: Record<string, (...a: number[]) => number> = {
  abs: Math.abs, sqrt: Math.sqrt, log: Math.log10, log10: Math.log10, ln: Math.log, exp: Math.exp,
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, min: Math.min, max: Math.max, pow: Math.pow,
};

type Tok = { t: "num"; v: number } | { t: "ref"; v: string } | { t: "id"; v: string } | { t: "op"; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) { const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i)); if (!m) throw new Error(`숫자를 읽지 못했어요: ${src.slice(i, i + 6)}`); out.push({ t: "num", v: +m[0] }); i += m[0].length; continue; }
    if (ch === "[") { const j = src.indexOf("]", i); if (j < 0) throw new Error("[ 를 닫는 ] 가 없어요"); out.push({ t: "ref", v: src.slice(i + 1, j).trim() }); i = j + 1; continue; }
    if ("+-*/^(),%".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    const m = /^[A-Za-z_가-힣][\w가-힣]*/.exec(src.slice(i));
    if (m) { out.push({ t: "id", v: m[0] }); i += m[0].length; continue; }
    throw new Error(`쓸 수 없는 글자예요: ${ch}`);
  }
  return out;
}

type Node = (r: Row) => number;

/** Functions that look at other rows, in table order (per group when the command has 「…별로」). */
export const WINDOW_FNS: Record<string, string> = { first: "처음 값", last: "마지막 값", prev: "이전 값", cumsum: "누적 합", groupmean: "평균", rownum: "순번" };
export interface Ctx { rows: Row[]; by: string | null }

/** The expression as a person reads it: first([용량]) → 처음 값([용량]). */
export function readableExpr(expr: string): string {
  return expr.replace(/\b(first|last|prev|cumsum|groupmean|rownum)\s*\(/gi, (_, f: string) => `${WINDOW_FNS[f.toLowerCase()]}(`).replace(/\*/g, "×").replace(/\//g, "÷");
}

export function compile(expr: string, cols: Column[], ctx?: Ctx): Node {
  if (expr.length > 200) throw new Error("식이 너무 길어요 (200자까지)");
  const toks = lex(expr);
  let p = 0;
  const peek = () => toks[p];
  const eat = (v: string) => { const t = toks[p]; if (t?.t === "op" && t.v === v) { p++; return true; } return false; };
  const ref = (name: string): Node => {
    const c = cols.find((x) => x.key === name) ?? cols.find((x) => x.name === name) ?? cols.find((x) => x.name.replace(/\s/g, "") === name.replace(/\s/g, ""));
    if (!c) throw new Error(`없는 열이에요: ${name}`);
    return (r) => { const v = r[c.key]; return typeof v === "number" ? v : NaN; };
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new Error("식이 중간에 끝났어요");
    if (t.t === "num") return () => t.v;
    if (t.t === "ref") return ref(t.v);
    if (t.t === "op" && t.v === "(") { const e = add(); if (!eat(")")) throw new Error(") 가 빠졌어요"); return e; }
    if (t.t === "op" && t.v === "-") { const e = power(); return (r) => -e(r); }
    if (t.t === "id") {
      if (peek()?.t === "op" && (peek() as Tok).v === "(" && Object.hasOwn(WINDOW_FNS, t.v.toLowerCase())) {
        p++;
        const kind = t.v.toLowerCase();
        const arg: Node | null = kind === "rownum" ? null : add();
        if (!eat(")")) throw new Error(kind === "rownum" ? "rownum()은 괄호 안을 비워요" : ") 가 빠졌어요");
        return windowNode(kind, arg, ctx, cols);
      }
      if (peek()?.t === "op" && (peek() as Tok).v === "(") {
        const fn = Object.hasOwn(FNS, t.v.toLowerCase()) ? FNS[t.v.toLowerCase()] : undefined;
        if (!fn) throw new Error(`쓸 수 없는 함수예요: ${t.v} (쓸 수 있는 것: ${[...Object.keys(FNS), ...Object.keys(WINDOW_FNS)].join(", ")})`);
        p++;
        const args: Node[] = [];
        if (!eat(")")) { do args.push(add()); while (eat(",")); if (!eat(")")) throw new Error(") 가 빠졌어요"); }
        return (r) => fn(...args.map((a) => a(r)));
      }
      return ref(t.v);
    }
    throw new Error(`이 자리에 ${t.v} 는 올 수 없어요`);
  };
  const power = (): Node => { const b = primary(); if (eat("^")) { const e = power(); return (r) => b(r) ** e(r); } if (eat("%")) return (r) => b(r) / 100; return b; };
  const mul = (): Node => {
    let l = power();
    for (;;) {
      if (eat("*")) { const a = l, b = power(); l = (r) => a(r) * b(r); }
      else if (eat("/")) { const a = l, b = power(); l = (r) => a(r) / b(r); }
      else return l;
    }
  };
  const add = (): Node => {
    let l = mul();
    for (;;) {
      if (eat("+")) { const a = l, b = mul(); l = (r) => a(r) + b(r); }
      else if (eat("-")) { const a = l, b = mul(); l = (r) => a(r) - b(r); }
      else return l;
    }
  };
  const root = add();
  if (p < toks.length) throw new Error(`식 끝에 남은 것이 있어요: ${toks.slice(p).map((t) => String(t.v)).join(" ")}`);
  return (r) => { const v = root(r); return Number.isFinite(v) ? v : (null as unknown as number); };
}

/** Values computed once over the whole table, then looked up per row. */
function windowNode(kind: string, arg: Node | null, ctx: Ctx | undefined, cols: Column[]): Node {
  let map: Map<Row, number> | null = null;
  const byCol = ctx?.by ? cols.find((c) => c.key === ctx.by) : undefined;
  const build = () => {
    map = new Map();
    const groups = new Map<string, Row[]>();
    for (const r of ctx?.rows ?? []) { const k = byCol ? String(r[byCol.key] ?? "") : ""; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
    for (const g of groups.values()) {
      const vals = g.map((r) => (arg ? arg(r) : 0));
      const ok = vals.filter((v) => Number.isFinite(v));
      const first = vals.find((v) => Number.isFinite(v)) ?? NaN;
      const last = [...vals].reverse().find((v) => Number.isFinite(v)) ?? NaN;
      const mean = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN;
      let run = 0, prev = NaN;
      g.forEach((r, i) => {
        const v = vals[i];
        let out = NaN;
        if (kind === "first") out = first;
        else if (kind === "last") out = last;
        else if (kind === "groupmean") out = mean;
        else if (kind === "rownum") out = i + 1;
        else if (kind === "prev") out = prev;
        else if (kind === "cumsum") { if (Number.isFinite(v)) run += v; out = run; }
        if (Number.isFinite(v)) prev = v;
        map!.set(r, out);
      });
    }
  };
  return (r) => { if (!map) build(); return map!.get(r) ?? NaN; };
}
