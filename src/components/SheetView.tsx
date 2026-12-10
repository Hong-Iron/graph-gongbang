import { useMemo, useRef, useState } from "react";
import { colLetter, parseNumber } from "../lib/parse";
import { commit, currentDoc, getState, select, setState, useStore } from "../lib/store";
import type { Column, Doc } from "../lib/types";
import { fmt, fmtDate } from "../lib/chartdata";

const RH = 24, CW = 104, HW = 48;

export function setRole(col: Column, role: "x" | "y" | "color" | "off") {
  commit(role === "x" ? `x를 ${col.name}(으)로` : role === "y" ? `y에 ${col.name} 추가` : role === "color" ? `${col.name}(으)로 색 나누기` : `${col.name} 빼기`, (d) => {
    const s = d.spec;
    if (role === "x") { s.x = col.key; s.y = s.y.filter((k) => k !== col.key); s.xTitle = `${col.name}${col.unit ? ` (${col.unit})` : ""}`; if (col.type === "text" && s.mark === "line") s.mark = "bar"; }
    if (role === "y") { if (!s.y.includes(col.key)) s.y = [...s.y, col.key]; if (s.x === col.key) s.x = null; if (s.y.length === 1) s.yTitle = `${col.name}${col.unit ? ` (${col.unit})` : ""}`; }
    if (role === "color") { s.color = s.color === col.key ? null : col.key; }
    if (role === "off") { s.y = s.y.filter((k) => k !== col.key); if (s.x === col.key) s.x = null; if (s.color === col.key) s.color = null; }
    return d;
  });
}

