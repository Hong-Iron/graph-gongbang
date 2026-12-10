// 보고서 묶기: several graphs, their captions and summary tables, as Word (editable) and PDF.
import type { Paragraph, Table } from "docx";
import { CHART_FONT } from "../components/Chart";
import { summaryCells, summaryHeader, type Summary } from "./paper";

export interface ReportBlock { title: string; png: Blob; w: number; h: number; caption: string | null; desc: string | null; table: Summary | null }
export interface ReportData { title: string; date: string; summary: string; items: ReportBlock[] }

export interface ReportConfig { title: string; date: string; summary: string; order: string[]; off: string[]; opts: Record<string, { caption: boolean; desc: boolean; table: boolean }> }
const KEY = "gg-report";
export const today = () => { const d = new Date(); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; };
export function loadReport(): ReportConfig {
  const base: ReportConfig = { title: "실험 결과 보고서", date: today(), summary: "", order: [], off: [], opts: {} };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return base; }
}
export const saveReport = (c: ReportConfig) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* full: the report still works this time */ } };

const FONT = "맑은 고딕";

// ---------- Word ----------
export async function toDocx(r: ReportData): Promise<Blob> {
  const { AlignmentType, BorderStyle, Document, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import("docx");
  const kids: (Paragraph | Table)[] = [];
  const bytes = await Promise.all(r.items.map(async (it) => new Uint8Array(await it.png.arrayBuffer())));
  const p = (text: string, o: { size?: number; bold?: boolean; color?: string; after?: number; align?: (typeof import("docx").AlignmentType)[keyof typeof import("docx").AlignmentType] } = {}) =>
    new Paragraph({ alignment: o.align, spacing: { after: o.after ?? 120, line: 300 }, children: [new TextRun({ text, size: o.size ?? 21, bold: o.bold, color: o.color, font: FONT })] });
  kids.push(p(r.title, { size: 36, bold: true, after: 60 }));
  if (r.date) kids.push(p(r.date, { color: "5D656D", after: 300 }));
  if (r.summary) { kids.push(p("요약", { size: 26, bold: true })); kids.push(p(r.summary, { after: 300 })); }
  const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: "D9DCDD" };
  r.items.forEach((it, i) => {
    kids.push(p(`${i + 1}. ${it.title}`, { size: 26, bold: true, after: 120 }));
    const w = 600, h = Math.round((w * it.h) / it.w);
    kids.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: "png", data: bytes[i], transformation: { width: w, height: h }, altText: { name: it.title, description: it.caption ?? it.title, title: it.title } })] }));
    if (it.caption) kids.push(new Paragraph({ spacing: { before: 80, after: 160, line: 280 }, children: [new TextRun({ text: `그림 ${i + 1}. `, bold: true, size: 19, font: FONT }), new TextRun({ text: it.caption, size: 19, font: FONT })] }));
    if (it.desc) kids.push(p(it.desc));
    if (it.table && it.table.rows.length) {
      kids.push(new Paragraph({ spacing: { before: 120, after: 60 }, children: [new TextRun({ text: `표 ${i + 1}. `, bold: true, size: 19, font: FONT }), new TextRun({ text: `${it.title} 결과 요약`, size: 19, font: FONT })] }));
      const head = summaryHeader(it.table);
      const row = (cells: string[], bold = false) => new TableRow({
        children: cells.map((c, j) => new TableCell({
          borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
          shading: bold ? { fill: "F3F4F4" } : undefined,
          children: [new Paragraph({ alignment: j ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: c, bold, size: 18, font: FONT })] })],
        })),
      });
      kids.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(head, true), ...summaryCells(it.table).map((c) => row(c))] }));
    }
    kids.push(p("", { after: 240 }));
  });
  const doc = new Document({ styles: { default: { document: { run: { font: FONT } } } }, sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children: kids }] });
  return Packer.toBlob(doc);
}

// ---------- PDF: pages drawn with the browser's own Korean fonts, then placed on A4 ----------
const DPI = 200, MM = DPI / 25.4;
const PW = Math.round(210 * MM), PH = Math.round(297 * MM), M = Math.round(20 * MM);
const INK = "#1E2328", PENCIL = "#5D656D", RULE = "#D9DCDD";
const pt = (n: number) => Math.round((n / 72) * DPI);

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (g.measureText(line + word).width <= width) { line += word; continue; }
      if (line.trim()) { out.push(line.trimEnd()); line = ""; }
      let w = word.trimStart();
      while (g.measureText(w).width > width) { // a word longer than the line: break by character
        let k = w.length;
        while (k > 1 && g.measureText(w.slice(0, k)).width > width) k--;
        out.push(w.slice(0, k)); w = w.slice(k);
      }
      line = w;
    }
    out.push(line.trimEnd());
  }
  return out;
}

