// 논문용 내보내기와 보고서가 함께 쓰는 것: 인쇄 크기, dpi가 적힌 PNG, 결과 요약표, 규칙으로 쓰는 그림 설명.
import { fmt, fmtX, type ChartData } from "./chartdata";
import type { Doc } from "./types";

/** Chart text is 12px; at print it should be 8pt, so 1px = 8/12 pt. */
export const PX_PER_MM = 72 / 25.4 / (8 / 12);
export const PAPER_SIZES = [
  { id: "single", label: "한 단", mm: 85, ratio: 0.75 },
  { id: "half", label: "1.5단", mm: 120, ratio: 0.7 },
  { id: "double", label: "두 단", mm: 178, ratio: 0.5 },
  { id: "slide", label: "발표 슬라이드 (16:9)", mm: 254, ratio: 0.5625 },
] as const;
export type PaperSizeId = (typeof PAPER_SIZES)[number]["id"];

export function paperBox(id: PaperSizeId) {
  const s = PAPER_SIZES.find((x) => x.id === id)!;
  const wMm = s.mm, hMm = Math.round(s.mm * s.ratio * 10) / 10;
  // slides are viewed, not printed at 8pt: keep the screen size there
  const w = id === "slide" ? 1280 : Math.round(wMm * PX_PER_MM);
  const h = id === "slide" ? 720 : Math.round(hMm * PX_PER_MM);
  return { wMm, hMm, w, h };
}

/** Narrow print sizes have no room for labels at the line ends: the legend goes on top. */
export function paperDoc(doc: Doc, w: number): Doc {
  return w < 560 && doc.spec.legend === "direct" ? { ...doc, spec: { ...doc.spec, legend: "top" } } : doc;
}

// ---------- PNG with its dpi written in (pHYs), so Word and journals read the right size ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b: Uint8Array) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export async function withDpi(png: Blob, dpi: number): Promise<Blob> {
  const src = new Uint8Array(await png.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1;
  v.setUint32(17, crc32(chunk.subarray(4, 17)));
  // after the signature (8) and IHDR (8 + 13 + 4)
  const at = 33;
  const out = new Uint8Array(src.length + 21);
  out.set(src.subarray(0, at)); out.set(chunk, at); out.set(src.subarray(at), at + 21);
  return new Blob([out], { type: "image/png" });
}

/** SVG sized in millimetres for print. */
export function svgForPrint(svg: string, wMm: number, hMm: number, w: number, h: number) {
  return svg.replace(/<svg([^>]*?)\swidth="[^"]*"([^>]*?)\sheight="[^"]*"/, `<svg$1 width="${wMm}mm"$2 height="${hMm}mm"`).replace(/<svg(?![^>]*viewBox)/, `<svg viewBox="0 0 ${w} ${h}"`);
}

// ---------- 결과 요약표 ----------
export interface SummaryRow { name: string; n: number; mean: number; sd: number; min: number; max: number; change: number | null }
export interface Summary { unit: string; rows: SummaryRow[]; hasChange: boolean }

export function summaryOf(cd: ChartData): Summary {
  const rows = cd.series.map((s) => {
    const ys = s.points.map((p) => p.y).filter((y) => Number.isFinite(y));
    const n = ys.length;
    const mean = n ? ys.reduce((a, b) => a + b, 0) / n : NaN;
    const sd = n > 1 ? Math.sqrt(ys.reduce((a, y) => a + (y - mean) ** 2, 0) / (n - 1)) : NaN;
    const first = ys[0], last = ys[n - 1];
    const change = cd.xType !== "band" && n >= 2 && first !== 0 ? ((last - first) / Math.abs(first)) * 100 : null;
    return { name: s.name, n, mean, sd, min: n ? Math.min(...ys) : NaN, max: n ? Math.max(...ys) : NaN, change };
  });
  return { unit: cd.yCols[0]?.unit ?? "", rows, hasChange: rows.some((r) => r.change != null) };
}