export function SheetView() {
  const ds = useStore((s) => s.ds)!;
  const doc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null)) as Doc;
  const hoverRow = useStore((s) => s.hoverRow);
  const notice = useStore((s) => s.notice);
  const needsConfirm = useStore((s) => s.needsConfirm);
  const [scroll, setScroll] = useState(0);
  const [h, setH] = useState(600);
  const [menu, setMenu] = useState<{ col: Column; x: number; y: number } | null>(null);
  const [range, setRange] = useState<{ r0: number; c0: number; r1: number; c1: number; done: boolean } | null>(null);
  const [editing, setEditing] = useState<{ r: number; c: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const ncols = Math.min(200, Math.max(ds.region.right + 2, ...ds.grid.slice(0, 50).map((r) => r.length)));
  const nrows = ds.grid.length + 1;
  const first = Math.max(0, Math.floor(scroll / RH) - 10);
  const last = Math.min(nrows, first + Math.ceil(h / RH) + 20);
  const colByIndex = useMemo(() => new Map(ds.columns.map((c) => [+c.key.slice(1), c])), [ds]);
  const role = (c: Column | undefined) => !c ? null : doc.spec.x === c.key ? "x" : doc.spec.y.includes(c.key) ? "y" : doc.spec.color === c.key ? "color" : null;
  const inRegion = (r: number, c: number) => r > ds.region.top && r <= ds.region.bottom && c >= ds.region.left && c <= ds.region.right;
  const inRange = (r: number, c: number) => range && r >= Math.min(range.r0, range.r1) && r <= Math.max(range.r0, range.r1) && c >= Math.min(range.c0, range.c1) && c <= Math.max(range.c0, range.c1);

  const rangeCols = () => {
    if (!range) return [];
    const out: Column[] = [];
    for (let c = Math.min(range.c0, range.c1); c <= Math.max(range.c0, range.c1); c++) { const col = colByIndex.get(c); if (col) out.push(col); }
    return out;
  };
  const rangeRows = () => {
    if (!range) return [];
    const out: number[] = [];
    for (let r = Math.max(ds.region.top + 1, Math.min(range.r0, range.r1)); r <= Math.min(ds.region.bottom, Math.max(range.r0, range.r1)); r++) out.push(r);
    return out;
  };

  const display = (r: number, c: number) => {
    const col = colByIndex.get(c);
    const key = col ? `${r}:${col.key}` : "";
    const edited = key && key in doc.edits;
    const raw = edited ? doc.edits[key] : ds.grid[r]?.[c] ?? null;
    if (raw == null) return { text: "", edited, bad: false };
    // outside the table a merged title fills every cell it spans: show it once, like Excel
    if (!col && c > 0 && ds.grid[r]?.[c - 1] === raw) return { text: "", edited, bad: false };
    if (col && !inRegion(r, c) && c > 0 && ds.grid[r]?.[c - 1] === raw) return { text: "", edited, bad: false };
    if (col?.type === "date" && typeof raw === "number" && inRegion(r, c)) return { text: fmtDate(raw), edited, bad: false };
    const bad = !!col && col.type === "number" && inRegion(r, c) && !parseNumber(raw as never);
    return { text: typeof raw === "number" ? fmt(raw, 6) : String(raw), edited, bad };
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {notice && (
        <div className="flex items-center gap-3 border-b border-rule bg-hx/40 px-4 py-2">
          <span>{notice}</span>
          {needsConfirm ? (
            <button className="btn btn-primary ml-auto h-7" onClick={() => setState({ needsConfirm: false, notice: null, view: "chart" })}>맞아요, 그래프로</button>
          ) : (
            <button className="btn btn-quiet ml-auto" onClick={() => setState({ notice: null })}>닫기</button>
          )}
        </div>
      )}
      <div className="flex items-center gap-4 border-b border-rule px-4 py-1.5 text-xs text-pencil">
        <span>{ds.tables.length > 1 ? `표 ${ds.tables.length}개를 찾았어요. 가장 큰 표를 썼어요.` : "표 1개를 찾았어요."}</span>
        <span className="flex items-center gap-1"><span className="mark-x inline-block h-3 w-5 rounded-mark" />x</span>
        <span className="flex items-center gap-1"><span className="mark-y inline-block h-3 w-5 rounded-mark" />y</span>
        {ds.columns.filter((c) => c.unitStripped).map((c) => <span key={c.key}>{c.name}: {c.unit} 떼어 냄</span>)}
        {ds.columns.filter((c) => c.invalid).map((c) => <span key={c.key} className="text-red">{c.name}: 숫자가 아닌 칸 {c.invalid}개, 그래프에서 뺐어요</span>)}
        <span className="ml-auto">열 머리를 눌러 x·y를 바꾸거나, 칸을 끌어서 고르세요</span>
      </div>
      <div
        ref={(el) => { boxRef.current = el; if (el && el.clientHeight !== h) setH(el.clientHeight); }}
        className="relative min-h-0 flex-1 overflow-auto bg-paper"
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        onMouseUp={() => range && !range.done && setRange({ ...range, done: true })}
      >
        <div style={{ height: (nrows + 2) * RH + 28, width: HW + ncols * CW, position: "relative" }}>
          {/* column letters + column info */}
          <div className="sticky top-0 z-20 flex border-b border-rule bg-ground" style={{ height: 28 + 22, width: HW + ncols * CW }}>
            <div className="sticky left-0 z-10 shrink-0 border-r border-rule bg-ground" style={{ width: HW }} />
            {Array.from({ length: ncols }, (_, c) => {
              const col = colByIndex.get(c);
              const rl = role(col);
              return (
                <div key={c} className="shrink-0 border-r border-rule" style={{ width: CW }}>
                  <div className="h-[22px] text-center text-xs leading-[22px] text-pencil">{colLetter(c)}</div>
                  {col ? (
                    <button
                      className={`flex h-7 w-full items-center gap-1 px-1.5 text-left text-xs hover:bg-ground-2 ${rl === "x" ? "mark-x" : rl === "y" ? "mark-y" : ""}`}
                      onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ col, x: r.left, y: r.bottom }); }}
                      onKeyDown={(e) => { const k = e.key.toLowerCase(); if (k === "x") setRole(col, "x"); if (k === "y") setRole(col, "y"); if (k === "c") setRole(col, "color"); }}
                      aria-label={`${col.name} 열, ${col.type === "number" ? "숫자" : col.type === "date" ? "날짜" : "글자"}${rl ? `, ${rl === "color" ? "색" : rl}로 사용 중` : ""}. X, Y, C 키로 역할 지정`}
                    >
                      {rl && <span className="rounded-mark bg-ink px-1 text-[11px] font-[650] text-white">{rl === "color" ? "색" : rl}</span>}
                      <Spark hist={col.hist} type={col.type} />
                      <span className="truncate text-pencil">{col.type === "number" ? "숫자" : col.type === "date" ? "날짜" : "글자"}</span>
                    </button>
                  ) : <div className="h-7" />}
                </div>
              );
            })}
          </div>
          {Array.from({ length: last - first }, (_, i) => {
            const r = first + i;
            const excluded = r in doc.excluded;
            const isHeader = r === ds.region.top;
            return (
              <div key={r} className={`absolute left-0 flex ${hoverRow === r ? "bg-action-wash" : ""}`} style={{ top: 50 + r * RH, height: RH }}>
                <div className="sticky left-0 z-10 shrink-0 border-b border-r border-rule bg-ground text-right text-xs leading-6 text-pencil" style={{ width: HW, paddingRight: 6 }}>{r + 1}</div>
                {Array.from({ length: ncols }, (_, c) => {
                  const col = colByIndex.get(c);
                  const rl = role(col);
                  const reg = inRegion(r, c);
                  const { text, edited, bad } = display(r, c);
                  const spill = !reg && !!text && c + 1 < ncols && display(r, c + 1).text === "";
                  const sel = inRange(r, c);
                  const outline = (r === ds.region.top || r === ds.region.bottom || c === ds.region.left || c === ds.region.right) && r >= ds.region.top && r <= ds.region.bottom && c >= ds.region.left && c <= ds.region.right;
                  if (editing && editing.r === r && editing.c === c && col) {
                    return (
                      <input key={c} autoFocus defaultValue={text} className="shrink-0 border border-action px-1.5 text-sm outline-none" style={{ width: CW, height: RH }}
                        onBlur={(e) => { finishEdit(r, col, e.currentTarget.value, text); setEditing(null); }}
                        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }} />
                    );
                  }
                  return (
                    <div
                      key={c}
                      className={`relative shrink-0 ${spill ? "z-[1] overflow-visible whitespace-nowrap" : "truncate"} border-b border-r border-rule px-1.5 text-sm leading-6 ${isHeader && reg === false && c >= ds.region.left && c <= ds.region.right ? "font-[650]" : ""} ${reg && rl === "x" ? "bg-hx" : reg && rl === "y" ? "bg-hy" : ""} ${excluded && reg ? "text-pencil line-through" : ""} ${sel ? "!bg-action-wash" : ""} ${typeof (ds.grid[r]?.[c]) === "number" ? "num text-right" : ""}`}
                      style={{ width: CW, boxShadow: outline ? "inset 0 0 0 0 transparent" : undefined, textDecorationLine: bad ? "underline" : undefined, textDecorationColor: bad ? "#C8322A" : undefined }}
                      onMouseDown={(e) => { if (e.button === 0) setRange({ r0: r, c0: c, r1: r, c1: c, done: false }); }}
                      onMouseEnter={() => range && !range.done && setRange({ ...range, r1: r, c1: c })}
                      onDoubleClick={() => reg && col && setEditing({ r, c })}
                      title={edited ? `앱에서 고친 값이에요. 원본: ${String(ds.grid[r]?.[c] ?? "(빈 칸)")}` : undefined}
                    >
                      {isHeader && c >= ds.region.left && c <= ds.region.right ? <strong className="font-[650]">{text}</strong> : text}
                      {edited && <span className="absolute right-0 top-0 size-0 border-l-[6px] border-t-[6px] border-l-transparent border-t-action" aria-label="고친 칸" />}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {/* region outline */}
          <div className="pointer-events-none absolute border-2 border-dashed border-action"
            style={{ top: 50 + ds.region.top * RH, left: HW + ds.region.left * CW, width: (ds.region.right - ds.region.left + 1) * CW, height: (ds.region.bottom - ds.region.top + 1) * RH }} />
        </div>
        {range?.done && (Math.abs(range.r1 - range.r0) + Math.abs(range.c1 - range.c0) > 0 || true) && rangeCols().length > 0 && (
          <SheetActions
            top={50 + Math.min(range.r0, range.r1) * RH - 40}
            left={HW + Math.min(range.c0, range.c1) * CW}
            cols={rangeCols()} rows={rangeRows()}
            onClose={() => setRange(null)}
          />
        )}
      </div>
      {menu && (
        <div className="fixed inset-0 z-40" onClick={() => setMenu(null)}>
          <div className="absolute w-52 rounded-pop border border-rule bg-paper py-1 shadow-pop" style={{ left: menu.x, top: menu.y + 4 }} role="menu" onClick={(e) => e.stopPropagation()}>
            <p className="px-3 py-1.5 font-[650]">{menu.col.name}{menu.col.unit ? ` (${menu.col.unit})` : ""}</p>
            {([["x", "x로", "X"], ["y", "y로 추가", "Y"], ["color", doc.spec.color === menu.col.key ? "색 나누기 풀기" : "색으로 나누기", "C"], ["off", "그래프에서 빼기", ""]] as const).map(([r, label, key]) => (
              <button key={r} role="menuitem" className="flex w-full justify-between px-3 py-1.5 text-left hover:bg-ground" onClick={() => { setRole(menu.col, r); setMenu(null); }}>
                {label}<span className="text-pencil">{key}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function finishEdit(r: number, col: Column, value: string, before: string) {
  if (value === before) return;
  const v = col.type === "number" ? parseNumber(value)?.n ?? value : value;
  commit(`${r + 1}행 ${col.name} 고침`, (d) => {
    const k = `${r}:${col.key}`;
    if (value === "" ) delete d.edits[k]; else d.edits[k] = v as number | string;
    return d;
  });
}

function SheetActions({ top, left, cols, rows, onClose }: { top: number; left: number; cols: Column[]; rows: number[]; onClose: () => void }) {
  const doc = currentDoc()!;
  return (
    <div className="absolute z-30 flex items-center gap-1 rounded-pop border border-rule bg-paper p-1 shadow-pop" style={{ top: Math.max(54, top), left }} role="toolbar" aria-label="고른 칸으로 할 일">
      <span className="px-2 text-xs text-pencil">{cols.length}열 · {rows.length}행</span>
      <button className="btn btn-quiet" onClick={() => { setRole(cols[0], "x"); onClose(); }}>x로</button>
      <button className="btn btn-quiet" onClick={() => {
        commit(`y에 ${cols.map((c) => c.name).join(", ")}`, (d) => { for (const c of cols) if (c.type !== "text" && !d.spec.y.includes(c.key)) d.spec.y.push(c.key); d.spec.y = d.spec.y.filter((k) => k !== d.spec.x); return d; });
        onClose();
      }}>y로</button>
      <button className="btn btn-quiet" onClick={() => { setRole(cols[0], "color"); onClose(); }}>색으로</button>
      <button className="btn btn-quiet" disabled={!rows.length} onClick={() => {
        commit(`${rows.length}행 그래프에서 뺌`, (d) => { for (const r of rows) d.excluded[r] = "직접 제외"; return d; });
        onClose();
      }}>그래프에서 빼기</button>
      <button className="btn btn-quiet" disabled={!rows.length} onClick={() => {
        const ds = getState().ds!;
        const byRow = new Map(ds.rows.map((x) => [x.__row, x]));
        const keyOf = (r: number, y: string) => (doc.spec.color ? `${y}|${String(byRow.get(r)?.[doc.spec.color] ?? "(빈 칸)")}` : y);
        select({ points: rows.flatMap((r) => (doc.spec.color ? [doc.spec.y[0]] : doc.spec.y).map((y) => ({ row: r, series: keyOf(r, y) }))) });
        setState({ view: "chart" });
        onClose();
        setTimeout(() => document.dispatchEvent(new CustomEvent("open-opinion")), 50);
      }}>의견</button>
      <button className="btn btn-quiet" onClick={onClose} aria-label="닫기">닫기</button>
    </div>
  );
}

function Spark({ hist, type }: { hist?: number[]; type: Column["type"] }) {
  if (!hist?.length || type === "text") return null;
  const m = Math.max(...hist);
  return (
    <svg width={28} height={14} aria-hidden className="shrink-0">
      {hist.map((v, i) => <rect key={i} x={i * 2.33} width={1.8} y={14 - (v / m) * 13} height={(v / m) * 13} fill="#5D656D" />)}
    </svg>
  );
}
