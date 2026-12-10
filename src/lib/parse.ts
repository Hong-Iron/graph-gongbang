import * as XLSX from "xlsx";
import type { Cell, Column, ColType, Dataset, Row, TableRegion } from "./types";

export const colLetter = (i: number) => {
  let s = "";
  i += 1;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
};

export class ReadError extends Error {}

/** Reads every sheet of a workbook (xlsx, xls, csv) into plain grids. Merged cells are filled. */
export function readWorkbook(buf: ArrayBuffer, fileName: string): { names: string[]; grids: Cell[][][] } {
  let wb: XLSX.WorkBook;
  try {
    if (/\.(csv|tsv|txt)$/i.test(fileName)) {
      // Excel on Korean Windows saves CSV as CP949; anything else is UTF-8 (with or without BOM).
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("euc-kr").decode(buf); }
      text = text.replace(/^\ufeff/, "");
      const tabs = (text.slice(0, 2000).match(/\t/g) ?? []).length, commas = (text.slice(0, 2000).match(/,/g) ?? []).length;
      wb = XLSX.read(text, { type: "string", cellDates: true, dense: true, raw: false, FS: tabs > commas ? "\t" : "," });
    } else {
      wb = XLSX.read(buf, { type: "array", cellDates: true, dense: true });
    }
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/password|encrypt/i.test(msg)) throw new ReadError("암호가 걸린 파일이에요. 엑셀에서 암호를 풀고 다시 놓아 주세요.");
    throw new ReadError("이 형식은 읽을 수 없어요. 엑셀(.xlsx, .xls)이나 CSV로 저장해서 다시 놓아 주세요.");
  }
  const grids = wb.SheetNames.map((n) => {
    const ws = wb.Sheets[n];
    const raw = XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][];
    const grid: Cell[][] = raw.map((r) => r.map(toCell));
    for (const m of ws["!merges"] ?? []) {
      const v = grid[m.s.r]?.[m.s.c] ?? null;
      for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) {
        (grid[r] ??= [])[c] = v;
      }
    }
    return grid;
  });
  if (!grids.some((g) => g.length)) throw new ReadError(`${fileName}에 내용이 없어요.`);
  return { names: wb.SheetNames, grids };
}

function toCell(v: unknown): Cell {
  if (v == null || v === "") return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? 1 : 0;
  const s = String(v).trim();
  return s === "" ? null : s;
}

const NUM_RE = /^\s*([-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?|[-+]?\.\d+)\s*([a-zA-Zµμ°%‰℃㎜㎝㎞㎏㎎Ω/·²³가-힣]{1,8})?\s*$/;

export function parseNumber(c: Cell): { n: number; unit?: string } | null {
  if (typeof c === "number") return { n: c };
  if (typeof c !== "string") return null;
  const m = NUM_RE.exec(c);
  if (!m) return null;
  return { n: Number(m[1].replace(/,/g, "")), unit: m[2] };
}

const DATE_RE = /^(\d{4})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})일?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
function parseDate(c: Cell): number | null {
  if (typeof c !== "string") return null;
  const m = DATE_RE.exec(c.trim());
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).getTime();
}

const isText = (c: Cell) => typeof c === "string" && !parseNumber(c) && !parseDate(c);

/** Finds table blocks: runs of non-empty rows, each with a header row of mostly text above numbers. */
export function findTables(grid: Cell[][]): TableRegion[] {
  const filled = (r: number) => (grid[r] ?? []).some((c) => c != null);
  const blocks: [number, number][] = [];
  let start = -1;
  for (let r = 0; r <= grid.length; r++) {
    if (r < grid.length && filled(r)) { if (start < 0) start = r; }
    else if (start >= 0) { blocks.push([start, r - 1]); start = -1; }
  }
  const out: TableRegion[] = [];
  for (const [b0, b1] of blocks) {
    let header = -1;
    for (let r = b0; r <= Math.min(b1 - 1, b0 + 8); r++) {
      const row = grid[r] ?? [];
      const ne = row.filter((c) => c != null);
      const texts = ne.filter(isText).length;
      const next = grid[r + 1] ?? [];
      const nums = next.filter((c) => parseNumber(c) || parseDate(c) || typeof c === "number").length;
      if (ne.length >= 2 && texts / ne.length >= 0.6 && nums >= 1) { header = r; break; }
    }
    if (header < 0) continue;
    let left = Infinity, right = -1;
    for (let r = header; r <= b1; r++) (grid[r] ?? []).forEach((c, i) => { if (c != null) { left = Math.min(left, i); right = Math.max(right, i); } });
    if (b1 - header >= 1 && right >= left) out.push({ top: header, left, bottom: b1, right });
  }
  return out.sort((a, b) => area(b) - area(a));
}
const area = (t: TableRegion) => (t.bottom - t.top) * (t.right - t.left + 1);

const HEADER_UNIT = /^(.*?)\s*[([［]\s*([^)\]］]{1,12})\s*[)\]］]\s*$/;

