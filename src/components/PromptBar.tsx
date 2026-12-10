import { useMemo, useState } from "react";
import { cancel, runRequest } from "../lib/pipeline";
import { useStore } from "../lib/store";

export function PromptBar() {
  const ds = useStore((s) => s.ds)!;
  const ai = useStore((s) => s.ai.state);
  const job = useStore((s) => s.job);
  const sel = useStore((s) => s.sel.points.length);
  const [text, setText] = useState("");
  const [deep, setDeep] = useState(false);
  const examples = useMemo(() => {
    const out: string[] = [];
    const cat = ds.columns.find((c) => c.type === "text");
    if (cat) out.push(`${cat.name}별로 색 나눠 줘`);
    out.push("추세선 넣어 줘");
    out.push("y축을 0부터 시작해 줘");
    if (ds.columns.some((c) => c.type === "date")) out.push("월별 평균으로 묶어 줘");
    else out.push("가장 높은 값에 메모 달아 줘");
    return out.slice(0, 3);
  }, [ds]);
  const send = (t = text) => {
    if (!t.trim() || job) return;
    void runRequest(t.trim(), deep ? "high" : "low");
    setText("");
  };
  return (
    <div className="shrink-0 border-t border-rule bg-paper px-3 py-2">
      {job ? (
        <div className="flex h-8 items-center gap-3" role="status" aria-live="polite">
          <ol className="flex items-center gap-1">
            {job.steps.map((s, i) => (
              <li key={s} className={`flex items-center gap-1 rounded-ctl px-2 py-0.5 text-xs ${i < job.step ? "text-pencil" : i === job.step ? "bg-action-wash font-[650] text-action-ink" : "text-pencil/60"}`}>
                {i < job.step ? "✓ " : ""}{s}{i === job.step ? " 중" : ""}
              </li>
            ))}
          </ol>
          {job.note && <span className="text-xs text-pencil">{job.note}</span>}
          <button className="btn ml-auto" onClick={cancel}>취소 <span className="text-pencil">Esc</span></button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <label htmlFor="prompt" className="sr-only shrink-0 text-pencil md:not-sr-only">말로 요청하기</label>
          <input
            id="prompt" className="ctl h-8 min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)}
            placeholder={ai === "ok" ? (sel ? `고른 점 ${sel}개에 대해 요청하기` : `예: ${examples[0]}`) : "내 PC AI가 연결되면 말로 고칠 수 있어요. 지금은 오른쪽에서 직접 바꿔 주세요."}
            disabled={ai !== "ok"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }}
          />
          {ai === "ok" && !text && (
            <div className="hidden items-center gap-1 xl:flex">
              {examples.map((ex) => <button key={ex} className="btn h-7 text-xs" onClick={() => send(ex)}>{ex}</button>)}
            </div>
          )}
          <label className="hidden shrink-0 items-center gap-1.5 text-xs text-pencil sm:flex" title="AI가 더 오래 생각해요. 느려지지만 복잡한 요청에 좋아요.">
            <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} disabled={ai !== "ok"} />더 깊게
          </label>
          <button className="btn btn-primary" disabled={ai !== "ok" || !text.trim()} onClick={() => send()}>보내기</button>
        </div>
      )}
    </div>
  );
}
