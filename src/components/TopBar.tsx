import { DownloadSimple, FileText, GearSix, Stack } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { checkStatus } from "../lib/ai";
import { ACCEPT, openFiles } from "../lib/files";
import { getState, setState, useStore } from "../lib/store";
import { Logo } from "./Logo";
import { TabBar } from "./TabBar";
import { Spinner } from "./Spinner";

export function useAiStatus() {
  const base = useStore((s) => s.settings.aiBase);
  useEffect(() => {
    let alive = true;
    let timer: number;
    const tick = async () => {
      const prev = getState().ai.state;
      const st = await checkStatus(base);
      if (!alive) return;
      setState({ ai: { ...getState().ai, ...st } });
      timer = window.setTimeout(tick, st.state === "ok" ? 15000 : st.state === "loading" ? 2000 : prev === "checking" ? 4000 : 8000);
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [base]);
}

/** Closes a small popup on a click outside it or on Esc. */
function useDismiss(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key, true); };
  }, [open, close]);
  return box;
}

export function AiBadge() {
  const ai = useStore((s) => s.ai);
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, () => setOpen(false));
  const label = ai.state === "ok" ? "내 PC AI: 연결됨" : ai.state === "loading" ? "AI 불러오는 중" : ai.state === "checking" ? "내 PC AI: 확인 중" : "내 PC AI: 연결 안 됨";
  return (
    <div className="relative" ref={box}>
      <button className="btn btn-quiet whitespace-nowrap" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {ai.state === "checking" || ai.state === "loading"
          ? <Spinner size={11} />
          : <span aria-hidden className={`inline-block size-2 rounded-full ${ai.state === "ok" ? "bg-[#2E8B57]" : "bg-rule"}`} />}
        <span className="sr-only md:not-sr-only">{ai.dev && ai.state === "ok" ? "개발용 AI 연결됨" : label}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-9 z-40 w-80 rounded-pop border border-rule bg-paper p-4 shadow-pop" role="dialog" aria-label="AI 연결 정보">
          {ai.state === "ok" ? (
            <dl className="grid grid-cols-[88px_1fr] gap-y-1.5">
              <dt className="text-pencil">모델</dt><dd className="break-all">{ai.model}</dd>
              <dt className="text-pencil">그림 보기</dt><dd>{ai.vision ? "가능" : "불가 (그림 점검을 건너뛰어요)"}</dd>
              <dt className="text-pencil">문맥 크기</dt><dd className="num">{ai.ctx ? `${Math.round(ai.ctx / 1024)}K` : "알 수 없음"}</dd>
              <dt className="text-pencil">마지막 속도</dt><dd className="num">{ai.tps ? `초당 ${ai.tps.toFixed(0)}토큰` : "아직 없음"}</dd>
            </dl>
          ) : (
            <div className="space-y-2">
              <p>{ai.state === "loading" ? "AI를 불러오고 있어요. 처음 한 번은 1~2분 걸려요." : "내 PC AI에 연결되지 않았어요. AI 없이도 x·y 고르기, 그리기, 양식 처리는 그대로 돼요."}</p>
              <p className="text-pencil">시작 파일(start.bat)로 앱을 열면 AI가 함께 켜져요.</p>
            </div>
          )}
          <button className="btn mt-3 w-full justify-center" onClick={() => { setOpen(false); setState({ panel: "diagnostics" }); }}>진단과 설정 열기</button>
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const ds = useStore((s) => s.ds);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <header className="flex h-10 shrink-0 items-center gap-3 border-b border-rule bg-paper pl-3 pr-2">
      <Logo />
      <div className="hidden h-5 w-px shrink-0 bg-rule sm:block" />
      <TabBar onOpen={() => fileRef.current?.click()} />
      <input ref={fileRef} id="file-input" type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; void openFiles(fs); }} />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <AiBadge />
        <div className="mx-1 hidden h-5 w-px bg-rule md:block" />
        {ds && <button className="btn btn-quiet" onClick={() => setState({ panel: "template" })} aria-label="양식"><Stack size={16} aria-hidden /><span className="hidden md:inline">양식</span></button>}
        {ds && <button className="btn btn-quiet" onClick={() => setState({ panel: "report" })} title="여러 탭의 그래프를 한 문서로" aria-label="보고서"><FileText size={16} aria-hidden /><span className="hidden md:inline">보고서</span></button>}
        {ds && <button className="btn btn-quiet" onClick={() => setState({ panel: "export" })} title="내보내기 (Ctrl+E)" aria-label="내보내기"><DownloadSimple size={16} /><span className="hidden md:inline">내보내기</span></button>}
        <button className="btn btn-quiet px-1.5" onClick={() => setState({ panel: "diagnostics" })} aria-label="진단과 설정"><GearSix size={16} /></button>
      </div>
    </header>
  );
}
