import { fingerprint, norm } from "./parse";
import { defaultSpec, getState, setState, uid, type Template } from "./store";
import type { Op } from "./ops";
import type { ChartSpec, Dataset, Doc } from "./types";

/** Saves the current chart as a reusable form keyed by column names, not column letters. */
export function saveTemplate(name: string, ds: Dataset, doc: Doc, withDescription: boolean): Template {
  const byName: Record<string, string> = {};
  for (const c of ds.columns) byName[c.key] = norm(c.name);
  const t: Template = { id: uid(), name, headers: fingerprint(ds), spec: structuredClone(doc.spec), byName, withDescription, createdAt: Date.now(), ops: structuredClone(doc.ops ?? []) };
  setState((s) => ({ templates: [t, ...s.templates.filter((x) => x.name !== name)] }));
  return t;
}

export function matchTemplate(ds: Dataset): Template | null {
  const fp = new Set(fingerprint(ds));
  return getState().templates.find((t) => {
    const raw = (t.ops ?? []).flatMap((o) => (o.kind === "group" ? [...o.by, ...o.cols] : o.kind === "pivot" ? [o.index, o.columns, o.values] : o.kind === "derive" ? [] : [o.col]));
    const need = [t.spec.x, ...t.spec.y, t.spec.color, ...raw].filter((k): k is string => !!k && !/^[np]_/.test(k)).map((k) => t.byName[k]);
    return need.length > 0 && need.every((n) => fp.has(n));
  }) ?? null;
}

/** Maps the template's columns onto this file by name; anything missing falls back to the rule pick. */
export function specFromTemplate(t: Template, ds: Dataset): ChartSpec {
  const keyFor = (k: string | null) => {
    if (!k) return null;
    if (/^[np]_/.test(k)) return k; // made by a data step, same name in every file
    const n = t.byName[k];
    return ds.columns.find((c) => norm(c.name) === n)?.key ?? null;
  };
  const base = defaultSpec(ds);
  const y = t.spec.y.map(keyFor).filter((k): k is string => !!k);
  return {
    ...t.spec,
    x: keyFor(t.spec.x) ?? base.x,
    y: y.length ? y : base.y,
    color: keyFor(t.spec.color),
    hidden: [],
    highlight: [],
  };
}

export function removeTemplate(id: string) {
  setState((s) => ({ templates: s.templates.filter((t) => t.id !== id) }));
}

/** The template's data steps with its columns found again by name in this file. */
export function opsFromTemplate(t: Template, ds: Dataset): Op[] {
  const keyFor = (k: string) => (/^[np]_/.test(k) ? k : ds.columns.find((c) => norm(c.name) === t.byName[k])?.key ?? k);
  return (t.ops ?? []).map((op) => {
    switch (op.kind) {
      case "filter": case "range": case "sort": return { ...op, col: keyFor(op.col) };
      case "group": return { ...op, by: op.by.map(keyFor), cols: op.cols.map(keyFor) };
      case "pivot": return { ...op, index: keyFor(op.index), columns: keyFor(op.columns), values: keyFor(op.values) };
      case "derive": return { ...op, expr: op.expr.replace(/\b(c\d+)\b/g, (m) => keyFor(m)) };
    }
  });
}
