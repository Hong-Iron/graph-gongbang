// 탭 합치기: several open tabs become one table with a 「파일」 column, read through the normal CSV path.
import { viewOf } from "./ops";
import type { Column, Dataset, Doc } from "./types";

export interface Source { id: string; name: string; ds: Dataset; doc: Doc }
/** base column key → this source's column key (null = leave empty) */
export type ColMap = Record<string, string | null>;

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-·()[\]]/g, "");
export const shortName = (f: string) => f.replace(/\.[^.]+$/, "");
export const titleOf = (c: Column) => `${c.name}${c.unit ? ` (${c.unit})` : ""}`;

/** The table each tab shows, with its own cell fixes and excluded points, before 데이터 가공. */
export function tableOf(src: { ds: Dataset; doc: Doc }): Dataset {
  return viewOf(src.ds, { ...src.doc, ops: [] });
}

export function autoMap(base: Column[], other: Column[]): ColMap {
  const m: ColMap = {};
  const used = new Set<string>();
  for (const b of base) {
    const hit = other.find((o) => !used.has(o.key) && norm(o.name) === norm(b.name)) ?? other.find((o) => !used.has(o.key) && norm(titleOf(o)) === norm(titleOf(b)));
    m[b.key] = hit?.key ?? null;
    if (hit) used.add(hit.key);
  }
  return m;
}

function cell(v: unknown, c: Column | undefined): string {
  if (v == null) return "";
  if (c?.type === "date" && typeof v === "number") {
    const d = new Date(v), p = (x: number) => String(x).padStart(2, "0");
    const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    return d.getHours() || d.getMinutes() || d.getSeconds() ? `${day} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` : day;
  }
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** With 「group」 (e.g. 시료) a 「파일 · 시료」 column is added, so A of file 1 and A of file 2 stay separate lines. */
export function mergedCsv(sources: Source[], keep: Column[], maps: Record<string, ColMap>, group?: Column | null): { csv: string; rows: number; pairCol: string | null } {
  const fileCol = keep.some((c) => c.name === "파일") ? "원본 파일" : "파일";
  const pairCol = group ? `${fileCol} · ${group.name}` : null;
  const lines = [[fileCol, ...(pairCol ? [pairCol] : []), ...keep.map(titleOf)].map((h) => cell(h, undefined)).join(",")];
  let rows = 0;
  for (const s of sources) {
    const t = tableOf(s);
    const m = maps[s.id];
    for (const r of t.rows) {
      const gk = group ? m[group.key] : null;
      const pair = pairCol ? [cell(`${shortName(s.name)} · ${gk ? r[gk] ?? "" : ""}`, undefined)] : [];
      lines.push([cell(shortName(s.name), undefined), ...pair, ...keep.map((b) => { const k = m[b.key]; return k ? cell(r[k], t.columns.find((c) => c.key === k)) : ""; })].join(","));
      rows++;
    }
  }
  return { csv: "\ufeff" + lines.join("\r\n"), rows, pairCol };
}

export function unitClash(base: Column, sources: Source[], maps: Record<string, ColMap>): string | null {
  const units = new Set<string>();
  for (const s of sources) {
    const k = maps[s.id]?.[base.key];
    if (!k) continue;
    units.add(tableOf(s).columns.find((c) => c.key === k)?.unit ?? "단위 없음");
  }
  return units.size > 1 ? [...units].join(" / ") : null;
}
