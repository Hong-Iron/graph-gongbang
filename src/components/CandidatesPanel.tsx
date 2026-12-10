import { Sparkle } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { docFor, mergeCandidates, ruleCandidates } from "../lib/candidates";
import { viewOf } from "../lib/ops";
import { aiReady, candidatesFromAi, stopAi } from "../lib/pipeline";
import { commit, setState, toast, useStore } from "../lib/store";
import type { Candidate } from "../lib/stages";
import type { Doc } from "../lib/types";
import { Chart } from "./Chart";
import { Spinner } from "./Spinner";

/** Four graphs worth looking at, drawn small. Picking one adds it as a new step; the current graph stays in the flow. */
export function CandidatesPanel() {
  const ds = useStore((s) => s.ds)!;
  const doc = useStore((s) => (s.current ? s.nodes[s.current]?.doc : null)) as Doc;
  const view = useMemo(() => viewOf(ds, doc), [ds, doc]);
  const [items, setItems] = useState<Candidate[]>(() => ruleCandidates(view, doc.spec));
  const [from, setFrom] = useState<"rule" | "ai" | "asking">(() => (aiReady() ? "asking" : "rule"));

  useEffect(() => {
    if (!aiReady()) return;
    let live = true;
    void candidatesFromAi().then((r) => {
      if (!live) return;
      if (r?.length) { setItems(mergeCandidates(r, view, doc.spec)); setFrom("ai"); } else setFrom("rule");
    });
    // closing the window stops the request, so it does not keep the PC busy
    return () => { live = false; stopAi(); };
    // asked once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (c: Candidate) => {
    commit(`후보: ${c.title}`, () => docFor(c, doc, view));
    setState({ panel: null, view: "chart" });
    toast("고른 그래프를 새 단계로 넣었어요. 작업 흐름에서 앞 단계를 누르면 이전 그래프로 돌아가요.");
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-pencil [word-break:keep-all]">
          {from === "asking" ? "우선 열 종류로 고른 후보예요. AI가 표를 보고 더 맞는 후보를 고르는 중이에요." : from === "ai" ? "AI가 표를 보고 고른 후보예요. 그림은 앱이 원본 숫자로 그렸어요." : "열 종류(숫자, 날짜, 글자)로 고른 후보예요."}
          {" "}고르면 작업 흐름에 새 단계로 들어가고, 지금 그래프는 그대로 남아요.
        </p>
        {from === "asking" && <span className="flex shrink-0 items-center gap-1.5 text-xs text-pencil"><Spinner />고르는 중 · 보통 30초~1분</span>}
        {from === "ai" && <span className="flex shrink-0 items-center gap-1 rounded-mark bg-hx/60 px-1.5 py-0.5 text-xs"><Sparkle size={12} aria-hidden />AI 추천</span>}
      </div>
      {items.length === 0 ? (
        <p className="py-10 text-center text-pencil">숫자 열이 모자라 다른 그래프를 고르지 못했어요.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {items.map((c, i) => (
            <li key={`${i}-${c.title}`}>
              <button className="group block w-full overflow-hidden rounded-ctl border border-rule text-left transition-colors hover:border-action focus-visible:border-action" onClick={() => pick(c)}>
                <div className="pointer-events-none bg-white [&>svg]:h-auto [&>svg]:w-full" aria-hidden>
                  <Chart ds={ds} doc={docFor(c, doc, view)} width={640} height={380} />
                </div>
                <div className="flex items-start gap-2 border-t border-rule px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-[650]">{c.title}</p>
                    <p className="text-xs leading-[1.6] text-pencil [word-break:keep-all]">{c.why}</p>
                  </div>
                  <span className="btn mt-0.5 shrink-0 group-hover:border-action group-hover:text-action">이걸로</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
