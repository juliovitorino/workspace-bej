import { useEffect, useState } from "react";

/** Visual-only study clock. Counts foreground time, including card review/editing. */
export function PresentationStudyClock() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    let elapsed = 0;
    let activeSince = document.hidden ? null : Date.now();
    const refresh = () => setSeconds(Math.floor((elapsed + (activeSince === null ? 0 : Date.now() - activeSince)) / 1000));
    const onVisibility = () => {
      if (document.hidden && activeSince !== null) {
        elapsed += Math.max(0, Date.now() - activeSince);
        activeSince = null;
      } else if (!document.hidden && activeSince === null) {
        activeSince = Date.now();
      }
      refresh();
    };
    const interval = window.setInterval(refresh, 500);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
  return <span className="bej-presentation-study-clock" role="timer" aria-label={`Tempo nesta apresentação: ${time}`} title="Tempo nesta apresentação (inclui pausas para revisão)">
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 1.5M9 2h6M12 2v3M18 6l2-2" /></svg>
    <span className="bej-presentation-study-clock-label">Estudo</span>
    <strong>{time}</strong>
  </span>;
}
