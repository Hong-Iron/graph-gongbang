import { CheckCircle, Copy, Sparkle } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildChartData } from "../lib/chartdata";
import { computeFacts, fillFacts } from "../lib/facts";
import { baseName, download, svgString, svgToPng } from "../lib/export";
import { figLabel, PAPER_SIZES, paperBox, paperDoc, ruleCaption, summaryCsv, summaryHeader, summaryCells, summaryLatex, summaryOf, summaryTsv, svgForPrint, withDpi, type PaperSizeId } from "../lib/paper";
import { aiReady, captionFromAi } from "../lib/pipeline";
import { toast, useStore } from "../lib/store";
import type { Doc } from "../lib/types";
import { Chart } from "./Chart";
import { Spinner } from "./Spinner";

interface Prefs { size: PaperSizeId; mono: boolean; lang: "ko" | "en"; dpi: 300 | 600 }
const KEY = "gg-paper";
const loadPrefs = (): Prefs => {
  try { return { size: "single", mono: false, lang: "ko", dpi: 300, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { size: "single", mono: false, lang: "ko", dpi: 300 }; }
};

export function PaperExport() {
  const ds = useStore((s) => s.ds)!;
  const doc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null)) as Doc;
  const [p, setP] = useState<Prefs>(loadPrefs);
  const put = (x: Partial<Prefs>) => setP((o) => { const n = { ...o, ...x }; localStorage.setItem(KEY, JSON.stringify(n)); return n; });
  const box = paperBox(p.size);
  const pdoc = useMemo(() => paperDoc(doc, box.w), [doc, box.w]);
  const cd = useMemo(() => buildChartData(ds, doc), [ds, doc]);
  const facts = useMemo(() => computeFacts(cd), [cd]);
  const summary = useMemo(() => summaryOf(cd), [cd]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [busy, setBusy] = useState<string | false>(false);
  const [figNo, setFigNo] = useState(1);
  const [caption, setCaption] = useState(() => ruleCaption(cd, doc, p.lang));
  const [captionFrom, setCaptionFrom] = useState<"rule" | "ai" | "edited">("rule");
  const name = baseName(ds.fileName);

  useEffect(() => { if (captionFrom === "rule") setCaption(ruleCaption(cd, doc, p.lang)); }, [cd, doc, p.lang, captionFrom]);

  // preview at real print size: 96 css px per inch
  const mmToCss = 96 / 25.4;
  const previewW = Math.min(box.wMm * mmToCss, 520);
  const scale = previewW / box.w;

  const writeCaption = async () => {
    setBusy("caption");
    const t = await captionFromAi(p.lang);
    setBusy(false);
    if (t) { setCaption(fillFacts(t, facts)); setCaptionFrom("ai"); } else toast("AI가 그림 설명을 쓰지 못해서 기본 문장을 두었어요.", "error");
  };

  const run = async (kind: "png" | "svg" | "pdf") => {
    const svg = svgRef.current;
    if (!svg) return;
    setBusy(kind);
    try {
      const tag = `${name}_논문용_${PAPER_SIZES.find((s) => s.id === p.size)!.label.replace(/[ ()]/g, "")}`;
      if (kind === "svg") download(new Blob([svgForPrint(svgString(svg), box.wMm, box.hMm, box.w, box.h)], { type: "image/svg+xml" }), `${tag}.svg`);
      else {
        const dpi = kind === "pdf" ? 600 : p.dpi;
        const targetPx = Math.round((box.wMm / 25.4) * dpi);
        const png = await withDpi(await svgToPng(svg, targetPx / box.w), dpi);
        if (kind === "png") download(png, `${tag}_${dpi}dpi.png`);
        else {
          const { jsPDF } = await import("jspdf");
          const pdf = new jsPDF({ unit: "mm", format: [box.wMm, box.hMm], orientation: box.wMm > box.hMm ? "landscape" : "portrait" });
          pdf.addImage(new Uint8Array(await png.arrayBuffer()), "PNG", 0, 0, box.wMm, box.hMm, undefined, "FAST");
          download(pdf.output("blob"), `${tag}.pdf`);
        }
      }
      toast("내려받았어요. 원본 파일은 그대로예요.");
    } catch {
      toast("내보내지 못했어요. 다시 시도해 주세요.", "error");
    } finally { setBusy(false); }
  };

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); toast(`${what}을(를) 복사했어요.`); } catch { toast("복사하지 못했어요.", "error"); }
  };
  const fullCaption = `${figLabel(figNo, p.lang)} ${caption}`;
  const tableCaption = p.lang === "en" ? `Summary of ${cd.yCols.map((c) => c.name).join(", ")}` : `${cd.yCols.map((c) => c.name).join(", ")} 결과 요약`;

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_240px]">
      <div className="min-w-0 space-y-4">
        <div>
          <div className="overflow-hidden border border-rule bg-white" style={{ width: previewW, height: box.h * scale }}>
            <div style={{ width: box.w, height: box.h, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
              <Chart ref={svgRef} ds={ds} doc={pdoc} width={box.w} height={box.h} paper={{ mono: p.mono, bare: true }} />
            </div>
          </div>
          <p className="num mt-1 text-xs text-pencil">{p.size === "slide" ? "화면 크기 미리보기" : `실제 인쇄 크기 ${box.wMm} × ${box.hMm} mm · 글자 8pt`}{p.mono ? " · 흑백" : ""}</p>
        </div>

        <section>
          <div className="mb-1 flex items-center gap-2">
            <h3 className="font-[650]">그림 설명</h3>
            <label className="ml-auto flex items-center gap-1 text-xs text-pencil">번호 <input type="number" min={1} className="ctl num h-6 w-12" value={figNo} onChange={(e) => setFigNo(Math.max(1, +e.target.value || 1))} aria-label="그림 번호" /></label>
          </div>
          <div className="flex gap-2">
            <span className="shrink-0 pt-1.5 font-[650]">{figLabel(figNo, p.lang)}</span>
            <textarea className="ctl min-h-[76px] w-full py-1.5 leading-[1.6] [word-break:keep-all]" value={caption} onChange={(e) => { setCaption(e.target.value); setCaptionFrom("edited"); }} aria-label="그림 설명" />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {captionFrom === "ai" && <span className="flex items-center gap-1 text-xs text-pencil"><CheckCircle size={13} className="text-action" aria-hidden />숫자는 모두 앱이 계산한 값이에요</span>}
            {captionFrom === "edited" && <span className="text-xs text-pencil">직접 고친 설명이에요</span>}
            <span className="ml-auto" />
            {aiReady() && <button className="btn" disabled={!!busy} onClick={() => void writeCaption()}>{busy === "caption" ? <><Spinner />쓰는 중</> : <><Sparkle size={14} aria-hidden />AI로 쓰기</>}</button>}
            {captionFrom !== "rule" && <button className="btn btn-quiet" onClick={() => setCaptionFrom("rule")}>기본 문장으로</button>}
            <button className="btn" onClick={() => void copy(fullCaption, "그림 설명")}><Copy size={14} aria-hidden />복사</button>
          </div>
        </section>

        <section>
          <h3 className="mb-1 font-[650]">결과 요약표</h3>
          {summary.rows.length === 0 ? <p className="text-pencil">그래프에 그려진 값이 없어요.</p> : (
            <>
              <div className="overflow-x-auto rounded-ctl border border-rule">
                <table className="num w-full min-w-[540px] text-[13px]">
                  <thead className="bg-ground text-xs text-pencil"><tr>{summaryHeader(summary, p.lang).map((h, i) => <th key={h} className={`px-2 py-1.5 font-[650] ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
                  <tbody>{summaryCells(summary).map((r) => <tr key={r[0]} className="border-t border-rule">{r.map((c, i) => <td key={i} className={`px-2 py-1 ${i ? "text-right" : ""}`}>{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
              <p className="mt-1 text-xs text-pencil [word-break:keep-all]">표준편차는 표본 표준편차(n−1)예요. 그래프에 그려진 점(뺀 점 제외)으로 계산했어요.</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button className="btn" onClick={() => void copy(summaryTsv(summary, p.lang), "요약표")}><Copy size={14} aria-hidden />엑셀에 붙여 넣기용 복사</button>
                <button className="btn" onClick={() => download(new Blob([summaryCsv(summary, p.lang)], { type: "text/csv" }), `${name}_요약표.csv`)}>CSV</button>
                <button className="btn" onClick={() => void copy(summaryLatex(summary, tableCaption, p.lang), "LaTeX 표")}>LaTeX 표 복사</button>
              </div>
            </>
          )}
        </section>
      </div>

      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-xs font-[650] text-pencil">크기</legend>
          {PAPER_SIZES.map((x) => (
            <label key={x.id} className="flex h-7 items-center gap-2">
              <input type="radio" name="paper-size" checked={p.size === x.id} onChange={() => put({ size: x.id })} />
              {x.label} {x.id !== "slide" && <span className="num text-xs text-pencil">{x.mm / 10}cm</span>}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2"><input type="checkbox" checked={p.mono} onChange={(e) => put({ mono: e.target.checked })} />흑백 인쇄용</label>
        <p className="-mt-3 text-xs leading-[1.6] text-pencil [word-break:keep-all]">색 대신 선 모양(실선, 점선)과 점 모양(●, ▲, ■)으로 계열을 구분해요.</p>
        <fieldset>
          <legend className="mb-1.5 text-xs font-[650] text-pencil">설명과 표 언어</legend>
          <div className="flex gap-3">
            {(["ko", "en"] as const).map((l) => <label key={l} className="flex h-7 items-center gap-1.5"><input type="radio" name="paper-lang" checked={p.lang === l} onChange={() => put({ lang: l })} />{l === "ko" ? "한국어" : "영어"}</label>)}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-xs font-[650] text-pencil">PNG 해상도</legend>
          <div className="flex gap-3">
            {([300, 600] as const).map((d) => <label key={d} className="flex h-7 items-center gap-1.5"><input type="radio" name="paper-dpi" checked={p.dpi === d} onChange={() => put({ dpi: d })} /><span className="num">{d}dpi</span></label>)}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <button className="btn btn-primary justify-center" disabled={!!busy} onClick={() => void run("png")}>{busy === "png" ? <><Spinner />만드는 중</> : `그림(PNG ${p.dpi}dpi) 내려받기`}</button>
          <button className="btn justify-center" disabled={!!busy} onClick={() => void run("svg")}>{busy === "svg" ? <><Spinner />만드는 중</> : "SVG (벡터, mm 크기)"}</button>
          <button className="btn justify-center" disabled={!!busy} onClick={() => void run("pdf")}>{busy === "pdf" ? <><Spinner />만드는 중</> : "PDF"}</button>
        </div>
        <p className="text-xs leading-[1.6] text-pencil [word-break:keep-all]">논문용 그림에는 제목을 넣지 않아요. 제목과 설명은 그림 설명으로 들어가요.</p>
      </div>
    </div>
  );
}
