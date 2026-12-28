import { useEffect, useRef, useState } from "react";

/** Visual-only study clock. Counts foreground time, including card review/editing.
 * Tap-to-enlarge is intrinsic to the component on every screen.
 */
export function PresentationStudyClock({ active = true, startLarge = false, context = "apresentação", enlargeOnTap: _legacyEnlargeOnTap = true }: { active?: boolean; startLarge?: boolean; context?: string; enlargeOnTap?: boolean } = {}) {
  // Retain the legacy prop in the type for existing callers, but never gate enlargement on it.
  void _legacyEnlargeOnTap;
  const [seconds, setSeconds] = useState(0);
  const [fontLevel, setFontLevel] = useState(startLarge ? 2 : 0);
  const elapsedRef = useRef(0);
  const activeSinceRef = useRef<number | null>(null);
  useEffect(() => {
    const now = Date.now();
    if (active && !document.hidden) activeSinceRef.current = now;
    const refresh = () => setSeconds(Math.floor((elapsedRef.current + (activeSinceRef.current === null ? 0 : Math.max(0, Date.now() - activeSinceRef.current))) / 1000));
    const onVisibility = () => {
      if (document.hidden && activeSinceRef.current !== null) {
        elapsedRef.current += Math.max(0, Date.now() - activeSinceRef.current);
        activeSinceRef.current = null;
      } else if (!document.hidden && active && activeSinceRef.current === null) {
        activeSinceRef.current = Date.now();
      }
      refresh();
    };
    const interval = window.setInterval(refresh, 500);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisibility); if (activeSinceRef.current !== null) { elapsedRef.current += Math.max(0, Date.now() - activeSinceRef.current); activeSinceRef.current = null; } };
  }, [active]);
  /* The previous timer effect is replaced by the pause-aware effect above. */
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
  return <span
    className={`bej-presentation-study-clock bej-presentation-study-clock-resizable bej-presentation-study-clock-size-${fontLevel}`}
    role="button"
    tabIndex={0}
    aria-label={`Tempo nesta ${context}: ${time}. Toque para aumentar o tamanho do cronômetro; após o tamanho máximo, volta ao normal.`}
    title={`Tempo nesta ${context}${active ? "" : " (pausado)"}`}
    onClick={() => setFontLevel(level => (level + 1) % 3)}
    onKeyDown={event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setFontLevel(level => (level + 1) % 3);
      }
    }}
  >
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 1.5M9 2h6M12 2v3M18 6l2-2" /></svg>
    <span className="bej-presentation-study-clock-label">Estudo</span>
    <strong>{time}</strong>
  </span>;
}
