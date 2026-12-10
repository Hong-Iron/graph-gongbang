/** Two highlighter strokes as the axes (x lemon, y mint) and an ink line rising across them. */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="7" y="6" width="13" height="52" rx="2" fill="#7EE0C3" transform="rotate(-3 13 32)" />
      <rect x="7" y="43" width="52" height="13" rx="2" fill="#FFE45C" style={{ mixBlendMode: "multiply" }} transform="rotate(-2 33 49)" />
      <polyline points="15,41 27,29 37,34 53,14" fill="none" stroke="#1E2328" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="53" cy="14" r="5" fill="#1E2328" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
      <LogoMark size={22} />
      <span className="hidden text-[15px] font-[650] tracking-[-0.02em] sm:inline">그래프공방</span>
    </span>
  );
}
