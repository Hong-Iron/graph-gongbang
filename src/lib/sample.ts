import * as XLSX from "xlsx";

/** A deliberately messy example: title row, blank row, units inside cells, two samples. */
export function sampleWorkbook(variant = 0): { name: string; buf: ArrayBuffer } {
  const rows: (string | number | null)[][] = [
    ["예시) 3월 충전 시험 기록", null, null, null],
    [null, null, null, null],
    ["시간(s)", "전압", "시료", "온도(°C)"],
  ];
  const seed = 7 + variant * 13;
  let r = seed;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280 - 0.5);
  for (const sample of ["A", "B", "C"]) {
    const k = sample === "A" ? 0.11 : sample === "B" ? 0.14 : 0.09;
    for (let t = 0; t <= 30; t += 2) {
      const v = 1.1 + k * t * (1 - t / 75) + rnd() * 0.06 + (sample === "B" && t === 18 ? 0.55 : 0);
      rows.push([t, `${v.toFixed(2)}V`, sample, +(24 + t * 0.12 + rnd()).toFixed(1)]);
    }
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "시트1");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return { name: variant ? `예시_충전시험_${variant + 1}.xlsx` : "예시_충전시험.xlsx", buf };
}
