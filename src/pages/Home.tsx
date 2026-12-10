import { ChartLineUp, FileArrowUp, SlidersHorizontal, Sparkle, Table } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { ChartStage } from "../components/ChartStage";
import { FlowPanel } from "../components/FlowPanel";
import { LogoMark } from "../components/Logo";
import { Panels } from "../components/Panels";
import { PromptBar } from "../components/PromptBar";
import { Spinner } from "../components/Spinner";
import { SettingsPanel } from "../components/SettingsPanel";
import { SheetView } from "../components/SheetView";
import { TopBar, useAiStatus } from "../components/TopBar";
import { openBuffer, openFiles, openPasted, rereadActive } from "../lib/files";
import { cancel } from "../lib/pipeline";
import { sampleWorkbook } from "../lib/sample";
import { clearSel, getState, redo, setState, undo, useStore } from "../lib/store";
import { closeTab, dismissReread, restoreWorkspace } from "../lib/tabs";

export default function Home() {
  const restored = useStore((s) => s.restored);
  const ds = useStore((s) => s.ds);
  const view = useStore((s) => s.view);
  const toast = useStore((s) => s.toast);
  const loading = useStore((s) => s.loading);
  const hasNode = useStore((s) => !!(s.current && s.nodes[s.current]));
  const missing = useStore((s) => (s.active ? s.tabs.find((t) => t.id === s.active)?.missing : false));
  const [dragging, setDragging] = useState(false);
  const [phonePanel, setPhonePanel] = useState(false);
  useAiStatus();

  useEffect(() => { void restoreWorkspace(); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); redo(); }
      else if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); document.getElementById("file-input")?.click(); }
      else if (mod && e.key.toLowerCase() === "e" && getState().ds) { e.preventDefault(); setState({ panel: "export" }); }
      else if (e.key === "Escape" && !typing) {
        if (getState().panel) setState({ panel: null });
        else if (getState().job) cancel();
        else clearSel();
      } else if (!typing && !mod && getState().ds && (e.key === "1" || e.key === "2")) setState({ view: e.key === "1" ? "sheet" : "chart" });
    };
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA"].includes(t.tagName)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text.includes("\t") && text.split("\n").length > 2) { e.preventDefault(); void openPasted(text); }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("paste", onPaste); };
  }, []);

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDragging(false); void openFiles([...e.dataTransfer.files]); }}
    >
      <TopBar />
      {!restored ? (
        <div className="flex-1" />
      ) : !ds && missing ? (
        <MissingTable />
      ) : !ds ? (
        <Welcome />
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-56 shrink-0 border-r border-rule bg-paper xl:block"><FlowPanel /></aside>
          <aside className="hidden w-12 shrink-0 border-r border-rule bg-paper md:block xl:hidden"><FlowPanel collapsed /></aside>
          <main className="flex min-w-0 flex-1 flex-col bg-paper">
            <RereadBar />
            <div className="flex h-9 shrink-0 items-end gap-0 border-b border-rule px-3" role="tablist" aria-label="보기">
              <Tab on={view === "sheet"} onClick={() => setState({ view: "sheet" })} icon={<Table size={15} />} label="시트" k="1" />
              <Tab on={view === "chart"} onClick={() => setState({ view: "chart" })} icon={<ChartLineUp size={15} />} label="그래프" k="2" />
              <button className="btn btn-quiet mb-0.5 ml-auto" onClick={() => setState({ view: "chart", panel: "candidates" })} title="표를 보고 그래프 후보 4개를 골라요"><Sparkle size={15} aria-hidden />볼 만한 그래프 찾기</button>
              <button className="btn btn-quiet mb-0.5 md:hidden" onClick={() => setPhonePanel(true)} aria-expanded={phonePanel}><SlidersHorizontal size={15} aria-hidden />설정</button>
            </div>
            <div className="min-h-0 flex-1">{view === "sheet" || !hasNode ? <SheetView /> : <ChartStage />}</div>
            <PromptBar />
          </main>
          <aside className="hidden w-72 shrink-0 border-l border-rule bg-paper md:block"><SettingsPanel /></aside>
          {phonePanel && (
            // phones: the same settings as a sheet over the chart
            <div className="fixed inset-0 z-40 flex flex-col bg-ink/30 md:hidden" onClick={(e) => { if (e.target === e.currentTarget) setPhonePanel(false); }}>
              <div className="mt-auto flex max-h-[80vh] flex-col rounded-t-pop bg-paper shadow-pop" role="dialog" aria-label="그래프 설정">
                <div className="flex h-10 shrink-0 items-center border-b border-rule px-3">
                  <span className="font-[650]">그래프 설정</span>
                  <button className="btn btn-quiet ml-auto" onClick={() => setPhonePanel(false)}>닫기</button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto"><SettingsPanel /></div>
              </div>
            </div>
          )}
        </div>
      )}
      <Panels />
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-ink/20">
          <p className="rounded-pop bg-paper px-6 py-4 text-base font-[650] shadow-pop">놓으면 열어요. 원본 파일은 바뀌지 않아요.</p>
        </div>
      )}
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/20" role="status" aria-live="polite" aria-busy="true">
          <p className="flex items-center gap-3 rounded-pop bg-paper px-6 py-4 text-base font-[650] shadow-pop"><Spinner size={18} />{loading}</p>
        </div>
      )}
      {toast && (
        <div role="status" aria-live="polite" className={`fixed bottom-16 left-1/2 z-50 max-w-[560px] -translate-x-1/2 rounded-pop px-4 py-2.5 shadow-pop ${toast.tone === "error" ? "bg-red text-white" : "bg-ink text-white"}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

function Tab({ on, onClick, icon, label, k }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string; k: string }) {
  return (
    <button role="tab" aria-selected={on} onClick={onClick} title={`${label} (${k})`}
      className={`-mb-px flex h-8 items-center gap-1.5 border-b-2 px-3 ${on ? "border-ink font-[650]" : "border-transparent text-pencil hover:text-ink"}`}>
      {icon}{label}
    </button>
  );
}

function Welcome() {
  const templates = useStore((s) => s.templates);
  const ai = useStore((s) => s.ai.state);
  return (
    <div className="flex min-h-0 flex-1 overflow-auto">
      <div className="m-auto grid w-full max-w-[1040px] grid-cols-1 gap-10 px-6 py-10 sm:px-8 md:grid-cols-[1.3fr_1fr] md:pb-24">
        <section>
          <div className="mb-6 flex items-center gap-3">
            <LogoMark size={40} />
            <h1 className="text-xl font-[700] tracking-[-0.02em]">표를 놓으면, 그래프가 됩니다</h1>
          </div>
          <p className="mb-8 max-w-[44ch] text-base leading-[1.75] text-pencil">
            엑셀이나 CSV를 이 창에 끌어다 놓으세요. 표를 찾아 x·y에 형광펜을 긋고 그래프를 그려요.
            원본 파일은 읽기만 하고 절대 바꾸지 않아요.
          </p>
          <button
            className="group flex w-full flex-col items-start gap-2 rounded-pop border-2 border-dashed border-rule bg-paper px-6 py-8 text-left hover:border-action"
            onClick={() => document.getElementById("file-input")?.click()}
          >
            <span className="flex items-center gap-2 text-base font-[650]"><FileArrowUp size={22} />파일 고르기 또는 여기에 놓기</span>
            <span className="text-pencil">엑셀(.xlsx, .xls)과 CSV를 읽어요. 여러 파일을 놓으면 탭으로 각각 열거나, 같은 양식으로 한꺼번에 그려요.</span>
            <span className="text-xs text-pencil">엑셀에서 표를 복사해 Ctrl+V로 붙여 넣어도 돼요.</span>
          </button>
          <button className="btn mt-3" onClick={() => { const s = sampleWorkbook(); void openBuffer(s.buf, s.name); }}>
            예시 파일로 먼저 써 보기
          </button>
        </section>
        <section className="space-y-6 md:pt-16">
          <div>
            <h2 className="mb-2 text-xs font-[650] text-pencil">이렇게 흘러가요</h2>
            <ol className="space-y-2.5">
              {[
                ["표 찾기", "제목 줄, 빈 줄, 칸 안의 단위(V, mm)를 알아서 걸러요"],
                ["x·y 형광펜", "노란 칸이 x, 민트 칸이 y예요. 열 머리를 눌러 바꿔요"],
                ["그래프 고치기", "끌어서 고른 점에 의견·삭제·추가, 메모는 끌어서 이동"],
                ["설명 쓰기", "숫자는 코드가 원본에서 계산하고, AI는 문장만 써요"],
              ].map(([t, d], i) => (
                <li key={t} className="grid grid-cols-[22px_1fr] gap-2">
                  <span className="num text-pencil">{i + 1}</span>
                  <span><strong className="font-[650]">{t}</strong> <span className="text-pencil">{d}</span></span>
                </li>
              ))}
            </ol>
          </div>
          <div className="border-t border-rule pt-5">
            <h2 className="mb-2 text-xs font-[650] text-pencil">내 PC AI</h2>
            <p className="text-pencil">
              {ai === "ok" ? "연결됐어요. 말로 고치기, 그림 점검, 설명 쓰기를 쓸 수 있어요."
                : ai === "loading" ? "AI를 불러오고 있어요. 처음 한 번은 1~2분 걸려요."
                : "아직 연결되지 않았어요. AI 없이도 그래프 그리기와 편집은 모두 돼요."}
            </p>
          </div>
          {templates.length > 0 && (
            <div className="border-t border-rule pt-5">
              <h2 className="mb-2 text-xs font-[650] text-pencil">저장한 양식 {templates.length}개</h2>
              <p className="text-pencil">머리글이 같은 파일을 열면 자동으로 제안해요.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** The same file name was dropped again with different content. */
function RereadBar() {
  const id = useStore((s) => s.reread);
  const name = useStore((s) => s.tabs.find((t) => t.id === s.reread)?.name);
  if (!id || !name) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule bg-hx/40 px-3 py-1.5" role="status">
      <span className="min-w-0 flex-1 [word-break:keep-all]">「{name}」 내용이 바뀐 파일을 놓았어요. 새 내용으로 다시 읽을까요?</span>
      <button className="btn btn-primary" onClick={() => void rereadActive()}>새 내용으로 다시 읽기</button>
      <button className="btn" onClick={() => void rereadActive(true)}>새 탭으로 따로 열기</button>
      <button className="btn btn-quiet" onClick={dismissReread}>그대로 두기</button>
    </div>
  );
}

/** A tab whose table could not be kept (storage was full): its flow waits for the file. */
function MissingTable() {
  const tab = useStore((s) => s.tabs.find((t) => t.id === s.active));
  const steps = useStore((s) => Object.keys(s.nodes).length);
  if (!tab) return null;
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-paper px-6">
      <div className="max-w-[440px] py-10">
        <h1 className="mb-2 text-lg font-[700] tracking-[-0.02em] [word-break:keep-all]">「{tab.name}」 파일을 한 번 더 놓아 주세요</h1>
        <p className="mb-6 leading-[1.75] text-pencil [word-break:keep-all]">
          저장 공간이 모자라 이 파일의 원본 표는 남기지 못했어요.
          {steps > 1 ? ` 작업 흐름 ${steps - 1}단계는 남아 있어서, 같은 이름의 파일을 놓으면 그대로 이어져요.` : " 같은 이름의 파일을 놓으면 다시 열려요."}
        </p>
        <div className="flex gap-2">
          <button className="btn btn-primary" onClick={() => document.getElementById("file-input")?.click()}>파일 고르기</button>
          <button className="btn" onClick={() => void closeTab(tab.id)}>이 탭 닫기</button>
        </div>
      </div>
    </div>
  );
}