export async function toPdf(r: ReportData): Promise<Blob> {
  await document.fonts?.ready;
  const pages: HTMLCanvasElement[] = [];
  let g!: CanvasRenderingContext2D, y = 0;
  const newPage = () => {
    const c = document.createElement("canvas"); c.width = PW; c.height = PH;
    g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, PW, PH); g.textBaseline = "top";
    pages.push(c); y = M;
  };
  const room = (h: number) => { if (y + h > PH - M) newPage(); };
  const text = (s: string, size: number, o: { bold?: boolean; color?: string; after?: number; lead?: string } = {}) => {
    g.font = `${o.bold ? 650 : 400} ${pt(size)}px ${CHART_FONT}`;
    const lh = pt(size) * 1.65;
    let lead = 0;
    const lines = wrap(g, s, PW - 2 * M - (o.lead ? (g.font = `650 ${pt(size)}px ${CHART_FONT}`, lead = g.measureText(o.lead + " ").width) : 0));
    lines.forEach((ln, i) => {
      room(lh);
      if (i === 0 && o.lead) { g.font = `650 ${pt(size)}px ${CHART_FONT}`; g.fillStyle = INK; g.fillText(o.lead, M, y); }
      g.font = `${o.bold ? 650 : 400} ${pt(size)}px ${CHART_FONT}`; g.fillStyle = o.color ?? INK;
      g.fillText(ln, M + lead, y); y += lh;
    });
    y += pt(o.after ?? 4);
  };
  const table = (s: Summary) => {
    const head = summaryHeader(s), rows = summaryCells(s);
    const W = PW - 2 * M, first = W * 0.24, rest = (W - first) / (head.length - 1);
    const lh = pt(8.5) * 1.35;
    const draw = (cells: string[], bold: boolean) => {
      g.font = `${bold ? 650 : 400} ${pt(8.5)}px ${CHART_FONT}`;
      const cw = (j: number) => (j ? rest : first) - pt(6);
      const lines = cells.map((c, j) => (bold ? wrap(g, c, cw(j)).slice(0, 2) : [c]));
      const rh = Math.max(...lines.map((l) => l.length)) * lh + pt(8);
      room(rh);
      if (bold) { g.fillStyle = "#F3F4F4"; g.fillRect(M, y, W, rh); }
      g.fillStyle = INK;
      lines.forEach((ls, j) => {
        const x0 = j ? M + first + rest * (j - 1) : M;
        g.textAlign = j ? "right" : "left";
        ls.forEach((ln, k) => {
          let t = ln; while (t.length > 1 && g.measureText(t).width > cw(j)) t = t.slice(0, -1);
          g.fillText(t, j ? x0 + (j ? rest : first) - pt(3) : x0 + pt(3), y + pt(4) + k * lh);
        });
      });
      g.textAlign = "left";
      g.strokeStyle = RULE; g.lineWidth = 2; g.beginPath(); g.moveTo(M, y + rh); g.lineTo(M + W, y + rh); g.stroke();
      y += rh;
    };
    draw(head, true);
    rows.forEach((c) => draw(c, false));
    y += pt(10);
  };

  newPage();
  text(r.title, 20, { bold: true, after: 2 });
  if (r.date) text(r.date, 10, { color: PENCIL, after: 8 });
  g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(M, y); g.lineTo(PW - M, y); g.stroke(); y += pt(14);
  if (r.summary) { text("요약", 13, { bold: true, after: 2 }); text(r.summary, 10.5, { after: 14 }); }
  for (const [i, it] of r.items.entries()) {
    const img = await createImageBitmap(it.png);
    const iw = PW - 2 * M, ih = Math.round((iw * it.h) / it.w);
    room(pt(13) * 1.7 + ih); // heading stays with its figure
    text(`${i + 1}. ${it.title}`, 13, { bold: true, after: 4 });
    g.drawImage(img, M, y, iw, ih); y += ih + pt(6);
    if (it.caption) text(it.caption, 9.5, { lead: `그림 ${i + 1}.`, after: 8 });
    if (it.desc) text(it.desc, 10.5, { after: 8 });
    if (it.table && it.table.rows.length) { room(pt(9) * 6); text(`${it.title} 결과 요약`, 9.5, { lead: `표 ${i + 1}.`, after: 3 }); table(it.table); }
    y += pt(10);
  }
  pages.forEach((c, i) => { g = c.getContext("2d")!; g.font = `400 ${pt(8)}px ${CHART_FONT}`; g.fillStyle = PENCIL; g.textAlign = "center"; g.fillText(`${i + 1} / ${pages.length}`, PW / 2, PH - M / 2); });

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  pages.forEach((c, i) => { if (i) pdf.addPage(); pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297); });
  return pdf.output("blob");
}

