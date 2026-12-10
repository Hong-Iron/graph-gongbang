import { ArrowDown, ArrowUp, DotsSixVertical, Sparkle } from "@phosphor-icons/react";
import { createRef, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { buildChartData } from "../lib/chartdata";
import { baseName, download, svgToPng } from "../lib/export";
import { computeFacts, fillFacts, type Fact } from "../lib/facts";
import { ruleCaption, summaryOf } from "../lib/paper";
import { aiReady, reportSummaryFromAi } from "../lib/pipeline";
import { loadReport, saveReport, toDocx, toPdf, type ReportConfig } from "../lib/report";
import { toast, useStore } from "../lib/store";
import { peekTab } from "../lib/tabs";
import type { Dataset, Doc } from "../lib/types";
import { Chart } from "./Chart";
import { Spinner } from "./Spinner";

interface Item { id: string; name: string; ds: Dataset; doc: Doc }
const W = 960, H = 600;
const titleOf = (it: Item) => it.doc.spec.title || baseName(it.name);
const optsOf = (c: ReportConfig, id: string) => c.opts[id] ?? { caption: true, desc: true, table: true };

/** 보고서 묶기: the current graph of every open tab, in an order the user sets, as one Word or PDF document. */
export function ReportPanel() {
  const tabs = useStore((s) => s.tabs);
  const activeDoc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null));
  const [items, setItems] = useState<Item[] | null>(null);
  const [cfg, setCfg] = useState<ReportConfig>(loadReport);
  const [busy, setBusy] = useState<string | false>(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const refs = useRef(new Map<string, RefObject<SVGSVGElement | null>>());
  const ref = (id: string) => { let r = refs.current.get(id); if (!r) { r = createRef<SVGSVGElement>(); refs.current.set(id, r); } return r; };
  const put = (patch: Partial<ReportConfig>) => setCfg((c) => { const n = { ...c, ...patch }; saveReport(n); return n; });

  useEffect(() => {
    let live = true;
    void (async () => {
      const out: Item[] = [];
      for (const t of tabs) { if (t.missing) continue; const p = await peekTab(t.id); if (p) out.push({ id: t.id, ...p }); }
      if (live) setItems(out);
    })();
    return () => { live = false; };
  }, [tabs, activeDoc]);

  const ordered = useMemo(() => {
    if (!items) return [];
    const pos = (id: string) => { const i = cfg.order.indexOf(id); return i < 0 ? 1e6 + tabs.findIndex((t) => t.id === id) : i; };
    return [...items].sort((a, b) => pos(a.id) - pos(b.id));
  }, [items, cfg.order, tabs]);
  const included = ordered.filter((it) => !cfg.off.includes(it.id));

  const move = (id: string, to: number) => {
    const ids = ordered.map((x) => x.id).filter((x) => x !== id);
    ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
    put({ order: ids });
  };
  const toggle = (id: string) => put({ off: cfg.off.includes(id) ? cfg.off.filter((x) => x !== id) : [...cfg.off, id] });
  const setOpt = (id: string, k: "caption" | "desc" | "table", v: boolean) => put({ opts: { ...cfg.opts, [id]: { ...optsOf(cfg, id), [k]: v } } });

  const parts = (it: Item) => {
    const cd = buildChartData(it.ds, it.doc);
    const facts = computeFacts(cd);
    return { cd, facts, desc: it.doc.description ? fillFacts(it.doc.description.template, facts) : null };
  };

  const writeSummary = async () => {
    // one numbering across all graphs, so the AI can cite any of them
    const all: Fact[] = [];
    for (const it of included) for (const f of parts(it).facts.slice(0, 12)) all.push({ ...f, id: `F${all.length + 1}`, label: `[${titleOf(it)}] ${f.label}` });
    setBusy("summary");
    const t = await reportSummaryFromAi(included.map((it) => ({ title: titleOf(it), spec: `${it.doc.spec.xTitle || "x"}에 따른 ${it.doc.spec.yTitle || "y"}` })), all);
    setBusy(false);
    if (t) put({ summary: fillFacts(t, all) }); else toast("AI가 요약을 쓰지 못했어요. 직접 적어 주세요.", "error");
  };

  const build = async (kind: "docx" | "pdf") => {
    if (!included.length) return;
    setBusy(kind);
    try {
      const blocks = [];
      for (const it of included) {
        const svg = ref(it.id).current;
        if (!svg) throw new Error("그래프가 아직 그려지지 않았어요");
        const o = optsOf(cfg, it.id);
        const p = parts(it);
        blocks.push({ title: titleOf(it), png: await svgToPng(svg, 2), w: W, h: H, caption: o.caption ? ruleCaption(p.cd, it.doc, "ko") : null, desc: o.desc ? p.desc : null, table: o.table ? summaryOf(p.cd) : null });
      }
      const data = { title: cfg.title.trim() || "보고서", date: cfg.date.trim(), summary: cfg.summary.trim(), items: blocks };
      const name = baseName(data.title);
      if (kind === "docx") download(await toDocx(data), `${name}.docx`);
      else download(await toPdf(data), `${name}.pdf`);
      toast(kind === "docx" ? "Word 파일을 내려받았어요. Word에서 그대로 고칠 수 있어요." : "PDF를 내려받았어요.");
    } catch (e) {
      toast(e instanceof Error && e.message.includes("그래프") ? e.message : "보고서를 만들지 못했어요. 다시 시도해 주세요.", "error");
    } finally { setBusy(false); }
  };

  if (!items) return <p className="flex items-center gap-2 py-10 text-pencil"><Spinner />탭의 그래프를 불러오는 중</p>;

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_300px]">
      <div className="min-w-0">
        <h3 className="mb-1 font-[650]">넣을 그래프 <span className="num font-normal text-pencil">{included.length}/{ordered.length}</span></h3>
        <p className="mb-2 text-xs text-pencil [word-break:keep-all]">열린 탭마다 지금 보고 있는 그래프가 들어가요. 끌거나 화살표로 순서를 바꿔요.</p>
        <ol className="space-y-2">
          {ordered.map((it, i) => {
            const on = !cfg.off.includes(it.id);
            const o = optsOf(cfg, it.id);
            const p = on ? parts(it) : null;
            return (
              <li key={it.id} draggable onDragStart={(e) => { setDragging(it.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragging(null)}
                onDragOver={(e) => { if (dragging) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (dragging && dragging !== it.id) move(dragging, i); setDragging(null); }}
                className={`flex gap-3 rounded-ctl border p-2 ${on ? "border-rule" : "border-dashed border-rule opacity-60"} ${dragging === it.id ? "bg-action-wash" : "bg-paper"}`}>
                <div className="flex shrink-0 flex-col items-center gap-0.5 text-pencil">
                  <DotsSixVertical size={16} className="cursor-grab" aria-hidden />
                  <button className="rounded p-0.5 hover:bg-ground disabled:opacity-30" disabled={i === 0} onClick={() => move(it.id, i - 1)} aria-label={`${titleOf(it)} 위로`}><ArrowUp size={13} /></button>
                  <button className="rounded p-0.5 hover:bg-ground disabled:opacity-30" disabled={i === ordered.length - 1} onClick={() => move(it.id, i + 1)} aria-label={`${titleOf(it)} 아래로`}><ArrowDown size={13} /></button>
                </div>
                <div className="w-40 shrink-0 overflow-hidden border border-rule bg-white sm:w-52 [&>svg]:h-auto [&>svg]:w-full">
                  <Chart ref={ref(it.id)} ds={it.ds} doc={it.doc} width={W} height={H} paper={{ mono: false, bare: true }} />
                </div>
                <div className="min-w-0 flex-1">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={on} onChange={() => toggle(it.id)} />
                    <span className="min-w-0"><span className="block truncate font-[650]">{on ? `${included.indexOf(it) + 1}. ` : ""}{titleOf(it)}</span><span className="block truncate text-xs text-pencil">{it.name}</span></span>
                  </label>
                  {on && (
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-6 text-[13px]">
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={o.caption} onChange={(e) => setOpt(it.id, "caption", e.target.checked)} />그림 설명</label>
                      <label className={`flex items-center gap-1.5 ${p?.desc ? "" : "text-pencil"}`} title={p?.desc ? undefined : "이 그래프에는 아직 설명 문장이 없어요"}><input type="checkbox" checked={o.desc && !!p?.desc} disabled={!p?.desc} onChange={(e) => setOpt(it.id, "desc", e.target.checked)} />그래프 설명</label>
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={o.table} onChange={(e) => setOpt(it.id, "table", e.target.checked)} />결과 요약표</label>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="space-y-3">
        <label className="block"><span className="mb-1 block text-xs font-[650] text-pencil">보고서 제목</span><input className="ctl w-full" value={cfg.title} onChange={(e) => put({ title: e.target.value })} /></label>
        <label className="block"><span className="mb-1 block text-xs font-[650] text-pencil">날짜</span><input className="ctl w-full" value={cfg.date} onChange={(e) => put({ date: e.target.value })} /></label>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-[650] text-pencil">전체 요약 (선택)</span>
            {aiReady() && <button className="btn btn-quiet h-6 px-1.5 text-xs" disabled={!!busy || !included.length} onClick={() => void writeSummary()}>{busy === "summary" ? <><Spinner />쓰는 중</> : <><Sparkle size={13} aria-hidden />AI로 쓰기</>}</button>}
          </div>
          <textarea className="ctl min-h-[110px] w-full py-1.5 leading-[1.6] [word-break:keep-all]" value={cfg.summary} onChange={(e) => put({ summary: e.target.value })} placeholder="비워 두면 요약 없이 만들어요." aria-label="전체 요약" />
          {aiReady() && <p className="text-xs text-pencil [word-break:keep-all]">AI 요약 속 숫자는 앱이 계산한 값만 들어가요.</p>}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-rule pt-3">
          <button className="btn btn-primary justify-center" disabled={!!busy || !included.length} onClick={() => void build("docx")}>{busy === "docx" ? <><Spinner />만드는 중</> : "Word (.docx)로 저장"}</button>
          <button className="btn justify-center" disabled={!!busy || !included.length} onClick={() => void build("pdf")}>{busy === "pdf" ? <><Spinner />만드는 중</> : "PDF로 저장"}</button>
        </div>
        <p className="text-xs leading-[1.6] text-pencil [word-break:keep-all]">고른 그래프와 순서, 제목은 이 PC에 기억돼서 다시 열면 이어서 고칠 수 있어요.</p>
      </div>
    </div>
  );
}