const num = (v: number, d = 3) => (Number.isFinite(v) ? fmt(v, d).replace(/,/g, "") : "");
export function summaryHeader(s: Summary, lang: "ko" | "en" = "ko") {
  const u = s.unit ? ` (${s.unit})` : "";
  const h = lang === "en" ? ["Series", "n", `Mean${u}`, `SD${u}`, `Min${u}`, `Max${u}`] : ["계열", "개수", `평균${u}`, `표준편차${u}`, `최솟값${u}`, `최댓값${u}`];
  if (s.hasChange) h.push(lang === "en" ? "Change from first (%)" : "처음 대비 변화 (%)");
  return h;
}
export function summaryCells(s: Summary): string[][] {
  return s.rows.map((r) => [r.name, String(r.n), num(r.mean), num(r.sd), num(r.min), num(r.max), ...(s.hasChange ? [r.change == null ? "" : num(r.change, 2)] : [])]);
}
export const summaryTsv = (s: Summary, lang: "ko" | "en" = "ko") => [summaryHeader(s, lang), ...summaryCells(s)].map((r) => r.join("\t")).join("\r\n");
export function summaryCsv(s: Summary, lang: "ko" | "en" = "ko") {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "\ufeff" + [summaryHeader(s, lang), ...summaryCells(s)].map((r) => r.map(esc).join(",")).join("\r\n");
}
export function summaryLatex(s: Summary, caption: string, lang: "ko" | "en" = "ko") {
  const tex = (v: string) => v.replace(/\\/g, "\\textbackslash{}").replace(/([&%$#_{}])/g, "\\$1").replace(/~/g, "\\textasciitilde{}").replace(/\^/g, "\\textasciicircum{}");
  const h = summaryHeader(s, lang);
  return [
    "\\begin{table}[ht]", "\\centering", `\\caption{${tex(caption)}}`,
    `\\begin{tabular}{l${"r".repeat(h.length - 1)}}`, "\\hline",
    h.map(tex).join(" & ") + " \\\\", "\\hline",
    ...summaryCells(s).map((r) => r.map(tex).join(" & ") + " \\\\"),
    "\\hline", "\\end{tabular}", "\\end{table}",
  ].join("\n");
}

// ---------- 그림 설명 without AI ----------
/** 을/를 by the last Hangul syllable, ignoring a trailing (unit). */
function eul(word: string) {
  const w = word.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const c = w.charCodeAt(w.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? "을" : "를";
  return /[013678lmnr]$/i.test(w) ? "을" : "를";
}
export function ruleCaption(cd: ChartData, doc: Doc, lang: "ko" | "en"): string {
  const x = cd.xCol, y = cd.yCols;
  const yName = y.map((c) => c.name).join(", ");
  const series = cd.series.map((s) => s.name);
  const split = !!cd.colorCol && series.length > 1;
  if (lang === "en") {
    const head = doc.spec.title || `${yName}${x ? ` versus ${x.name}` : ""}`;
    return `${head}. ${yName}${y[0]?.unit ? ` (${y[0].unit})` : ""} is plotted${x ? ` against ${x.name}${x.unit ? ` (${x.unit})` : ""}` : ""}${split ? ` for each ${cd.colorCol!.name} (${series.join(", ")})` : ""}.`;
  }
  const head = doc.spec.title || `${x ? `${x.name}에 따른 ` : ""}${yName}`;
  const yText = `${yName}${y[0]?.unit ? `(${y[0].unit})` : ""}`;
  return `${head}. ${x ? `${x.name}${x.unit ? `(${x.unit})` : ""}에 따른 ` : ""}${yText}${eul(yName)} ${split ? `${cd.colorCol!.name}별(${series.join(", ")})로 ` : ""}나타냈습니다.`;
}

export const figLabel = (n: number, lang: "ko" | "en") => (lang === "en" ? `Figure ${n}.` : `그림 ${n}.`);

export { fmtX };
