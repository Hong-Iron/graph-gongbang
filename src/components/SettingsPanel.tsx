import { ArrowCounterClockwise, X } from "@phosphor-icons/react";
import { useState } from "react";
import { AGG_KO, compile, describeOp, viewWithError, type Cmp, type Op } from "../lib/ops";
import { commit, getState, toast, uid, useStore } from "../lib/store";
import { DeriveBox } from "./DeriveBox";
import type { Agg, ChartSpec, Column, Doc, Mark } from "../lib/types";

export function SettingsPanel() {
  const ds = useStore((s) => s.ds)!;
  const doc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null)) as Doc;
  const { spec } = doc;
  const { view, error: opError } = viewWithError(ds, doc);
  const cols = view.columns;
  const set = (label: string, patch: Partial<ChartSpec>) => commit(label, (d) => ({ ...d, spec: { ...d.spec, ...patch } }));
  const name = (k: string | null) => cols.find((c) => c.key === k)?.name ?? "";
  const [drop, setDrop] = useState<string | null>(null);

  const onDrop = (slot: "x" | "y" | "color") => (e: React.DragEvent) => {
    e.preventDefault(); setDrop(null);
    const key = e.dataTransfer.getData("text/col");
    const col = cols.find((c) => c.key === key);
    if (!col) return;
    if (slot === "x") set(`x를 ${col.name}(으)로`, { x: key, y: spec.y.filter((k) => k !== key), xTitle: titleOf(col) });
    if (slot === "y" && !spec.y.includes(key)) set(`y에 ${col.name} 추가`, { y: [...spec.y, key], ...(spec.y.length === 0 ? { yTitle: titleOf(col) } : {}) });
    if (slot === "color") set(`${col.name}(으)로 색 나누기`, { color: key });
  };
  const slotCls = (s: string) => `rounded-ctl border ${drop === s ? "border-action bg-action-wash" : "border-transparent"}`;
  const dragOver = (s: string) => (e: React.DragEvent) => { e.preventDefault(); setDrop(s); };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <Group title="열">
        <div className="mb-2 flex flex-wrap gap-1 px-3" aria-label="열 목록 (끌어서 x, y, 색 칸에 놓기)">
          {cols.map((c) => (
            <span key={c.key} draggable onDragStart={(e) => e.dataTransfer.setData("text/col", c.key)} onDragEnd={() => setDrop(null)}
              className={`cursor-grab rounded-mark border border-rule px-1.5 py-0.5 text-xs ${spec.x === c.key ? "mark-x" : spec.y.includes(c.key) ? "mark-y" : "bg-paper"}`}
              title="끌어서 아래 칸에 놓으세요">
              {c.name}
            </span>
          ))}
        </div>
        <DeriveBox view={view} />
        <Row label="x" mark="x">
          <div className={slotCls("x")} onDragOver={dragOver("x")} onDragLeave={() => setDrop(null)} onDrop={onDrop("x")}>
            <Select value={spec.x ?? ""} onChange={(v) => { const c = cols.find((q) => q.key === v); set(`x를 ${c?.name ?? "없음"}(으)로`, { x: v || null, y: spec.y.filter((k) => k !== v), xTitle: c ? titleOf(c) : "" }); }}
              options={[["", "행 번호"], ...cols.map((c) => [c.key, c.name] as [string, string])]} label="x 열" />
          </div>
        </Row>
        <Row label="y" mark="y">
          <div className={`${slotCls("y")} space-y-1`} onDragOver={dragOver("y")} onDragLeave={() => setDrop(null)} onDrop={onDrop("y")}>
            {spec.y.map((k) => (
              <div key={k} className="flex h-7 items-center justify-between rounded-ctl border border-rule px-2">
                <span className="truncate">{name(k)}</span>
                <button className="text-pencil hover:text-ink" aria-label={`${name(k)} 빼기`} onClick={() => set(`y에서 ${name(k)} 뺌`, { y: spec.y.filter((q) => q !== k) })}><X size={12} /></button>
              </div>
            ))}
            <Select value="" onChange={(v) => v && set(`y에 ${name(v)} 추가`, { y: [...spec.y, v], ...(spec.y.length === 0 ? { yTitle: titleOf(cols.find((c) => c.key === v)!) } : {}) })}
              options={[["", spec.y.length ? "y 열 더하기" : "y 열 고르기"], ...cols.filter((c) => c.type === "number" && !spec.y.includes(c.key) && c.key !== spec.x).map((c) => [c.key, c.name] as [string, string])]} label="y 열 추가" />
          </div>
        </Row>
        <Row label="색">
          <div className={slotCls("color")} onDragOver={dragOver("color")} onDragLeave={() => setDrop(null)} onDrop={onDrop("color")}>
            <Select value={spec.color ?? ""} onChange={(v) => set(v ? `${name(v)}(으)로 색 나누기` : "색 나누기 풀기", { color: v || null })}
              options={[["", "나누지 않음"], ...cols.filter((c) => c.type === "text").map((c) => [c.key, c.name] as [string, string])]} label="색으로 나눌 열" />
          </div>
        </Row>
      </Group>

      <OpsGroup cols={cols} rawCols={ds.columns} doc={doc} error={opError} rows={view.rows.length} />

      <Group title="모양">
        <Row label="종류">
          <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="그래프 종류">
            {(["line", "point", "bar"] as Mark[]).map((m) => (
              <button key={m} role="radio" aria-checked={spec.mark === m} className={`btn justify-center px-0 ${spec.mark === m ? "!border-action !bg-action-wash text-action-ink" : ""}`} onClick={() => spec.mark !== m && set(`${markName(m)}로 바꿈`, { mark: m })}>{markName(m)}</button>
            ))}
          </div>
        </Row>
        <Row label="묶기">
          <Select value={spec.agg} onChange={(v) => set(v === "none" ? "묶기 풀기" : `같은 x끼리 ${aggName(v as Agg)}`, { agg: v as Agg })}
            options={(["none", "mean", "sum", "count", "max", "min"] as Agg[]).map((a) => [a, a === "none" ? "묶지 않음" : `같은 x끼리 ${aggName(a)}`])} label="묶기" />
        </Row>
        <Row label="범례">
          <Select value={spec.legend} onChange={(v) => set("범례 위치 바꿈", { legend: v as ChartSpec["legend"] })} options={[["direct", "선 끝에 이름"], ["top", "위쪽"], ["none", "숨김"]]} label="범례" />
        </Row>
      </Group>

      <Group title="축">
        <Row label="y 범위">
          <div className="flex items-center gap-1">
            <NumInput value={spec.yMin} onCommit={(v) => set(`y축 최솟값 ${v ?? "자동"}`, { yMin: v })} label="y 최솟값" />
            <span className="text-pencil">~</span>
            <NumInput value={spec.yMax} onCommit={(v) => set(`y축 최댓값 ${v ?? "자동"}`, { yMax: v })} label="y 최댓값" />
          </div>
        </Row>
        <Row label="x 범위">
          <div className="flex items-center gap-1">
            <NumInput value={spec.xMin} onCommit={(v) => set(`x축 최솟값 ${v ?? "자동"}`, { xMin: v })} label="x 최솟값" />
            <span className="text-pencil">~</span>
            <NumInput value={spec.xMax} onCommit={(v) => set(`x축 최댓값 ${v ?? "자동"}`, { xMax: v })} label="x 최댓값" />
          </div>
        </Row>
        <label className="flex h-7 items-center gap-2 px-3">
          <input type="checkbox" checked={spec.logY} onChange={(e) => set(e.target.checked ? "y축 로그로" : "y축 보통으로", { logY: e.target.checked })} />
          y축 로그 눈금
        </label>
        <p className="px-3 pb-2 text-xs text-pencil">제목과 축 이름은 그래프 위에서 두 번 눌러 고쳐요.</p>
      </Group>

      {doc.aiChanges.length > 0 && (
        <Group title={`AI가 바꾼 것 (${doc.aiChanges.length})`}>
          {doc.aiChanges.slice(-8).reverse().map((c) => (
            <div key={c.id} className="ai-flash flex items-center justify-between gap-2 px-3 py-1">
              <span className="truncate">{c.text}</span>
              <button className="btn btn-quiet h-6 shrink-0 px-1.5 text-xs" onClick={() => commit(`되돌림: ${c.text}`, (d) => ({ ...d, spec: { ...d.spec, [c.field]: c.before }, aiChanges: d.aiChanges.filter((q) => q.id !== c.id) }))}>
                <ArrowCounterClockwise size={12} />되돌리기
              </button>
            </div>
          ))}
        </Group>
      )}

      {Object.keys(doc.excluded).length > 0 && (
        <Group title={`제외한 점 (${Object.keys(doc.excluded).length})`}>
          {Object.entries(groupBy(doc.excluded)).map(([reason, rows]) => (
            <div key={reason} className="flex items-center justify-between gap-2 px-3 py-1">
              <span className="truncate">{reason}: {rows.length}개 <span className="text-pencil">({rows.slice(0, 3).map((r) => +r + 1).join(", ")}행{rows.length > 3 ? " …" : ""})</span></span>
              <button className="btn btn-quiet h-6 shrink-0 px-1.5 text-xs" onClick={() => commit(`제외 되돌림 (${reason})`, (d) => { for (const r of rows) delete d.excluded[+r]; return d; })}>되돌리기</button>
            </div>
          ))}
        </Group>
      )}

      {spec.hidden.length > 0 && (
        <Group title="숨긴 계열">
          {spec.hidden.map((h) => (
            <div key={h} className="flex items-center justify-between px-3 py-1">
              <span className="truncate">{h.includes("|") ? h.split("|")[1] : name(h)}</span>
              <button className="btn btn-quiet h-6 px-1.5 text-xs" onClick={() => set("계열 다시 보이기", { hidden: spec.hidden.filter((q) => q !== h) })}>보이기</button>
            </div>
          ))}
        </Group>
      )}

      {doc.memos.length > 0 && (
        <Group title={`메모 (${doc.memos.length})`}>
          {doc.memos.map((m, i) => (
            <div key={m.id} className="flex items-start gap-2 px-3 py-1">
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-ink text-[10px] text-white">{i + 1}</span>
              <span className="min-w-0 flex-1">{m.text}</span>
            </div>
          ))}
        </Group>
      )}
    </div>
  );
}

