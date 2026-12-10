/** A small turning ring. Pair it with words: under reduced motion it stands still. */
export function Spinner({ size = 14, className = "" }: { size?: number; className?: string }) {
  return <span aria-hidden className={`spinner ${className}`} style={{ width: size, height: size }} />;
}