export function buildDataset(fileName: string, sheetNames: string[], sheetName: string, grid: Cell[][], region?: TableRegion): Dataset {
  const tables = findTables(grid);
  const reg = region ?? tables[0];
  if (!reg) throw new ReadError("숫자로 된 표를 찾지 못했어요. 머리글 한 줄 아래에 숫자가 오는 표인지 확인해 주세요.");
  const columns: Column[] = [];
  const body = grid.slice(reg.top + 1, reg.bottom + 1);
  const used = new Set<string>();
  for (let c = reg.left; c <= reg.right; c++) {
    const head = grid[reg.top]?.[c];
    let name = head == null ? `${colLetter(c)}열` : String(head).replace(/\s+/g, " ").trim();
    let unit: string | undefined;
    const hm = HEADER_UNIT.exec(name);
    if (hm && hm[1]) { name = hm[1]; unit = hm[2]; }
    while (used.has(name)) name += "′";
    used.add(name);
    const cells = body.map((r) => r[c] ?? null).filter((v) => v != null);
    if (!cells.length) continue;
    const nums = cells.map(parseNumber);
    const dates = cells.map((v) => parseDate(v));
    const nOk = nums.filter(Boolean).length, dOk = dates.filter((d) => d != null).length;
    let type: ColType = "text";
    if (dOk / cells.length >= 0.8) type = "date";
    else if (nOk / cells.length >= 0.8) type = "number";
    const units = new Map<string, number>();
    nums.forEach((p) => p?.unit && units.set(p.unit, (units.get(p.unit) ?? 0) + 1));
    const top = [...units.entries()].sort((a, b) => b[1] - a[1])[0];
    const stripped = type === "number" && !!top;
    if (stripped && !unit) unit = top[0];
    if (type === "number" && !stripped && /날짜|일자|date/i.test(name) && cells.every((v) => typeof v === "number" && v > 1e11)) type = "date";
    columns.push({
      key: `c${c}`, name, letter: colLetter(c), type, unit, unitStripped: stripped,
      invalid: type === "number" ? cells.length - nOk : type === "date" ? cells.length - dOk : 0,
    });
  }
  const rows: Row[] = body.map((r, i) => {
    const o: Row = { __row: reg.top + 1 + i };
    for (const col of columns) {
      const v = r[+col.key.slice(1)] ?? null;
      if (col.type === "number") o[col.key] = parseNumber(v)?.n ?? null;
      else if (col.type === "date") o[col.key] = typeof v === "number" ? v : parseDate(v);
      else o[col.key] = v == null ? null : String(v);
    }
    return o;
  }).filter((o) => columns.some((c) => o[c.key] != null));
  for (const col of columns) if (col.type !== "text") col.hist = histogram(rows.map((r) => r[col.key] as number | null));
  const numeric = columns.filter((c) => c.type !== "text").length;
  const confidence = tables.length === 1 && numeric >= 2 && rows.length >= 3 ? "high" : numeric >= 1 ? "medium" : "low";
  return {
    id: Math.random().toString(36).slice(2, 10), fileName, sheetName, sheetNames, grid, region: reg, tables,
    columns, rows, version: 1, confidence,
  };
}

function histogram(vals: (number | null)[], bins = 12): number[] {
  const v = vals.filter((x): x is number => x != null && Number.isFinite(x));
  if (!v.length) return [];
  let lo = Infinity, hi = -Infinity;
  for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; }
  const h = new Array(bins).fill(0);
  for (const x of v) h[hi === lo ? 0 : Math.min(bins - 1, Math.floor(((x - lo) / (hi - lo)) * bins))]++;
  return h;
}

/** Header names in order: a template matches a file whose fingerprint contains every name. */
export const fingerprint = (d: Dataset) => d.columns.map((c) => norm(c.name));
export const norm = (s: string) => s.replace(/[\s_′]/g, "").toLowerCase();

/** Picks x/y by rule: first date or monotonic number column as x, the other numbers as y. */
export function guessXY(d: Dataset): { x: string | null; y: string[]; color: string | null } {
  const nums = d.columns.filter((c) => c.type === "number");
  const date = d.columns.find((c) => c.type === "date");
  const mono = nums.find((c) => isMonotonicByGroup(d, c.key));
  const named = nums.find((c) => /시간|time|일|월|년|회차|번호|x/i.test(c.name));
  const xCol = date ?? mono ?? named ?? d.columns.find((c) => c.type === "text") ?? nums[0];
  const rest = nums.filter((c) => c.key !== xCol?.key);
  const text = d.columns.find((c) => c.type === "text" && c.key !== xCol?.key);
  const distinct = text ? new Set(d.rows.map((r) => r[text.key])).size : 0;
  const color = text && distinct > 1 && distinct <= 8 ? text.key : null;
  // one axis, one unit: only columns sharing the first y's unit go on together
  const y = color ? rest.slice(0, 1) : rest.filter((c) => (c.unit ?? "") === (rest[0]?.unit ?? "")).slice(0, 3);
  return { x: xCol?.key ?? null, y: y.map((c) => c.key), color };
}

/** Increasing within each run of the table (a new run starts when the value drops back): 0,2,4…,0,2,4 counts. */
export function isMonotonicByGroup(d: Dataset, key: string): boolean {
  const v = d.rows.map((r) => r[key]).filter((x): x is number => typeof x === "number");
  if (v.length < 3) return false;
  let drops = 0, ups = 0;
  for (let i = 1; i < v.length; i++) { if (v[i] < v[i - 1]) drops++; else if (v[i] > v[i - 1]) ups++; }
  return ups > 0 && drops <= Math.max(1, Math.floor(v.length / 6));
}