const titleOf = (c: Column) => `${c.name}${c.unit ? ` (${c.unit})` : ""}`;
const markName = (m: Mark) => (m === "line" ? "선" : m === "point" ? "점" : "막대");
const aggName = (a: Agg) => ({ none: "", mean: "평균", sum: "합계", count: "개수", max: "최댓값", min: "최솟값" })[a];
const groupBy = (ex: Record<number, string>) => Object.entries(ex).reduce<Record<string, string[]>>((acc, [r, why]) => { (acc[why] ??= []).push(r); return acc; }, {});

const CMPS: [Cmp, string][] = [["==", "같음"], ["!=", "다름"], [">", "보다 큼"], [">=", "이상"], ["<", "보다 작음"], ["<=", "이하"], ["contains", "포함"], ["notcontains", "포함 안 함"]];
type OpKind = Op["kind"];
const KIND_KO: [OpKind, string][] = [["filter", "조건으로 거르기"], ["range", "범위 자르기"], ["group", "묶어서 계산"], ["derive", "새 열 계산"], ["sort", "정렬"], ["pivot", "열로 펼치기"]];

/** 데이터 가공: the same fixed commands the AI can propose, made by hand. Each one is a step in the flow. */
function OpsGroup({ cols, rawCols, doc, error, rows }: { cols: Column[]; rawCols: Column[]; doc: Doc; error: string | null; rows: number }) {
  const ops = doc.ops ?? [];
  const [kind, setKind] = useState<OpKind | "">("");
  const [f, setF] = useState<Record<string, string>>({});
  const v = (k: string, d = "") => f[k] ?? d;
  const put = (k: string) => (x: string) => setF((p) => ({ ...p, [k]: x }));
  const nums = cols.filter((c) => c.type === "number");
  const colOpts = (list: Column[]) => [["", "열 고르기"], ...list.map((c) => [c.key, c.name] as [string, string])] as [string, string][];
  const aggOpts = Object.entries(AGG_KO) as [string, string][];
  // the steps before each command decide which columns it can use; describe with the columns that existed then
  const labelCols = [...rawCols, ...cols];

  const build = (): Op | string => {
    const id = uid();
    switch (kind) {
      case "filter": return !v("col") ? "열을 골라 주세요" : !v("value").trim() ? "값을 적어 주세요" : { id, kind, col: v("col"), cmp: v("cmp", "==") as Cmp, value: isNaN(Number(v("value"))) ? v("value").trim() : Number(v("value")) };
      case "range": { const lo = v("min").trim(), hi = v("max").trim(); return !v("col") ? "열을 골라 주세요" : !lo && !hi ? "최소나 최대 중 하나는 적어 주세요" : { id, kind, col: v("col"), min: lo ? Number(lo) : null, max: hi ? Number(hi) : null }; }
      case "sort": return !v("col") ? "열을 골라 주세요" : { id, kind, col: v("col"), desc: v("desc") === "1" };
      case "group": return !v("by") ? "묶을 열을 골라 주세요" : !v("val") ? "계산할 열을 골라 주세요" : { id, kind, by: [v("by")], cols: [v("val")], agg: v("agg", "mean") as "mean" };
      case "derive": {
        if (!v("name").trim()) return "새 열 이름을 적어 주세요";
        try { compile(v("expr"), cols); } catch (e) { return e instanceof Error ? e.message : "식을 읽지 못했어요"; }
        return { id, kind, name: v("name").trim(), expr: v("expr"), unit: v("unit").trim() || undefined };
      }
      case "pivot": return !v("index") || !v("columns") || !v("values") ? "세 칸을 모두 골라 주세요" : { id, kind, index: v("index"), columns: v("columns"), values: v("values"), agg: v("agg", "mean") as "mean" };
    }
    return "종류를 골라 주세요";
  };
  const add = () => {
    const op = build();
    if (typeof op === "string") { toast(op, "error"); return; }
    commit(describeOp(op, cols), (d) => {
      const next = { ...d, ops: [...(d.ops ?? []), op] };
      if (op.kind === "group") {
        const b = cols.find((c) => c.key === op.by[0]), y = cols.find((c) => c.key === op.cols[0]);
        next.spec = { ...d.spec, x: op.by[0], y: op.cols, color: null, agg: "none", mark: b?.type === "text" ? "bar" : d.spec.mark,
          title: `${b?.name ?? ""}별 ${AGG_KO[op.agg]} ${y?.name ?? ""}`, xTitle: b ? titleOf(b) : "", yTitle: y ? titleOf(y) : "" };
      }
      if (op.kind === "derive" && !d.spec.y.length) next.spec = { ...d.spec, y: [`n_${op.name}`] };
      // a pivot replaces the columns: x becomes the index, y every new column
      if (op.kind === "pivot") next.spec = { ...d.spec, x: op.index, color: null, agg: "none", y: viewWithError(getState().ds!, next).view.columns.filter((c) => c.key !== op.index).map((c) => c.key).slice(0, 8) };
      return next;
    });
    setKind(""); setF({});
  };

  return (
    <Group title="데이터 가공">
      {ops.length === 0 && !kind && <p className="px-3 pb-1 text-xs text-pencil">원본은 그대로 두고, 그래프에 쓸 표만 거르거나 묶어요.</p>}
      {ops.length > 0 && (
        <ol className="px-3 pb-1">
          {ops.map((op, i) => (
            <li key={op.id} className="flex items-start gap-2 py-0.5">
              <span className="num w-4 shrink-0 text-pencil">{i + 1}</span>
              <span className="min-w-0 flex-1 break-keep">{describeOp(op, labelCols)}</span>
              <button className="btn btn-quiet h-6 px-1" aria-label={`${describeOp(op, labelCols)} 빼기`}
                onClick={() => commit(`가공 빼기: ${describeOp(op, labelCols)}`, (d) => ({ ...d, ops: (d.ops ?? []).filter((o) => o.id !== op.id) }))}><X size={13} /></button>
            </li>
          ))}
          <li className="pt-0.5 text-xs text-pencil">그래프에 쓰는 행 {rows.toLocaleString("ko-KR")}개</li>
        </ol>
      )}
      {error && <p className="px-3 pb-1 text-xs text-red" role="alert">{error}. 그 앞 단계까지만 적용했어요.</p>}
      <div className="space-y-1 px-3">
        <Select value={kind} onChange={(k) => { setKind(k as OpKind); setF({}); }} options={[["", "가공 더하기"], ...KIND_KO]} label="가공 종류" />
        {kind === "filter" && <>
          <Select value={v("col")} onChange={put("col")} options={colOpts(cols)} label="거를 열" />
          <div className="grid grid-cols-2 gap-1">
            <Select value={v("cmp", "==")} onChange={put("cmp")} options={CMPS} label="조건" />
            <input className="ctl min-w-0" value={v("value")} onChange={(e) => put("value")(e.target.value)} placeholder="값" aria-label="값" />
          </div>
        </>}
        {kind === "range" && <>
          <Select value={v("col")} onChange={put("col")} options={colOpts(nums)} label="자를 열" />
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
            <input className="ctl num min-w-0" inputMode="decimal" value={v("min")} onChange={(e) => put("min")(e.target.value)} placeholder="최소" aria-label="최소" />~
            <input className="ctl num min-w-0" inputMode="decimal" value={v("max")} onChange={(e) => put("max")(e.target.value)} placeholder="최대" aria-label="최대" />
          </div>
        </>}
        {kind === "sort" && <div className="grid grid-cols-[1fr_96px] gap-1">
          <Select value={v("col")} onChange={put("col")} options={colOpts(cols)} label="정렬할 열" />
          <Select value={v("desc", "0")} onChange={put("desc")} options={[["0", "작은 순"], ["1", "큰 순"]]} label="방향" />
        </div>}
        {kind === "group" && <>
          <Select value={v("by")} onChange={put("by")} options={colOpts(cols)} label="묶을 열" />
          <div className="grid grid-cols-[1fr_88px] gap-1">
            <Select value={v("val")} onChange={put("val")} options={colOpts(nums)} label="계산할 열" />
            <Select value={v("agg", "mean")} onChange={put("agg")} options={aggOpts} label="계산" />
          </div>
        </>}
        {kind === "derive" && <>
          <div className="grid grid-cols-[1fr_64px] gap-1">
            <input className="ctl min-w-0" value={v("name")} onChange={(e) => put("name")(e.target.value)} placeholder="새 열 이름" aria-label="새 열 이름" />
            <input className="ctl min-w-0" value={v("unit")} onChange={(e) => put("unit")(e.target.value)} placeholder="단위" aria-label="단위" />
          </div>
          <input className="ctl num w-full" value={v("expr")} onChange={(e) => put("expr")(e.target.value)} placeholder="예: [전압] * 1000" aria-label="계산식" />
          <p className="text-xs text-pencil">열은 [열 이름]으로 써요. + − × ÷ ^ 괄호, abs sqrt log ln exp round min max, 다른 행을 보는 first(처음 값) prev(이전 값) cumsum(누적 합) groupmean(평균) rownum()을 쓸 수 있어요.</p>
        </>}
        {kind === "pivot" && <>
          <Select value={v("index")} onChange={put("index")} options={colOpts(cols)} label="행으로 둘 열 (x)" />
          <Select value={v("columns")} onChange={put("columns")} options={colOpts(cols.filter((c) => c.type === "text"))} label="열로 펼칠 열" />
          <div className="grid grid-cols-[1fr_88px] gap-1">
            <Select value={v("values")} onChange={put("values")} options={colOpts(nums)} label="값 열" />
            <Select value={v("agg", "mean")} onChange={put("agg")} options={aggOpts} label="계산" />
          </div>
        </>}
        {kind && <div className="flex gap-1 pt-0.5"><button className="btn btn-primary" onClick={add}>더하기</button><button className="btn btn-quiet" onClick={() => { setKind(""); setF({}); }}>취소</button></div>}
      </div>
    </Group>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-rule py-2">
      <h2 className="px-3 pb-1.5 text-xs font-[650] text-pencil">{title}</h2>
      {children}
    </section>
  );
}
function Row({ label, mark, children }: { label: string; mark?: "x" | "y"; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[44px_1fr] items-start gap-2 px-3 py-1">
      <span className="flex h-7 items-center"><span className={`rounded-mark px-1 ${mark === "x" ? "mark-x" : mark === "y" ? "mark-y" : ""}`}>{label}</span></span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <select className="ctl w-full" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
function NumInput({ value, onCommit, label }: { value: number | null; onCommit: (v: number | null) => void; label: string }) {
  const [t, setT] = useState<string | null>(null);
  const shown = t ?? (value == null ? "" : String(+value.toPrecision(6)));
  return (
    <input className="ctl num w-full min-w-0" inputMode="decimal" placeholder="자동" aria-label={label} value={shown}
      onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t == null) return; const v = t.trim() === "" ? null : Number(t); setT(null); if (v !== value && (v == null || Number.isFinite(v))) onCommit(v); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}
