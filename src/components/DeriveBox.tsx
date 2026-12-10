import { MagicWand, X } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { fmt } from "../lib/chartdata";
import { deriveKey, readableExpr, runOps, type Op } from "../lib/ops";
import { aiReady, deriveFromText } from "../lib/pipeline";
import { commit, toast, uid, useStore } from "../lib/store";
import type { Dataset } from "../lib/types";
import { Spinner } from "./Spinner";

interface Draft { name: string; expr: string; unit: string; by: string | null; place: "y" | "x" | "column"; note?: string }

/** 「말로 새 값 만들기」: a sentence becomes a 새 열 command, shown as a readable formula with its first values before it is added. */
export function DeriveBox({ view }: { view: Dataset }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const aiOn = useStore((s) => s.ai.state === "ok");
  const texts = view.columns.filter((c) => c.type === "text");

  const ask = async () => {
    const t = text.trim();
    if (!t || busy) return;
    if (!aiReady()) { setDraft({ name: t.slice(0, 30), expr: "", unit: "", by: null, place: "y", note: "AI가 꺼져 있어서 식을 직접 적어 주세요." }); return; }
    setBusy(true);
    const r = await deriveFromText(t);
    setBusy(false);
    if (!r) { setDraft({ name: t.slice(0, 30), expr: "", unit: "", by: null, place: "y", note: "이렇게 이해하지 못했어요. 식을 직접 적어 주세요." }); return; }
    setDraft({ ...r, name: r.name || t.slice(0, 30), note: r.expr ? r.note : r.note || "식으로 만들 수 없는 요청이에요. 직접 적어 주세요." });
  };

  const preview = useMemo(() => {
    if (!draft || !draft.expr.trim() || !draft.name.trim()) return null;
    const op: Op = { id: "preview", kind: "derive", name: draft.name, expr: draft.expr, unit: draft.unit || undefined, by: draft.by };
    try {
      const r = runOps(view.columns, view.rows, [op]);
      const key = deriveKey(draft.name);
      const vals = r.rows.map((row) => row[key]);
      const ok = vals.filter((v) => typeof v === "number").length;
      return { rows: r.rows.slice(0, 5).map((row) => ({ by: draft.by ? String(row[draft.by] ?? "") : null, v: row[key] as number | null })), ok, total: vals.length, error: null as string | null };
    } catch (e) {
      return { rows: [], ok: 0, total: 0, error: e instanceof Error ? e.message : "식을 읽지 못했어요" };
    }
  }, [draft, view]);

  const add = (place: Draft["place"]) => {
    if (!draft || !preview || preview.error || !preview.ok) return;
    const name = draft.name.trim();
    const key = deriveKey(name);
    const op: Op = { id: uid(), kind: "derive", name, expr: draft.expr.trim(), unit: draft.unit.trim() || undefined, by: draft.by };
    const title = `${name}${op.unit ? ` (${op.unit})` : ""}`;
    commit(`새 값: ${name}`, (d) => {
      const ops = [...(d.ops ?? []).filter((o) => !(o.kind === "derive" && deriveKey(o.name) === key)), op];
      if (place === "y") {
        const old = view.columns.find((c) => c.key === d.spec.y[0])?.name;
        return { ...d, ops, spec: { ...d.spec, y: [key], yTitle: title,
          title: old && d.spec.title.includes(old) ? d.spec.title.split(old).join(name) : d.spec.title,
          subtitle: d.spec.subtitle.startsWith("단위") ? (op.unit ? `단위: ${op.unit}` : "") : d.spec.subtitle } };
      }
      if (place === "x") return { ...d, ops, spec: { ...d.spec, x: key, y: d.spec.y.filter((k) => k !== key), xTitle: title } };
      return { ...d, ops };
    });
    toast(place === "column" ? `새 열 「${name}」을 더했어요.` : `「${name}」을 ${place}축에 놓았어요. 작업 흐름에서 되돌릴 수 있어요.`);
    setDraft(null); setText("");
  };

  const put = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  return (
    <div className="px-3 pb-2">
      <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <div className="relative min-w-0 flex-1">
          <MagicWand size={13} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-pencil" aria-hidden />
          <input className="ctl w-full pl-6" value={text} onChange={(e) => setText(e.target.value)} disabled={busy}
            placeholder={aiOn ? "말로 새 값 만들기 · 예: 첫 사이클 대비 용량 %" : "새 값 이름 (AI 없이 식으로 만들기)"} aria-label="말로 새 값 만들기" />
        </div>
        <button className="btn h-7 shrink-0 px-2" disabled={busy || !text.trim()} type="submit">{busy ? <><Spinner />계산식 만드는 중</> : "만들기"}</button>
      </form>

      {draft && (
        <div className="mt-2 rounded-ctl border border-rule bg-paper p-2" role="group" aria-label="새 값 미리보기">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-[650] text-pencil">새 값 미리보기</span>
            <button className="text-pencil hover:text-ink" aria-label="새 값 닫기" onClick={() => setDraft(null)}><X size={12} /></button>
          </div>
          {draft.note && <p className="mb-1.5 text-xs leading-[1.6] text-pencil [word-break:keep-all]">{draft.note}</p>}
          <div className="grid grid-cols-[1fr_56px] gap-1">
            <input className="ctl min-w-0" value={draft.name} onChange={(e) => put({ name: e.target.value })} placeholder="이름" aria-label="새 값 이름" />
            <input className="ctl min-w-0" value={draft.unit} onChange={(e) => put({ unit: e.target.value })} placeholder="단위" aria-label="단위" />
          </div>
          <input className="ctl num mt-1 w-full" value={draft.expr} onChange={(e) => put({ expr: e.target.value })} placeholder="예: [용량] / first([용량]) * 100" aria-label="계산식" />
          {texts.length > 0 && (
            <select className="ctl mt-1 w-full" value={draft.by ?? ""} onChange={(e) => put({ by: e.target.value || null })} aria-label="묶음별로 따로 계산">
              <option value="">표 전체로 계산</option>
              {texts.map((c) => <option key={c.key} value={c.key}>{c.name}별로 따로 계산</option>)}
            </select>
          )}
          {draft.expr.trim() && <p className="mt-1.5 text-[13px] leading-[1.6] [word-break:keep-all]"><span className="mark-y rounded-mark px-1">{draft.name || "새 값"}</span> = {readableExpr(draft.expr)}</p>}
          {preview?.error && <p className="mt-1 text-xs text-red" role="alert">{preview.error}</p>}
          {preview && !preview.error && (
            <>
              <table className="num mt-1.5 w-full text-xs">
                <tbody>
                  {preview.rows.map((r, i) => (
                    <tr key={i} className="border-t border-rule">
                      <td className="py-0.5 text-pencil">{i + 1}행{r.by != null ? ` · ${r.by}` : ""}</td>
                      <td className="py-0.5 text-right">{r.v == null ? "빈 칸" : fmt(r.v)}{r.v != null && draft.unit ? ` ${draft.unit}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-pencil">{preview.total.toLocaleString("ko-KR")}행 중 {preview.ok.toLocaleString("ko-KR")}행이 숫자로 계산돼요.</p>
            </>
          )}
          {!draft.expr.trim() && <p className="mt-1 text-xs leading-[1.6] text-pencil [word-break:keep-all]">열은 [열 이름], 다른 행을 보는 계산은 first 처음 값 · prev 이전 값 · cumsum 누적 합 · groupmean 평균 · rownum() 순번.</p>}
          <div className="mt-2 flex flex-wrap gap-1">
            {(["y", "x", "column"] as const).map((p) => (
              <button key={p} className={`btn ${p === draft.place ? "btn-primary" : ""}`} disabled={!preview || !!preview.error || !preview.ok} onClick={() => add(p)}>
                {p === "y" ? "y축에 놓기" : p === "x" ? "x축에 놓기" : "열로만 추가"}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
