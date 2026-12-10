import { ArrowsOutSimple, ChatText, DotsThree, Plus, Trash } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildChartData, fmt, fmtX } from "../lib/chartdata";
import { checkNumbers, computeFacts, type Fact } from "../lib/facts";
import { afterChange, applyProposal, describeNow, runRequest, setChartSvg } from "../lib/pipeline";
import { amend, clearSel, commit, currentDoc, defaultSpec, getState, select, setState, toast, uid, useStore } from "../lib/store";
import type { Annotation, ChartSpec, Dataset, Doc } from "../lib/types";
import { Chart, setSpecText, type View } from "./Chart";
import { Spinner } from "./Spinner";

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, set] = useState({ w: 800, h: 500 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => set({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function ChartStage() {
  const ds = useStore((s) => s.ds)!;
  const node = useStore((s) => (s.current ? s.nodes[s.current] : null))!;
  const proposal = useStore((s) => s.proposal);
  const doc = node.doc;
  const [boxRef, size] = useSize<HTMLDivElement>();
  const [view, setView] = useState<View | undefined>();
  const [edit, setEdit] = useState<{ field: "title" | "subtitle" | "xTitle" | "yTitle"; rect: DOMRect } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [firstShow] = useState(() => !sessionStorage.getItem("gg-flow-shown"));
  useEffect(() => { sessionStorage.setItem("gg-flow-shown", "1"); }, []);

  const showDoc = proposal && proposal.changes.length ? proposal.doc : doc;
  const chartH = Math.max(280, size.h);
  const setSvg = useCallback((el: SVGSVGElement | null) => { svgRef.current = el; setChartSvg(el); }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!node.parent && <Recommendations ds={ds} doc={doc} />}
      <div className="relative min-h-0 flex-1" ref={boxRef}>
        <div className={`absolute inset-0 ${firstShow ? "flow-in" : ""}`}>
          {proposal && proposal.changes.length > 0 && (
            <div className="pointer-events-none absolute inset-0 opacity-25" aria-hidden><Chart ds={ds} doc={doc} width={size.w} height={chartH} /></div>
          )}
          <div className={proposal && proposal.changes.length ? "absolute inset-0 [&_svg>rect:first-child]:fill-transparent" : "absolute inset-0"} style={proposal?.changes.length ? { outline: "2px dashed #1F5FBF", outlineOffset: -6 } : undefined}>
            <Chart ref={setSvg} ds={ds} doc={showDoc} width={size.w} height={chartH} interactive={!proposal} view={view} onView={setView}
              onHoverRow={(r) => setState({ hoverRow: r })} onEditText={(field, rect) => setEdit({ field, rect })} />
          </div>
        </div>
        {view && (
          <div className="absolute right-3 top-3 flex gap-1">
            <button className="btn" onClick={() => setView(undefined)}>전체 보기 <span className="text-pencil">0</span></button>
            <button className="btn" onClick={() => {
              const v = view;
              commit("확대한 범위로 고정", (d) => ({ ...d, spec: { ...d.spec, xMin: v.x?.[0] ?? d.spec.xMin, xMax: v.x?.[1] ?? d.spec.xMax, yMin: v.y?.[0] ?? d.spec.yMin, yMax: v.y?.[1] ?? d.spec.yMax } }));
              setView(undefined);
            }}>이 범위로 고정</button>
          </div>
        )}
        <AiWorking />
        {!proposal && <ActionBar svg={svgRef} ds={ds} doc={doc} onZoom={setView} />}
        {proposal && <ProposalBar />}
        {edit && <InlineEdit field={edit.field} rect={edit.rect} value={doc.spec[edit.field]} onDone={() => setEdit(null)} />}
      </div>
      <DescriptionBlock ds={ds} doc={doc} />
    </div>
  );
}

function Recommendations({ ds, doc }: { ds: Dataset; doc: Doc }) {
  const recs = useMemo(() => {
    const base = defaultSpec(ds);
    const x = ds.columns.find((c) => c.key === base.x);
    const out: { spec: ChartSpec; why: string; label: string }[] = [];
    if (x?.type === "text") {
      out.push({ spec: { ...base, mark: "bar", agg: "mean" }, label: "범주별 평균 막대", why: "글자로 된 범주라 평균을 막대로 비교해요" });
      out.push({ spec: { ...base, mark: "bar", agg: "sum" }, label: "범주별 합계 막대", why: "범주마다 합계를 비교해요" });
      out.push({ spec: { ...base, mark: "point" }, label: "점으로 모두 보기", why: "값 하나하나의 퍼짐을 봐요" });
    } else {
      out.push({ spec: { ...base, mark: "line" }, label: "선그래프", why: "x가 차례대로 늘어서 변화를 선으로 봐요" });
      out.push({ spec: { ...base, mark: "point" }, label: "산점도", why: "점마다의 퍼짐과 튀는 값을 봐요" });
      const cat = ds.columns.find((c) => c.type === "text");
      if (cat) out.push({ spec: { ...base, mark: "bar", x: cat.key, color: null, agg: "mean", xTitle: cat.name, title: `${cat.name}별 평균 ${ds.columns.find((c) => c.key === base.y[0])?.name ?? ""}` }, label: `${cat.name}별 평균 막대`, why: `${cat.name}마다 평균을 나란히 비교해요` });
      else out.push({ spec: { ...base, mark: "line", agg: "mean" }, label: "같은 x끼리 평균", why: "같은 x 값을 평균 내서 흐름만 봐요" });
    }
    return out;
  }, [ds]);
  return (
    <div className="grid shrink-0 grid-cols-3 border-b border-rule" role="list" aria-label="추천 그래프">
      {recs.map((r, i) => {
        const same = r.spec.mark === doc.spec.mark && r.spec.x === doc.spec.x && r.spec.agg === doc.spec.agg;
        return (
          <button key={i} role="listitem" className={`group flex flex-col items-start gap-1 px-2 py-2 text-left md:flex-row md:items-center md:gap-3 md:px-3 hover:bg-ground ${i ? "border-l border-rule" : ""} ${same ? "bg-action-wash" : ""}`}
            onClick={() => { commit(r.label, (d) => ({ ...d, spec: { ...r.spec, title: d.spec.title === defaultSpec(ds).title ? r.spec.title : d.spec.title } })); void afterChange(false); }}>
            <div className="shrink-0 rounded-ctl border border-rule bg-paper">
              <Chart ds={ds} doc={{ ...doc, spec: r.spec, annotations: [], memos: [] }} width={92} height={52} mini />
            </div>
            <div className="min-w-0" title={`${r.label}: ${r.why}`}>
              <p className="truncate font-[650]">{r.label}</p>
              <p className="line-clamp-2 hidden text-xs leading-[1.35] text-pencil md:block">{r.why}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function InlineEdit({ field, rect, value, onDone }: { field: "title" | "subtitle" | "xTitle" | "yTitle"; rect: DOMRect; value: string; onDone: () => void }) {
  const before = useRef(value);
  const label = { title: "제목", subtitle: "부제목", xTitle: "x축 이름", yTitle: "y축 이름" }[field];
  return (
    <input
      autoFocus aria-label={label} defaultValue={value}
      className="fixed z-50 rounded-ctl border-2 border-action bg-paper px-1.5 outline-none"
      style={{ left: rect.left - 6, top: rect.top - 6, width: Math.max(220, rect.width + 60), height: rect.height + 12, fontSize: field === "title" ? 20 : 13, fontWeight: field === "title" ? 650 : 400 }}
      onChange={(e) => setSpecText(field, e.target.value)}
      onBlur={(e) => {
        const v = e.currentTarget.value;
        if (v !== before.current) { setSpecText(field, before.current); commit(`${label} 고침`, (d) => ({ ...d, spec: { ...d.spec, [field]: v } })); }
        onDone();
      }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setSpecText(field, before.current); e.currentTarget.value = before.current; onDone(); } }}
    />
  );
}

function ProposalBar() {
  const p = useStore((s) => s.proposal)!;
  const [again, setAgain] = useState("");
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "Enter") { e.preventDefault(); void applyProposal(); }
      if (e.key === "Escape") setState({ proposal: null });
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const facts = useMemo(() => { const s = getState(); return s.ds ? computeFacts(buildChartData(s.ds, currentDoc()!)) : []; }, []);
  const answer = p.answer ? fillWithFacts(p.answer, facts) : null;
  return (
    <div className="absolute bottom-3 left-1/2 z-30 w-[min(560px,90%)] -translate-x-1/2 rounded-pop border border-rule bg-paper p-3 shadow-pop" role="dialog" aria-label="AI 제안">
      {p.changes.length > 0 ? (
        <>
          <p className="mb-1 font-[650]">제안 미리보기 <span className="font-normal text-pencil">흐린 그래프가 지금 모양이에요</span></p>
          <ul className="mb-2 list-disc pl-5">{p.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </>
      ) : null}
      {answer && <p className="mb-2 text-base leading-[1.7]">{answer}</p>}
      <div className="flex items-center gap-2">
        {p.changes.length > 0 && <button className="btn btn-primary" onClick={() => void applyProposal()}>적용 <span className="opacity-70">Enter</span></button>}
        <input className="ctl min-w-0 flex-1" placeholder="다르게 요청하기" value={again} onChange={(e) => setAgain(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && again.trim()) { setState({ proposal: null }); void runRequest(again.trim()); } }} />
        <button className="btn" onClick={() => setState({ proposal: null })}>{p.changes.length ? "취소" : "닫기"} <span className="text-pencil">Esc</span></button>
      </div>
    </div>
  );
}

const fillWithFacts = (t: string, facts: Fact[]) => t.replace(/\{(F\d+)\}/g, (m, id) => facts.find((f) => f.id === id)?.text ?? m);

function ActionBar({ svg, ds, doc, onZoom }: { svg: React.RefObject<SVGSVGElement | null>; ds: Dataset; doc: Doc; onZoom: (v: View) => void }) {
  const sel = useStore((s) => s.sel);
  const ai = useStore((s) => s.ai.state);
  const [mode, setMode] = useState<null | "opinion" | "add" | "delete" | "more">(null);
  const [text, setText] = useState("");
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const cd = useMemo(() => buildChartData(ds, doc), [ds, doc]);
  const has = sel.points.length > 0 || !!sel.annotation || !!sel.memo;

  useEffect(() => { setMode(null); setText(""); }, [sel]);
  useEffect(() => {
    const open = () => setMode("opinion");
    document.addEventListener("open-opinion", open);
    return () => document.removeEventListener("open-opinion", open);
  }, []);
  useEffect(() => {
    if (!has || !svg.current) { setPos(null); return; }
    const root = svg.current.getBoundingClientRect();
    const parent = svg.current.parentElement!.parentElement!.getBoundingClientRect();
    let els: Element[] = [];
    if (sel.annotation) els = [...svg.current.querySelectorAll(`[data-ann="${sel.annotation}"]`)];
    else if (sel.memo) els = [...svg.current.querySelectorAll(`[data-memo="${sel.memo}"]`)];
    else { const keys = new Set(sel.points.map((p) => `${p.row}|${p.series}`)); els = [...svg.current.querySelectorAll("[data-pt]")].filter((e) => keys.has(e.getAttribute("data-pt")!)); }
    if (!els.length) { setPos({ x: root.width / 2, y: 60 }); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity;
    for (const e of els) { const r = e.getBoundingClientRect(); x0 = Math.min(x0, r.left); x1 = Math.max(x1, r.right); y0 = Math.min(y0, r.top); }
    setPos({ x: (x0 + x1) / 2 - parent.left, y: Math.max(8, y0 - parent.top - 48) });
  }, [sel, has, svg, doc]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || !has) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); doDelete("직접 제외"); }
      else if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setMode("opinion"); }
      else if (e.key.toLowerCase() === "a" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setMode("add"); }
      else if (e.key === "Escape") clearSel();
      else if (sel.annotation && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0, dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        commit("메모 옮김", (d) => ({ ...d, annotations: d.annotations.map((a) => (a.id === sel.annotation ? { ...a, dx: (a.dx ?? 0) + dx, dy: (a.dy ?? 0) + dy } : a)) }), { keepSel: true });
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!has || !pos) return null;

  const selPts = cd.series.flatMap((s) => s.points.filter((p) => sel.points.some((q) => q.row === p.row && q.series === s.key)).map((p) => ({ ...p, series: s.key, name: s.name })));
  const ys = selPts.map((p) => p.y);
  const xsN = selPts.map((p) => p.x).filter((x): x is number => typeof x === "number");
  const seriesNames = [...new Set(selPts.map((p) => p.name))];
  const label = sel.annotation ? annName(doc.annotations.find((a) => a.id === sel.annotation)) : sel.memo ? "메모 핀"
    : sel.series ? `계열 「${seriesNames[0]}」 전체 (${selPts.length}개)`
    : `점 ${selPts.length}개${seriesNames.length ? ` (${seriesNames.slice(0, 2).join(", ")}${xsN.length ? `, x ${fmtX(Math.min(...xsN), cd.xType)}~${fmtX(Math.max(...xsN), cd.xType)}` : ""})` : ""}`;

  function doDelete(reason: string) {
    if (sel.annotation) commit(`${annName(doc.annotations.find((a) => a.id === sel.annotation))} 지움`, (d) => ({ ...d, annotations: d.annotations.filter((a) => a.id !== sel.annotation) }));
    else if (sel.memo) commit("메모 핀 지움", (d) => ({ ...d, memos: d.memos.filter((m) => m.id !== sel.memo) }));
    else if (sel.series) commit(`「${seriesNames[0]}」 숨김`, (d) => ({ ...d, spec: { ...d.spec, hidden: [...d.spec.hidden, sel.series!] } }));
    else if (selPts.length) {
      const rows = [...new Set(selPts.flatMap((p) => p.rows))];
      commit(`점 ${rows.length}개 제외 (${reason})`, (d) => { for (const r of rows) d.excluded[r] = reason; return d; });
      toast(`점 ${rows.length}개를 그래프에서 뺐어요. 원본은 그대로예요. 오른쪽 '제외한 점'에서 되돌릴 수 있어요.`);
    }
  }
  function add(kind: Annotation["kind"] | "labels" | "zoom") {
    const mean = ys.reduce((a, b) => a + b, 0) / (ys.length || 1);
    if (kind === "zoom" && xsN.length) { const pad = (Math.max(...xsN) - Math.min(...xsN)) * 0.1 || 1; const yp = (Math.max(...ys) - Math.min(...ys)) * 0.15 || 1; onZoom({ x: [Math.min(...xsN) - pad, Math.max(...xsN) + pad], y: [Math.min(...ys) - yp, Math.max(...ys) + yp] }); return; }
    if (kind === "labels") {
      commit(`값 표시 ${Math.min(10, selPts.length)}개`, (d) => ({ ...d, annotations: [...d.annotations, ...selPts.slice(0, 10).map((p): Annotation => ({ id: uid(), kind: "label", x: typeof p.x === "number" ? p.x : undefined, y: p.y, text: fmt(p.y), dx: 6, dy: -10 }))] }));
      return;
    }
    const a: Annotation = { id: uid(), kind: kind as Annotation["kind"] };
    if (kind === "note") Object.assign(a, { x: xsN.length ? xsN.reduce((s, v) => s + v, 0) / xsN.length : undefined, y: ys.length ? Math.max(...ys) : undefined, text: "메모를 두 번 눌러 고치세요", dx: 16, dy: -28 });
    if (kind === "hline") Object.assign(a, { y: ys.length ? mean : (cd.series[0]?.points[0]?.y ?? 0), text: ys.length ? `평균 ${fmt(mean)}` : undefined });
    if (kind === "vline") Object.assign(a, { x: xsN.length ? Math.min(...xsN) : undefined });
    if (kind === "band") Object.assign(a, { x: Math.min(...xsN), x2: Math.max(...xsN), text: "고른 구간" });
    if (kind === "trend") Object.assign(a, { rows: selPts.length ? selPts.map((p) => p.row) : undefined, series: selPts[0]?.series ?? cd.series[0]?.key });
    commit(`${annName(a)} 추가`, (d) => ({ ...d, annotations: [...d.annotations, a] }));
  }
  const send = (asMemo: boolean) => {
    const t = text.trim();
    if (!t) return;
    if (asMemo || ai !== "ok") {
      const x = xsN.length ? xsN.reduce((a, b) => a + b, 0) / xsN.length : (cd.series[0]?.points[0]?.x as number) ?? 0;
      commit("메모 남김", (d) => ({ ...d, memos: [...d.memos, { id: uid(), x, y: ys.length ? Math.max(...ys) : 0, text: t, rows: selPts.map((p) => p.row) }] }), { keepSel: false });
      if (!asMemo) toast("AI가 연결되지 않아 메모로 남겼어요.");
    } else {
      void runRequest(t);
    }
    setMode(null); setText("");
  };

  return (
    <div className="absolute z-30" style={{ left: Math.max(8, Math.min(pos.x - 170, 9999)), top: pos.y }}>
      <div className="flex items-center gap-0.5 rounded-pop border border-rule bg-paper p-1 shadow-pop" role="toolbar" aria-label="고른 것으로 할 일">
        <span className="max-w-[260px] truncate px-2 text-xs text-pencil">{label}</span>
        <Tool icon={<ChatText size={16} />} label="의견" k="C" on={mode === "opinion"} onClick={() => setMode(mode === "opinion" ? null : "opinion")} />
        <Tool icon={<Trash size={16} />} label="삭제" k="Del" on={mode === "delete"} onClick={() => (selPts.length && !sel.series ? setMode(mode === "delete" ? null : "delete") : doDelete("직접 제외"))} />
        <Tool icon={<Plus size={16} />} label="추가" k="A" on={mode === "add"} onClick={() => setMode(mode === "add" ? null : "add")} />
        {(sel.annotation || sel.memo) && <span className="flex items-center gap-1 px-2 text-xs text-pencil"><ArrowsOutSimple size={14} />끌어서 이동 · 방향키</span>}
        <Tool icon={<DotsThree size={16} />} label="더 보기" on={mode === "more"} onClick={() => setMode(mode === "more" ? null : "more")} />
      </div>
      {mode === "opinion" && (
        <div className="mt-1 w-[360px] rounded-pop border border-rule bg-paper p-2 shadow-pop">
          <textarea autoFocus rows={2} className="w-full resize-none rounded-ctl border border-rule p-2 outline-none focus:border-action" placeholder={selPts.length ? "예: 이 구간만 확대해 줘 / 이 점들은 왜 튀어?" : "이 부분에 대한 의견을 적어 주세요"}
            value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(false); if (e.key === "Escape") setMode(null); }} aria-label="의견" />
          <div className="mt-1.5 flex gap-1.5">
            <button className="btn btn-primary h-7" disabled={!text.trim()} onClick={() => send(false)}>{ai === "ok" ? "AI에게 요청" : "메모로 남기기"} <span className="opacity-70">Ctrl+Enter</span></button>
            {ai === "ok" && <button className="btn" disabled={!text.trim()} onClick={() => send(true)}>메모로만 남기기</button>}
          </div>
          {ai === "ok" && <p className="mt-1.5 text-xs text-pencil">AI에게는 고른 점의 요약만 가요. 답은 바로 바뀌지 않고 미리보기로 보여 드려요.</p>}
        </div>
      )}
      {mode === "delete" && (
        <Menu items={["직접 제외", "측정 오류", "이상값", "중복"].map((r) => [`그래프에서 빼기: ${r}`, () => doDelete(r)])} note="원본 파일은 바뀌지 않아요. 출처 줄에 제외한 개수가 붙어요." />
      )}
      {mode === "add" && (
        <Menu items={[
          ["메모 (화살표 달린 글)", () => add("note")],
          ["가로 기준선" + (ys.length ? " (고른 점 평균)" : ""), () => add("hline")],
          ...(cd.xType !== "band" ? [["세로 기준선", () => add("vline")] as [string, () => void]] : []),
          ...(xsN.length > 1 ? [["구간 칠하기", () => add("band")] as [string, () => void], ["추세선 (고른 점으로)", () => add("trend")] as [string, () => void], ["고른 구간 확대", () => add("zoom")] as [string, () => void]] : []),
          ...(selPts.length ? [["값 표시", () => add("labels")] as [string, () => void]] : []),
        ]} />
      )}
      {mode === "more" && (
        <Menu items={[
          ...(selPts.length ? [
            ["이 선택만 강조, 나머지 흐리게", () => commit("선택 강조", (d) => ({ ...d, spec: { ...d.spec, highlight: selPts.flatMap((p) => p.rows) } }))] as [string, () => void],
            ["시트에서 이 행 보기", () => { setState({ view: "sheet", hoverRow: selPts[0].row }); }] as [string, () => void],
            ["고른 점 숫자 복사", () => { void navigator.clipboard.writeText(["x\ty", ...selPts.map((p) => `${fmtX(p.x, cd.xType)}\t${p.y}`)].join("\n")); toast(`${selPts.length}개 점을 복사했어요. 엑셀에 붙여 넣을 수 있어요.`); }] as [string, () => void],
          ] : []),
          ...(doc.spec.highlight.length ? [["강조 풀기", () => commit("강조 풀기", (d) => ({ ...d, spec: { ...d.spec, highlight: [] } }))] as [string, () => void]] : []),
          ...(sel.annotation ? [["글자 고치기", () => { const a = doc.annotations.find((q) => q.id === sel.annotation); const t = prompt("글자", a?.text ?? ""); if (t != null) commit("메모 글자 고침", (d) => ({ ...d, annotations: d.annotations.map((q) => (q.id === sel.annotation ? { ...q, text: t } : q)) })); }] as [string, () => void]] : []),
          ["선택 풀기 (Esc)", () => clearSel()],
        ]} />
      )}
    </div>
  );
}

function Tool({ icon, label, k, on, onClick }: { icon: React.ReactNode; label: string; k?: string; on?: boolean; onClick: () => void }) {
  return (
    <button className={`btn btn-quiet ${on ? "!bg-action-wash text-action-ink" : ""}`} onClick={onClick} title={k ? `${label} (${k})` : label} aria-pressed={on}>
      {icon}<span>{label}</span>
    </button>
  );
}
function Menu({ items, note }: { items: [string, () => void][]; note?: string }) {
  return (
    <div className="mt-1 w-[280px] rounded-pop border border-rule bg-paper py-1 shadow-pop" role="menu">
      {items.map(([l, f]) => <button key={l} role="menuitem" className="block w-full px-3 py-1.5 text-left hover:bg-ground" onClick={f}>{l}</button>)}
      {note && <p className="border-t border-rule px-3 pb-1 pt-1.5 text-xs text-pencil">{note}</p>}
    </div>
  );
}
const annName = (a?: Annotation) => (!a ? "표시" : a.kind === "note" ? "메모" : a.kind === "hline" ? "가로 기준선" : a.kind === "vline" ? "세로 기준선" : a.kind === "band" ? "구간" : a.kind === "trend" ? "추세선" : "값 표시");

function DescriptionBlock({ ds, doc }: { ds: Dataset; doc: Doc }) {
  const ai = useStore((s) => s.ai.state);
  const job = useStore((s) => s.job);
  const facts = useMemo(() => computeFacts(buildChartData(ds, doc)), [ds, doc]);
  const desc = doc.description;
  const check = desc ? checkNumbers(desc.template, facts) : null;
  const [showFacts, setShowFacts] = useState(false);
  const parts = desc ? desc.template.split(/(\{F\d+\})/g) : [];
  const describing = job?.steps[job.step] === "설명";
  return (
    <section className="shrink-0 border-t border-rule px-5 py-3" aria-label="설명">
      {desc && describing ? (
        <DescribeLoading note={job?.note} rewriting />
      ) : desc ? (
        <>
          <p className="max-w-[72ch] text-base leading-[1.7]">
            {parts.map((p, i) => {
              const m = /^\{(F\d+)\}$/.exec(p);
              if (!m) return <span key={i}>{p}</span>;
              const f = facts.find((q) => q.id === m[1]);
              if (!f) return <mark key={i} className="bg-red-wash px-0.5 text-red">{p}</mark>;
              return (
                <button key={i} className="num rounded-mark px-0.5 font-[650] underline decoration-rule decoration-2 underline-offset-4 hover:bg-hx focus:bg-hx"
                  title={`${f.label}${f.rows.length ? ` · 시트 ${f.rows.slice(0, 3).map((r) => r + 1).join(", ")}행` : ""}`}
                  onMouseEnter={() => f.rows[0] != null && setState({ hoverRow: f.rows[0] })} onFocus={() => f.rows[0] != null && setState({ hoverRow: f.rows[0] })}
                  onMouseLeave={() => setState({ hoverRow: null })}
                  onClick={() => f.rows.length && select({ points: f.rows.slice(0, 50).map((r) => ({ row: r, series: cdSeriesFor(ds, doc, r) })) })}>
                  {f.text}
                </button>
              );
            })}
          </p>
          <div className="mt-1.5 flex items-center gap-3 text-xs">
            {check && check.bad.length === 0 && check.unknownRefs.length === 0 ? (
              <span className="text-pencil">숫자 {check.total}개가 원본과 일치해요{desc.polished ? " · 문장 다듬음" : ""}</span>
            ) : (
              <span className="font-[650] text-red">숫자 {check!.bad.length + check!.unknownRefs.length}개가 원본과 달라요. 빨간 숫자를 눌러 확인해 주세요.</span>
            )}
            <button className="text-action underline-offset-2 hover:underline" onClick={() => setShowFacts((v) => !v)}>{showFacts ? "사실표 닫기" : "사실표 보기"}</button>
            <button className="text-action underline-offset-2 hover:underline" disabled={ai !== "ok"} onClick={() => void describeNow()}>다시 쓰기</button>
            <button className="text-action underline-offset-2 hover:underline" onClick={() => amend((d) => ({ ...d, description: null }))}>설명 지우기</button>
          </div>
        </>
      ) : describing ? (
        <DescribeLoading note={job?.note} />
      ) : (
        <div className="flex items-center gap-3 text-pencil">
          <span>{ai === "ok" ? "그래프 설명이 아직 없어요." : "AI가 연결되면 그래프 설명을 써 드려요. 숫자는 코드가 원본에서 계산해요."}</span>
          <button className="btn" disabled={ai !== "ok"} onClick={() => void describeNow()} title={ai === "ok" ? undefined : "내 PC AI가 연결되지 않았어요"}>설명 쓰기</button>
          <button className="text-action underline-offset-2 hover:underline" onClick={() => setShowFacts((v) => !v)}>{showFacts ? "사실표 닫기" : "사실표 보기"}</button>
        </div>
      )}
      {showFacts && (
        <table className="mt-2 w-full max-w-[640px] text-xs">
          <tbody>{facts.map((f) => <tr key={f.id} className="border-t border-rule"><td className="w-10 py-1 text-pencil">{f.id}</td><td className="py-1">{f.label}</td><td className="num py-1 text-right">{f.text}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

function cdSeriesFor(ds: Dataset, doc: Doc, row: number) {
  if (!doc.spec.color) return doc.spec.y[0];
  const r = ds.rows.find((x) => x.__row === row);
  return `${doc.spec.y[0]}|${String(r?.[doc.spec.color] ?? "(빈 칸)")}`;
}

const WORKING: Record<string, string> = { 기획: "AI가 요청을 읽고 바꿀 점을 정하는 중", 그리기: "새 그래프를 그리는 중", 점검: "AI가 그래프 그림을 점검하는 중", "표 확인": "AI가 표에서 x·y를 고르는 중" };

/** A badge over the chart while an AI step that changes it is running. The description has its own. */
function AiWorking() {
  const job = useStore((s) => s.job);
  const label = job ? WORKING[job.steps[job.step]] : undefined;
  if (!label) return null;
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-pop border border-rule bg-paper/95 px-3 py-1.5 text-sm shadow-pop" aria-hidden>
      <Spinner />{label}{job?.note ? <span className="text-xs text-pencil">· {job.note}</span> : null}
    </div>
  );
}

function DescribeLoading({ note, rewriting }: { note?: string; rewriting?: boolean }) {
  return (
    <div aria-busy="true">
      <p className="mb-2 flex items-center gap-2 text-pencil"><Spinner />{rewriting ? "설명을 다시 쓰는 중이에요" : "그래프 설명을 쓰는 중이에요"}{note ? ` · ${note}` : ""}</p>
      <div className="space-y-2"><div className="skeleton shimmer h-4 w-3/4" /><div className="skeleton shimmer h-4 w-1/2" /></div>
    </div>
  );
}
