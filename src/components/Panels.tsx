import { X } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { checkStatus } from "../lib/ai";
import { buildChartData, effectiveRows, fmtDate } from "../lib/chartdata";
import { computeFacts, fillFacts } from "../lib/facts";
import { viewOf } from "../lib/ops";
import { datasetFromBuffer, openFiles } from "../lib/files";
import { MAX_TABS } from "../lib/tabs";
import { baseName, download, svgString, svgToPng, toPptx } from "../lib/export";
import { commit, defaultSpec, emptyDoc, goTo, setState, toast, useStore, type Settings } from "../lib/store";
import { matchTemplate, opsFromTemplate, removeTemplate, saveTemplate, specFromTemplate } from "../lib/templates";
import type { Dataset, Doc } from "../lib/types";
import { CandidatesPanel } from "./CandidatesPanel";
import { Chart } from "./Chart";
import { MergePanel } from "./MergePanel";
import { PaperExport } from "./PaperExport";
import { ReportPanel } from "./ReportPanel";
import { Spinner } from "./Spinner";

export function Panels() {
  const panel = useStore((s) => s.panel);
  if (!panel) return null;
  const close = () => setState({ panel: null });
  const body = panel === "export" ? <ExportPanel /> : panel === "template" ? <TemplatePanel /> : panel === "diagnostics" ? <DiagnosticsPanel />
    : panel === "batch" ? <BatchPanel /> : panel === "compare" ? <ComparePanel /> : panel === "merge" ? <MergePanel /> : panel === "candidates" ? <CandidatesPanel /> : panel === "report" ? <ReportPanel /> : null;
  const title = { export: "내보내기", template: "양식", diagnostics: "진단과 설정", batch: "여러 파일 열기", compare: "나란히 비교", merge: "탭 합치기", candidates: "볼 만한 그래프 찾기", report: "보고서 묶기", palette: "", help: "" }[panel];
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-ink/25 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[84vh] flex-col rounded-pop bg-paper shadow-pop ${panel === "compare" || panel === "report" ? "w-[min(1200px,94vw)]" : panel === "candidates" || panel === "merge" || panel === "export" ? "w-[min(980px,94vw)]" : "w-[min(760px,94vw)]"}`}>
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-rule px-4">
          <h2 className="text-base font-[650]">{title}</h2>
          <button className="btn btn-quiet px-1.5" onClick={close} aria-label="닫기"><X size={16} /></button>
        </div>
        <div className="min-h-0 overflow-y-auto p-4">{body}</div>
      </div>
    </div>
  );
}

const SIZES = [
  { id: "report", label: "보고서 (16:9)", w: 1280, h: 720 },
  { id: "doc", label: "문서 본문 (4:3)", w: 960, h: 720 },
  { id: "square", label: "정사각", w: 900, h: 900 },
] as const;

function ExportPanel() {
  const [mode, setMode] = useState<"plain" | "paper">(() => (localStorage.getItem("gg-export-mode") === "paper" ? "paper" : "plain"));
  const pick = (m: "plain" | "paper") => { setMode(m); localStorage.setItem("gg-export-mode", m); };
  return (
    <div>
      <div className="mb-4 flex gap-0 border-b border-rule" role="tablist" aria-label="내보내기 갈래">
        {([["plain", "일반"], ["paper", "논문용"]] as const).map(([m, l]) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => pick(m)}
            className={`-mb-px border-b-2 px-3 py-1.5 ${mode === m ? "border-ink font-[650]" : "border-transparent text-pencil hover:text-ink"}`}>{l}</button>
        ))}
      </div>
      {mode === "paper" ? <PaperExport /> : <PlainExport />}
    </div>
  );
}

function PlainExport() {
  const ds = useStore((s) => s.ds)!;
  const doc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null)) as Doc;
  const [size, setSize] = useState<(typeof SIZES)[number]["id"]>("report");
  const [withText, setWithText] = useState(true);
  const [busy, setBusy] = useState<string | false>(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const s = SIZES.find((x) => x.id === size)!;
  const name = baseName(ds.fileName);
  const facts = useMemo(() => computeFacts(buildChartData(ds, doc)), [ds, doc]);
  const descText = doc.description ? fillFacts(doc.description.template, facts) : "";

  const run = async (kind: "png" | "svg" | "pptx" | "csv" | "copy") => {
    if (!svgRef.current) return;
    setBusy(kind);
    try {
      if (kind === "png") download(await svgToPng(svgRef.current, 2), `${name}_그래프.png`);
      if (kind === "svg") download(new Blob([svgString(svgRef.current)], { type: "image/svg+xml" }), `${name}_그래프.svg`);
      if (kind === "pptx") download(await toPptx(ds, doc, withText), `${name}_그래프.pptx`);
      if (kind === "csv") download(new Blob(["\ufeff" + cleanCsv(ds, doc)], { type: "text/csv" }), `${name}_정리본.csv`);
      if (kind === "copy") {
        const png = await svgToPng(svgRef.current, 2);
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        toast("그래프 그림을 복사했어요. 한글·워드·PPT에 붙여 넣으세요.");
      }
      if (kind !== "copy") toast("내려받았어요. 원본 파일은 그대로예요.");
    } catch {
      toast("내보내지 못했어요. 다시 시도해 주세요.", "error");
    } finally { setBusy(false); }
  };

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_220px]">
      <div>
        <div className="overflow-hidden rounded-ctl border border-rule" style={{ aspectRatio: `${s.w}/${s.h}` }}>
          <div style={{ width: s.w, height: s.h, transform: `scale(${440 / s.w})`, transformOrigin: "0 0" }}>
            <Chart ref={svgRef} ds={ds} doc={doc} width={s.w} height={s.h} />
          </div>
        </div>
        {withText && descText && <p className="mt-2 text-pencil">{descText}</p>}
      </div>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-xs font-[650] text-pencil">크기</legend>
          {SIZES.map((x) => (
            <label key={x.id} className="flex h-7 items-center gap-2">
              <input type="radio" name="size" checked={size === x.id} onChange={() => setSize(x.id)} />
              {x.label} <span className="num text-xs text-pencil">{x.w}×{x.h}</span>
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={withText} onChange={(e) => setWithText(e.target.checked)} disabled={!doc.description} />
          설명 문장 함께 넣기 (PPT)
        </label>
        <div className="flex flex-col gap-1.5">
          <button className="btn btn-primary justify-center" disabled={!!busy} onClick={() => void run("png")}>{busy === "png" ? <><Spinner />만드는 중</> : "그림(PNG) 내려받기"}</button>
          <button className="btn justify-center" disabled={!!busy} onClick={() => void run("copy")}>{busy === "copy" ? <><Spinner />만드는 중</> : "그림 복사"}</button>
          <button className="btn justify-center" disabled={!!busy} onClick={() => void run("pptx")}>{busy === "pptx" ? <><Spinner />만드는 중</> : "파워포인트 (고칠 수 있는 차트)"}</button>
          <button className="btn justify-center" disabled={!!busy} onClick={() => void run("svg")}>{busy === "svg" ? <><Spinner />만드는 중</> : "SVG (벡터)"}</button>
          <button className="btn justify-center" disabled={!!busy} onClick={() => void run("csv")}>{busy === "csv" ? <><Spinner />만드는 중</> : "정리한 표 (CSV)"}</button>
        </div>
        <p className="text-xs text-pencil">정리한 표에는 앱에서 고친 값과 제외 표시가 들어가요. 원본 파일은 바뀌지 않아요.</p>
      </div>
    </div>
  );
}

function cleanCsv(ds: Dataset, doc: Doc) {
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  if (doc.ops?.length) {
    // with data steps the cleaned table is what the chart draws from
    const v = viewOf(ds, doc);
    const h = v.columns.map((c) => `${c.name}${c.unit ? ` (${c.unit})` : ""}`);
    const body = v.rows.map((r) => v.columns.map((c) => (c.type === "date" && typeof r[c.key] === "number" ? fmtDate(r[c.key] as number) : r[c.key])).map(esc).join(","));
    return [h.map(esc).join(","), ...body].join("\r\n");
  }
  const head = [...ds.columns.map((c) => `${c.name}${c.unit ? ` (${c.unit})` : ""}`), "시트 행", "제외 이유"];
  const lines = effectiveRows(ds, doc).map((r) => [
    ...ds.columns.map((c) => (c.type === "date" && typeof r[c.key] === "number" ? fmtDate(r[c.key] as number) : r[c.key])),
    r.__row + 1, doc.excluded[r.__row] ?? "",
  ].map(esc).join(","));
  return [head.map(esc).join(","), ...lines].join("\r\n");
}

function TemplatePanel() {
  const ds = useStore((s) => s.ds)!;
  const doc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null)) as Doc;
  const templates = useStore((s) => s.templates);
  const [name, setName] = useState(doc.spec.title.slice(0, 30));
  const [withDesc, setWithDesc] = useState(true);
  const match = matchTemplate(ds);
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1 font-[650]">지금 그래프를 양식으로 저장</h3>
        <p className="mb-2 text-pencil">머리글 이름으로 기억해요. 다음에 같은 머리글의 파일을 열면 이 모양으로 바로 그려요.</p>
        <div className="flex items-center gap-2">
          <label htmlFor="tname" className="sr-only">양식 이름</label>
          <input id="tname" className="ctl h-8 flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 충전 시험 보고용" />
          <label className="flex items-center gap-1.5 text-xs text-pencil"><input type="checkbox" checked={withDesc} onChange={(e) => setWithDesc(e.target.checked)} />설명도 자동으로</label>
          <button className="btn btn-primary" disabled={!name.trim()} onClick={() => { saveTemplate(name.trim(), ds, doc, withDesc); toast(`양식 「${name.trim()}」을 저장했어요.`); }}>저장</button>
        </div>
        <p className="mt-1.5 text-xs text-pencil">기억하는 열: {[doc.spec.x, ...doc.spec.y, doc.spec.color].filter(Boolean).map((k) => ds.columns.find((c) => c.key === k)?.name ?? k!.replace(/^[np]_/, "")).join(", ")}</p>
      </section>
      <section className="border-t border-rule pt-4">
        <h3 className="mb-2 font-[650]">저장한 양식</h3>
        {templates.length === 0 ? <p className="text-pencil">아직 없어요.</p> : (
          <ul className="divide-y divide-rule">
            {templates.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-[650]">{t.name}{match?.id === t.id && <span className="ml-2 font-normal text-action">이 파일에 맞아요</span>}</p>
                  <p className="truncate text-xs text-pencil">{t.headers.slice(0, 6).join(" · ")}</p>
                </div>
                <button className="btn" onClick={() => {
                  const spec = specFromTemplate(t, ds);
                  commit(`양식 「${t.name}」 적용`, (d) => ({ ...d, spec, ops: opsFromTemplate(t, ds) }));
                  setState({ panel: null, view: "chart" });
                }}>적용</button>
                <button className="btn btn-quiet text-pencil" onClick={() => removeTemplate(t.id)}>지우기</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DiagnosticsPanel() {
  const settings = useStore((s) => s.settings);
  const ai = useStore((s) => s.ai);
  const [base, setBase] = useState(settings.aiBase);
  const [probe, setProbe] = useState<string | null>(null);
  const set = (p: Partial<Settings>) => setState((s) => ({ settings: { ...s.settings, ...p } }));
  const test = async () => {
    setProbe("확인하는 중…");
    const st = await checkStatus(base);
    setProbe(st.state === "ok" ? `연결됐어요: ${st.model}${st.vision ? " · 그림 보기 가능" : " · 그림 보기 불가"}` : st.state === "loading" ? "AI를 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요." : "연결되지 않았어요. 시작 파일(start.bat)로 앱을 열었는지 확인해 주세요.");
  };
  const rows: [string, string][] = [
    ["상태", ai.state === "ok" ? "연결됨" : ai.state === "loading" ? "불러오는 중" : ai.state === "checking" ? "확인 중" : "연결 안 됨"],
    ["모델", ai.model ?? "-"],
    ["그림 보기", ai.state === "ok" ? (ai.vision ? "가능" : "불가") : "-"],
    ["문맥 크기", ai.ctx ? `${ai.ctx.toLocaleString("ko-KR")} 토큰` : "-"],
    ["마지막 속도", ai.tps ? `초당 ${ai.tps.toFixed(1)} 토큰` : "-"],
  ];
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 font-[650]">내 PC AI</h3>
        <dl className="grid grid-cols-[100px_1fr] gap-y-1">
          {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-pencil">{k}</dt><dd className="num break-all">{v}</dd></div>)}
        </dl>
      </section>
      <section className="border-t border-rule pt-4">
        <label htmlFor="aibase" className="mb-1 block font-[650]">AI 주소</label>
        <p className="mb-2 text-xs text-pencil">비워 두면 이 화면을 연 곳의 AI를 써요(start.bat 기본). 다른 PC의 AI를 쓸 때만 http://192.168.0.10:8080 처럼 적어요.</p>
        <div className="flex gap-2">
          <input id="aibase" className="ctl h-8 flex-1" value={base} onChange={(e) => setBase(e.target.value)} placeholder="비워 두면 자동" />
          <button className="btn" onClick={() => void test()}>연결 확인</button>
          <button className="btn btn-primary" onClick={() => { set({ aiBase: base.trim() }); toast("AI 주소를 저장했어요."); }}>저장</button>
        </div>
        {probe && <p className="mt-1.5 flex items-center gap-2 text-pencil" role="status">{probe === "확인하는 중…" && <Spinner />}{probe}</p>}
      </section>
      <section className="border-t border-rule pt-4 space-y-2">
        <h3 className="font-[650]">AI가 하는 일</h3>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.autoDescribe} onChange={(e) => set({ autoDescribe: e.target.checked })} />그래프를 바꾸면 설명을 새로 쓰기</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.polish} onChange={(e) => set({ polish: e.target.checked })} />설명 문장을 한 번 더 다듬기</label>
        <label className="flex items-center gap-2">
          그림 점검
          <select className="ctl" value={settings.reviewPasses} onChange={(e) => set({ reviewPasses: +e.target.value as 0 | 1 | 2 })}>
            <option value={0}>하지 않음 (빠름)</option><option value={1}>1번</option><option value={2}>2번 (꼼꼼)</option>
          </select>
        </label>
        <p className="text-xs text-pencil">AI 요청은 매번 새로 시작하고 필요한 요약만 보내요. 예전 대화가 쌓여 답이 흐려지지 않아요.</p>
      </section>
      <section className="border-t border-rule pt-4">
        <h3 className="mb-1 font-[650]">작업 공간</h3>
        <p className="mb-2 text-pencil">작업 흐름과 양식은 이 PC의 브라우저 안에만 저장돼요. 원본 파일은 저장하지 않아요.</p>
        <button className="btn text-red" onClick={() => { if (confirm("지금 작업과 흐름을 모두 지울까요? 양식은 남아요.")) { setState({ ds: null, nodes: {}, current: null, redo: [], panel: null, proposal: null }); } }}>지금 작업 지우기</button>
      </section>
    </div>
  );
}

interface BatchItem { file: File; status: "wait" | "ok" | "fail"; note?: string; ds?: Dataset; png?: Blob }

function BatchPanel() {
  const files = useStore((s) => s.batch) ?? [];
  const templates = useStore((s) => s.templates);
  const slots = useStore((s) => MAX_TABS - s.tabs.length);
  const [tid, setTid] = useState<string>(templates[0]?.id ?? "");
  const [items, setItems] = useState<BatchItem[]>(() => files.map((file) => ({ file, status: "wait" })));
  const [cur, setCur] = useState<{ ds: Dataset; doc: Doc } | null>(null);
  const [running, setRunning] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const run = async () => {
    setRunning(true);
    const t = templates.find((x) => x.id === tid) ?? null;
    const out: BatchItem[] = [];
    for (const it of items) {
      try {
        const ds = await datasetFromBuffer(await it.file.arrayBuffer(), it.file.name);
        const spec = t ? specFromTemplate(t, ds) : defaultSpec(ds);
        setCur({ ds, doc: { ...emptyDoc(spec), ops: t ? opsFromTemplate(t, ds) : [] } });
        await waitFrame();
        const png = await svgToPng(svgRef.current!, 2);
        out.push({ ...it, status: "ok", png });
      } catch (e) {
        out.push({ ...it, status: "fail", note: e instanceof Error ? e.message : "읽지 못했어요" });
      }
      setItems([...out, ...items.slice(out.length)]);
    }
    setRunning(false);
  };
  const zip = async () => {
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    for (const it of items) if (it.png) z.file(`${baseName(it.file.name)}_그래프.png`, it.png);
    download(await z.generateAsync({ type: "blob" }), "그래프_묶음.zip");
  };
  const done = items.filter((i) => i.status === "ok").length;

  return (
    <div className="space-y-4">
      <section className="rounded-ctl border border-rule p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-[650]">각각 탭으로 열기</p>
            <p className="text-xs leading-[1.6] text-pencil [word-break:keep-all]">
              파일마다 탭이 생겨서 하나씩 다듬어요. 놓은 순서대로 열고, 마지막 파일이 화면에 와요.
              {slots < files.length ? ` 지금은 ${slots}개만 더 열 수 있어요(최대 ${MAX_TABS}개).` : ""}
            </p>
          </div>
          <button className="btn btn-primary" disabled={running || slots === 0} onClick={() => { setState({ panel: null, batch: null }); openFiles(files, { each: true }); }}>탭으로 열기</button>
        </div>
      </section>
      <h3 className="pt-1 font-[650]">같은 양식으로 한꺼번에 그리기</h3>
      <p className="text-pencil">파일 {files.length}개를 같은 모양으로 그려서 그림으로 묶어 드려요. 원본 파일은 바뀌지 않아요.</p>
      <label className="flex items-center gap-2">
        양식
        <select className="ctl flex-1" value={tid} onChange={(e) => setTid(e.target.value)}>
          <option value="">양식 없이 자동으로</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <ul className="divide-y divide-rule rounded-ctl border border-rule">
        {items.map((it, i) => (
          <li key={`${i}-${it.file.name}`} className="flex items-center justify-between gap-3 px-3 py-1.5">
            <span className="truncate">{it.file.name}</span>
            <span className={`shrink-0 text-xs ${it.status === "fail" ? "text-red" : "text-pencil"}`}>{it.status === "ok" ? "완료" : it.status === "fail" ? it.note : running ? "기다리는 중" : ""}</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <button className="btn" disabled={running} onClick={() => void run()}>{running ? <><Spinner />그리는 중 {done}/{items.length}</> : "한꺼번에 그리기"}</button>
        <button className="btn" disabled={!done || running} onClick={() => void zip()}>그림 {done}개 묶어 내려받기</button>
      </div>
      {cur && (
        <div className="pointer-events-none fixed -left-[9999px] top-0" aria-hidden>
          <Chart ref={svgRef} ds={cur.ds} doc={cur.doc} width={1280} height={720} />
        </div>
      )}
    </div>
  );
}

function ComparePanel() {
  const ds = useStore((s) => s.ds)!;
  const nodes = useStore((s) => s.nodes);
  const current = useStore((s) => s.current)!;
  const list = Object.values(nodes).sort((a, b) => a.at - b.at);
  const [a, setA] = useState(nodes[current]?.parent ?? list[0]?.id);
  const [b, setB] = useState(current);
  useEffect(() => { if (!nodes[a]) setA(list[0]?.id); }, [a, nodes, list]);
  const pick = (v: string, set: (s: string) => void) => (
    <select className="ctl w-full" value={v} onChange={(e) => set(e.target.value)}>
      {list.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
    </select>
  );
  return (
    <div className="grid grid-cols-2 gap-4">
      {[[a, setA], [b, setB]].map(([id, set], i) => (
        <div key={i} className="space-y-2">
          {pick(id as string, set as (s: string) => void)}
          <div className="overflow-hidden rounded-ctl border border-rule">
            {nodes[id as string] && <Chart ds={ds} doc={nodes[id as string].doc} width={560} height={380} />}
          </div>
          <button className="btn" onClick={() => { goTo(id as string); setState({ panel: null, view: "chart" }); }}>이 단계로 가기</button>
        </div>
      ))}
    </div>
  );
}
