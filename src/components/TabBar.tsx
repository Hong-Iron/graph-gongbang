import { CaretDown, Plus, WarningCircle, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { openSheet } from "../lib/files";
import { setState, useStore } from "../lib/store";
import { closeTab, MAX_TABS, switchTab } from "../lib/tabs";

type Pop = { kind: "close" | "sheets" | "list" | "add"; id: string; x: number; y: number } | null;

/** Open files as tabs in the header. Popups are fixed so the scrolling strip does not clip them. */
export function TabBar({ onOpen }: { onOpen: () => void }) {
  const tabs = useStore((s) => s.tabs);
  const active = useStore((s) => s.active);
  const ds = useStore((s) => s.ds);
  const [pop, setPop] = useState<Pop>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pop) return;
    const down = (e: PointerEvent) => { if (!popRef.current?.contains(e.target as Node)) setPop(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setPop(null); } };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key, true); };
  }, [pop]);

  // the tab on screen stays in view when many are open
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);

  const openPop = (kind: "close" | "sheets" | "list" | "add", id: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setPop({ kind, id, x: Math.min(r.left, window.innerWidth - 272), y: r.bottom + 4 });
  };
  const popTab = pop ? tabs.find((t) => t.id === pop.id) : undefined;
  const full = tabs.length >= MAX_TABS;

  return (
    <div className="flex h-full min-w-0 flex-1 items-stretch">
      <div ref={strip} className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="열린 파일">
        {tabs.map((t) => {
          const on = t.id === active;
          const sheets = on && ds && ds.sheetNames.length > 1;
          return (
            <div key={t.id} className={`group relative flex shrink-0 items-center border-r border-rule ${on ? "bg-ground" : "hover:bg-ground/60"}`}>
              <button role="tab" aria-selected={on} title={t.missing ? `${t.name} · 원본 파일을 다시 놓아 주세요` : t.name}
                className={`flex h-full max-w-[200px] items-center gap-1.5 pl-3 pr-1 ${on ? "font-[650]" : "text-pencil"}`}
                onClick={() => void switchTab(t.id)}
                onAuxClick={(e) => { if (e.button === 1) openPop("close", t.id, e.currentTarget); }}>
                {t.missing && <WarningCircle size={14} className="shrink-0 text-red" aria-label="원본 표 없음" />}
                <span className={`truncate ${on ? "border-b-[3px] border-hx" : ""}`}>{t.name}</span>
                {on && t.sheet && ds && ds.sheetNames.length > 1 && <span className="shrink-0 text-xs font-normal text-pencil">{t.sheet}</span>}
              </button>
              {sheets && (
                <button className="flex h-6 w-5 items-center justify-center rounded-ctl text-pencil hover:bg-ground-2" aria-label="시트 고르기"
                  onClick={(e) => openPop("sheets", t.id, e.currentTarget)}><CaretDown size={11} /></button>
              )}
              <button className={`mr-1 flex size-6 items-center justify-center rounded-ctl text-pencil hover:bg-ground-2 hover:text-ink ${on ? "" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`}
                aria-label={`${t.name} 닫기`} onClick={(e) => openPop("close", t.id, e.currentTarget)}><X size={12} /></button>
            </div>
          );
        })}
      </div>
      <button className={`flex shrink-0 items-center gap-1 px-2.5 text-pencil hover:text-ink disabled:opacity-40 ${tabs.length ? "" : "text-ink"}`}
        onClick={(e) => (tabs.length >= 2 ? openPop("add", "", e.currentTarget) : onOpen())} disabled={full && tabs.length < 2}
        title={full ? `열린 파일이 ${MAX_TABS}개예요. 안 쓰는 탭을 닫아 주세요.` : tabs.length >= 2 ? "파일 열기 · 탭 합치기" : "파일 열기 (Ctrl+O)"} aria-label={tabs.length >= 2 ? "파일 열기와 탭 합치기" : "파일 열기"} aria-haspopup={tabs.length >= 2 ? "menu" : undefined}>
        <Plus size={14} />{tabs.length === 0 && <span className="hidden sm:inline">파일 열기</span>}
      </button>
      {tabs.length > 1 && (
        <button className={`${tabs.length > 3 ? "flex" : "flex md:hidden"} shrink-0 items-center gap-1 rounded-ctl px-1.5 text-xs text-pencil hover:bg-ground hover:text-ink`} aria-label="열린 파일 모두 보기"
          title={`열린 파일 ${tabs.length}개 (최대 ${MAX_TABS}개)`} onClick={(e) => openPop("list", active ?? "", e.currentTarget)}>
          <span className="num">{tabs.length}{tabs.length >= MAX_TABS - 3 ? `/${MAX_TABS}` : ""}</span><CaretDown size={11} />
        </button>
      )}

      {pop?.kind === "add" && (
        <div ref={popRef} className="fixed z-50 w-64 rounded-pop border border-rule bg-paper py-1 shadow-pop" style={{ left: Math.max(8, pop.x), top: pop.y }} role="menu" aria-label="새로 열기">
          <button role="menuitem" className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-ground disabled:text-pencil" disabled={full}
            onClick={() => { setPop(null); onOpen(); }}>파일 열기 <span className="text-xs text-pencil">Ctrl+O</span></button>
          <button role="menuitem" className="block w-full px-3 py-1.5 text-left hover:bg-ground"
            onClick={() => { setPop(null); setState({ panel: "merge" }); }}>
            탭 합치기
            <span className="block text-xs text-pencil [word-break:keep-all]">여러 파일을 한 표로 이어 붙여 한 그래프에 겹쳐 그려요</span>
          </button>
        </div>
      )}
      {pop?.kind === "list" && (
        <div ref={popRef} className="fixed z-50 max-h-[60vh] w-72 overflow-y-auto rounded-pop border border-rule bg-paper py-1 shadow-pop" style={{ left: Math.max(8, pop.x - 200), top: pop.y }} role="menu" aria-label="열린 파일">
          {tabs.map((t) => (
            <button key={t.id} role="menuitem" className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-ground ${t.id === active ? "font-[650]" : ""}`}
              onClick={() => { setPop(null); void switchTab(t.id); }}>
              {t.missing ? <WarningCircle size={14} className="shrink-0 text-red" aria-label="원본 표 없음" /> : <span className={`size-2 shrink-0 rounded-full ${t.id === active ? "bg-hx" : ""}`} aria-hidden />}
              <span className="truncate">{t.name}</span>
            </button>
          ))}
          <p className="border-t border-rule px-3 pt-1.5 pb-1 text-xs text-pencil">한 번에 {MAX_TABS}개까지 열 수 있어요. 더 많은 파일은 「같은 양식으로 한꺼번에 그리기」로 그려요.</p>
        </div>
      )}
      {pop && (pop.kind === "close" || pop.kind === "sheets") && popTab && (
        <div ref={popRef} className="fixed z-50 w-64 rounded-pop border border-rule bg-paper shadow-pop" style={{ left: Math.max(8, pop.x), top: pop.y }}
          role={pop.kind === "sheets" ? "menu" : "dialog"} aria-label={pop.kind === "sheets" ? "시트" : "탭 닫기"}>
          {pop.kind === "close" ? (
            <div className="p-3">
              <p className="mb-1 font-[650] [word-break:keep-all]">「{popTab.name}」을 닫을까요?</p>
              <p className="mb-3 text-xs leading-[1.6] text-pencil">이 파일의 작업 흐름과 설명도 함께 지워져요. 원본 파일은 그대로예요.</p>
              <div className="flex justify-end gap-1.5">
                <button className="btn" onClick={() => setPop(null)}>취소</button>
                <button className="btn btn-primary" autoFocus onClick={() => { setPop(null); void closeTab(popTab.id); }}>닫기</button>
              </div>
            </div>
          ) : (
            <div className="py-1">
              {ds?.sheetNames.map((n) => (
                <button key={n} role="menuitem" className={`block w-full px-3 py-1.5 text-left hover:bg-ground ${n === ds.sheetName ? "font-[650]" : ""}`}
                  onClick={() => { setPop(null); if (n !== ds.sheetName) void openSheet(n); }}>
                  {n}
                </button>
              ))}
              <p className="border-t border-rule px-3 pt-1.5 pb-1 text-xs text-pencil">시트를 바꾸면 이 탭의 작업 흐름을 새로 시작해요.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
