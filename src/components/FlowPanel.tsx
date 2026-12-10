import { ChartBar, ChartLine, ChartScatter, Trash } from "@phosphor-icons/react";
import { useMemo } from "react";
import { goTo, removeNode, setState, useStore } from "../lib/store";
import type { FlowNode } from "../lib/types";

export function FlowPanel({ collapsed }: { collapsed?: boolean }) {
  const nodes = useStore((s) => s.nodes);
  const current = useStore((s) => s.current);
  const tree = useMemo(() => {
    const kids = new Map<string | null, FlowNode[]>();
    for (const n of Object.values(nodes)) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)!).push(n);
    for (const k of kids.values()) k.sort((a, b) => a.at - b.at);
    const out: { n: FlowNode; depth: number; branch: boolean }[] = [];
    const walk = (p: string | null, depth: number) => {
      const ks = kids.get(p) ?? [];
      ks.forEach((n, i) => {
        // a single child continues the same line; extra children start an indented branch
        const d = i === 0 ? depth : depth + 1;
        out.push({ n, depth: d, branch: i > 0 });
        walk(n.id, d);
      });
    };
    walk(null, 0);
    return out;
  }, [nodes]);
  const path = useMemo(() => { const s = new Set<string>(); for (let n = current ? nodes[current] : undefined; n; n = n.parent ? nodes[n.parent] : undefined) s.add(n.id); return s; }, [nodes, current]);

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-1 py-2">
        {tree.slice(-12).map(({ n }) => (
          <button key={n.id} title={n.label} onClick={() => goTo(n.id)} className={`flex size-8 items-center justify-center rounded-ctl ${n.id === current ? "bg-action-wash text-action-ink" : "hover:bg-ground"}`}>
            <Icon n={n} />
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between px-3">
        <h2 className="text-xs font-[650] text-pencil">작업 흐름</h2>
        <button className="text-xs text-action hover:underline" onClick={() => setState({ panel: "compare" })} disabled={tree.length < 2}>나란히 비교</button>
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto pb-3" aria-label="작업 흐름">
        {tree.map(({ n, depth, branch }) => (
          <li key={n.id} className="group relative">
            <button
              onClick={() => goTo(n.id)}
              className={`flex h-9 w-full items-center gap-2 pr-8 text-left ${n.id === current ? "bg-action-wash font-[650] text-action-ink" : path.has(n.id) ? "" : "text-pencil"} hover:bg-ground`}
              style={{ paddingLeft: 12 + depth * 14 }}
              aria-current={n.id === current ? "step" : undefined}
            >
              {depth > 0 && <span aria-hidden className="text-rule">{branch ? "└" : "│"}</span>}
              <Icon n={n} />
              <span className={`truncate ${n.failed ? "italic-none border-b border-dashed border-pencil" : ""}`}>{n.label}</span>
            </button>
            {n.parent && (
              <button className="absolute right-1 top-1.5 hidden size-6 items-center justify-center rounded-ctl text-pencil hover:bg-ground-2 hover:text-red group-hover:flex focus:flex" aria-label={`${n.label} 단계 지우기`}
                onClick={() => removeNode(n.id)} title="이 단계와 그 뒤 단계 지우기">
                <Trash size={14} />
              </button>
            )}
          </li>
        ))}
      </ol>
      <p className="border-t border-rule px-3 py-2 text-xs text-pencil">단계를 눌러 돌아가서 새로 고치면 새 가지가 생겨요. 이전 가지는 그대로 남아요.</p>
    </div>
  );
}

function Icon({ n }: { n: FlowNode }) {
  const m = n.doc.spec.mark;
  const c = m === "bar" ? <ChartBar size={16} /> : m === "line" ? <ChartLine size={16} /> : <ChartScatter size={16} />;
  return <span className="shrink-0">{c}</span>;
}
