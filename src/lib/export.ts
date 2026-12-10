import { buildChartData, type ChartData } from "./chartdata";
import { fillFacts, computeFacts } from "./facts";
import type { Dataset, Doc } from "./types";

export function svgString(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.removeAttribute("tabindex");
  clone.querySelectorAll("[data-pt],[data-ann],[data-series],[data-memo]").forEach((n) => {
    n.removeAttribute("data-pt"); n.removeAttribute("data-ann"); n.removeAttribute("data-series"); n.removeAttribute("data-memo");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n` + new XMLSerializer().serializeToString(clone);
}

export async function svgToPng(svg: SVGSVGElement, scale = 2): Promise<Blob> {
  const w = +svg.getAttribute("width")!, h = +svg.getAttribute("height")!;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svgString(svg)], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("그림을 만들지 못했어요")); img.src = url; });
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function svgToDataUrl(svg: SVGSVGElement, maxW = 896): Promise<string> {
  const w = +svg.getAttribute("width")!;
  const blob = await svgToPng(svg, Math.min(1, maxW / w));
  return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(blob); });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const baseName = (f: string) => f.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "_");

/** A PowerPoint slide with a native, editable chart (not a picture). */
export async function toPptx(ds: Dataset, doc: Doc, withText: boolean): Promise<Blob> {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  const slide = pptx.addSlide();
  const cd = buildChartData(ds, doc);
  const vis = cd.series.filter((s) => !doc.spec.hidden.includes(s.key));
  slide.addText(doc.spec.title, { x: 0.5, y: 0.3, w: 12.3, h: 0.6, fontSize: 24, bold: true, color: "1E2328", fontFace: "Malgun Gothic" });
  if (doc.spec.subtitle) slide.addText(doc.spec.subtitle, { x: 0.5, y: 0.85, w: 12.3, h: 0.4, fontSize: 14, color: "5D656D", fontFace: "Malgun Gothic" });
  const common = {
    x: 0.5, y: 1.4, w: withText ? 8.3 : 12.3, h: 5.4,
    showLegend: vis.length > 1, legendPos: "t" as const, legendFontFace: "Malgun Gothic",
    catAxisTitle: doc.spec.xTitle, valAxisTitle: doc.spec.yTitle, showCatAxisTitle: !!doc.spec.xTitle, showValAxisTitle: !!doc.spec.yTitle,
    catAxisLabelFontFace: "Malgun Gothic", valAxisLabelFontFace: "Malgun Gothic",
    chartColors: vis.map((s) => s.color.slice(1)),
    valGridLine: { color: "D9DCDD", size: 0.75 }, catGridLine: { style: "none" as const },
    valAxisMinVal: doc.spec.yMin ?? undefined, valAxisMaxVal: doc.spec.yMax ?? undefined,
  };
  if (doc.spec.mark === "point" && cd.xType !== "band") {
    const xs = [...new Set(vis.flatMap((s) => s.points.map((p) => p.x as number)))].sort((a, b) => a - b);
    const data = [{ name: "X", values: xs }, ...vis.map((s) => { const m = new Map(s.points.map((p) => [p.x as number, p.y])); return { name: s.name, values: xs.map((x) => m.get(x) ?? null) }; })];
    slide.addChart(pptx.ChartType.scatter, data as never, { ...common, lineSize: 0, lineDataSymbolSize: 6 });
  } else {
    const labels = [...new Set(vis.flatMap((s) => s.points.map((p) => labelOf(p.x, cd))))];
    const data = vis.map((s) => { const m = new Map(s.points.map((p) => [labelOf(p.x, cd), p.y])); return { name: s.name, labels, values: labels.map((l) => m.get(l) ?? null) }; });
    slide.addChart(doc.spec.mark === "bar" ? pptx.ChartType.bar : pptx.ChartType.line, data as never, { ...common, barDir: "col", lineSize: 2, lineDataSymbol: "none" });
  }
  if (withText && doc.description) {
    const facts = computeFacts(cd);
    slide.addText(fillFacts(doc.description.template, facts), { x: 9.1, y: 1.4, w: 3.7, h: 5.4, fontSize: 14, color: "1E2328", valign: "top", fontFace: "Malgun Gothic" });
  }
  slide.addText(`자료: ${ds.fileName} ${ds.sheetName}`, { x: 0.5, y: 6.9, w: 12.3, h: 0.3, fontSize: 10, color: "5D656D", fontFace: "Malgun Gothic" });
  return (await pptx.write({ outputType: "blob" })) as Blob;
}
const labelOf = (x: number | string, cd: ChartData) => (typeof x === "string" ? x : cd.xType === "time" ? new Date(x).toISOString().slice(0, 10) : String(x));
