import type { Op } from "./ops";
export type Cell = string | number | null;
export type ColType = "number" | "date" | "text";

export interface Column {
  key: string;          // stable id (c0, c1…)
  name: string;         // header text without unit
  letter: string;       // sheet column letter (A, B…)
  type: ColType;
  unit?: string;        // "V", "mm" — from header "(V)" or stripped from cells
  unitStripped?: boolean;
  invalid: number;      // cells that could not become this type
  hist?: number[];      // 12-bin histogram for the header sparkline
}

export type Row = Record<string, number | string | null> & { __row: number };

export interface TableRegion {
  top: number;          // 0-based sheet row of header
  left: number;
  bottom: number;       // inclusive
  right: number;
}

export interface Dataset {
  id: string;
  fileName: string;
  sheetName: string;
  sheetNames: string[];
  grid: Cell[][];       // the sheet as shown (merged cells filled)
  region: TableRegion;
  tables: TableRegion[];
  columns: Column[];
  rows: Row[];
  version: number;
  confidence: "high" | "medium" | "low";
}

export type Mark = "point" | "line" | "bar";
export type Agg = "none" | "mean" | "sum" | "count" | "max" | "min";

export interface ChartSpec {
  mark: Mark;
  x: string | null;
  y: string[];
  color: string | null;
  agg: Agg;
  title: string;
  subtitle: string;
  xTitle: string;
  yTitle: string;
  xMin: number | null;
  xMax: number | null;
  yMin: number | null;
  yMax: number | null;
  logY: boolean;
  legend: "direct" | "top" | "none";
  hidden: string[];     // hidden series names
  highlight: number[];  // rows emphasised, others dimmed
}

export type AnnotationKind = "note" | "hline" | "vline" | "band" | "trend" | "label";

export interface Annotation {
  id: string;
  kind: AnnotationKind;
  x?: number;           // data coords
  y?: number;
  x2?: number;
  text?: string;
  dx?: number;          // label offset in px from anchor
  dy?: number;
  rows?: number[];      // rows a trend line is fitted on
  series?: string;
}

export interface Memo {
  id: string;
  x: number;
  y: number;
  text: string;
  rows: number[];
}

export interface Description {
  template: string;     // sentences with {F1} placeholders
  polished: boolean;
}

export interface Doc {
  spec: ChartSpec;
  excluded: Record<number, string>; // row -> reason
  annotations: Annotation[];
  memos: Memo[];
  edits: Record<string, number | string>; // `${row}:${col}` -> new value
  description: Description | null;
  aiChanges: { id: string; text: string; field: keyof ChartSpec; before: unknown }[];
  ops?: Op[];             // data commands (filter, group, new column…) applied before drawing
}

export interface FlowNode {
  id: string;
  parent: string | null;
  label: string;
  doc: Doc;
  at: number;
  failed?: boolean;
}

export interface PointRef { row: number; series: string }
