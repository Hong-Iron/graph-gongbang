import { WarningCircle } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { openMerged } from "../lib/files";
import { autoMap, tableOf, titleOf, unitClash, type ColMap, type Source } from "../lib/merge";
import { setState, useStore } from "../lib/store";
import { MAX_TABS, peekTab } from "../lib/tabs";
import { Spinner } from "./Spinner";

/** 탭 합치기: pick tabs, match their columns, and open the combined table as a new tab. */
export function MergePanel() {
  const tabs = useStore((s) => s.tabs);
  const [picked, setPicked] = useState<string[]>(() => tabs.filter((t) => !t.missing && !t.name.startsWith("합친 표")).map((t) => t.id).slice(0, 8));
  const [sources, setSources] = useState<Source[]>([]);
  const [loading, setLoading] = useState(false);
  const [maps, setMaps] = useState<Record<string, ColMap>>({});
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const baseId = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void (async () => {
      const out: Source[] = [];
      for (const id of picked) { const p = await peekTab(id); if (p) out.push({ id, ...p }); }
      if (!live) return;
      setSources(out);
      const base = out[0] ? tableOf(out[0]).columns : [];
      // a hand-picked match is kept only while the base tab stays the same
      const sameBase = out[0]?.id === baseId.current;
      baseId.current = out[0]?.id ?? null;
      setMaps((old) => Object.fromEntries(out.map((s, i) => [s.id, i === 0 ? Object.fromEntries(base.map((c) => [c.key, c.key])) : (sameBase && old[s.id]) || autoMap(base, tableOf(s).columns)])));
      setLoading(false);
    })();
    return () => { live = false; };
  }, [picked]);

  const base = useMemo(() => (sources[0] ? tableOf(sources[0]).columns : []), [sources]);
  const keep = base.filter((c) => !skip.has(c.key));
  const total = useMemo(() => sources.reduce((n, s) => n + tableOf(s).rows.length, 0), [sources]);
  const full = tabs.length >= MAX_TABS;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const setMap = (sid: string, bkey: string, v: string) => setMaps((m) => ({ ...m, [sid]: { ...m[sid], [bkey]: v || null } }));

  const go = async () => {
    setBusy(true);
    const ok = await openMerged(sources, keep, maps);
    setBusy(false);
    if (ok) setState({ panel: null });
  };

  return (
    <div className="space-y-4">
      <section>
        <h3 className="mb-1 font-[650]">1. 합칠 탭 고르기</h3>
        <p className="mb-2 text-xs text-pencil [word-break:keep-all]">처음 고른 탭의 열이 기준이 돼요. 탭마다 직접 고친 칸과 뺀 점은 그대로 반영되고, 데이터 가공은 합친 뒤에 다시 해요.</p>
        <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {tabs.map((t) => {
            const i = picked.indexOf(t.id);
            return (
              <li key={t.id}>
                <label className={`flex h-8 items-center gap-2 rounded-ctl border px-2 ${i >= 0 ? "border-action bg-action-wash" : "border-rule"} ${t.missing ? "opacity-50" : "cursor-pointer"}`}>
                  <input type="checkbox" checked={i >= 0} disabled={t.missing} onChange={() => toggle(t.id)} />
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  {t.missing ? <span className="shrink-0 text-xs text-red">파일을 다시 놓아 주세요</span> : i === 0 ? <span className="shrink-0 text-xs text-action">기준</span> : null}
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h3 className="mb-1 font-[650]">2. 열 맞추기</h3>
        {picked.length < 2 ? (
          <p className="text-pencil">탭을 2개 이상 골라 주세요.</p>
        ) : loading ? (
          <p className="flex items-center gap-2 text-pencil"><Spinner />탭의 표를 불러오는 중</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-pencil [word-break:keep-all]">이름이 같은 열은 자동으로 짝지었어요. 다른 이름이면 직접 고르고, 필요 없는 열은 체크를 풀어요.</p>
            <div className="overflow-x-auto rounded-ctl border border-rule">
              <table className="w-full text-[13px]">
                <thead className="bg-ground text-left text-xs text-pencil">
                  <tr>
                    <th className="px-2 py-1.5 font-[650]">넣기</th>
                    {sources.map((s, i) => <th key={s.id} className="min-w-[140px] px-2 py-1.5 font-[650]"><span className="block max-w-[180px] truncate">{s.name}{i === 0 ? " (기준)" : ""}</span></th>)}
                  </tr>
                </thead>
                <tbody>
                  {base.map((b) => {
                    const clash = skip.has(b.key) ? null : unitClash(b, sources, maps);
                    return (
                      <tr key={b.key} className={`border-t border-rule ${skip.has(b.key) ? "text-pencil" : ""}`}>
                        <td className="px-2 py-1"><input type="checkbox" checked={!skip.has(b.key)} aria-label={`${b.name} 넣기`} onChange={() => setSkip((k) => { const n = new Set(k); if (n.has(b.key)) n.delete(b.key); else n.add(b.key); return n; })} /></td>
                        {sources.map((s, i) => (
                          <td key={s.id} className="px-2 py-1">
                            {i === 0 ? (
                              <span className="flex items-center gap-1.5">
                                {titleOf(b)}
                                {clash && <span className="inline-flex items-center gap-0.5 text-xs text-red" title="합치기 전에 단위를 맞추는 게 좋아요"><WarningCircle size={13} />단위가 달라요 ({clash})</span>}
                              </span>
                            ) : (
                              <select className="ctl w-full" disabled={skip.has(b.key)} value={maps[s.id]?.[b.key] ?? ""} onChange={(e) => setMap(s.id, b.key, e.target.value)} aria-label={`${s.name}에서 ${b.name}에 맞출 열`}>
                                <option value="">(비워 둠)</option>
                                {tableOf(s).columns.map((c) => <option key={c.key} value={c.key}>{titleOf(c)}</option>)}
                              </select>
                            )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule pt-3">
        <p className="mr-auto text-xs text-pencil">
          {full ? `열린 파일이 ${MAX_TABS}개라 새 탭을 만들 수 없어요. 탭을 하나 닫아 주세요.` : sources.length >= 2 ? `탭 ${sources.length}개, 모두 ${total.toLocaleString("ko-KR")}행 · 「파일」 열로 색이 나뉘어요` : ""}
        </p>
        <button className="btn" onClick={() => setState({ panel: null })}>취소</button>
        <button className="btn btn-primary" disabled={busy || loading || sources.length < 2 || !keep.length || full} onClick={() => void go()}>
          {busy ? <><Spinner />합치는 중</> : "합쳐서 새 탭으로"}
        </button>
      </div>
    </div>
  );
}
