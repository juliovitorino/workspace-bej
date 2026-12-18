import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createTeleprompter, normalizeSpeed, speedLimits, type ReadingState } from "./teleprompter";

export function useTeleprompter(initialSpeed: number = speedLimits.initial) {
  const [viewport, setViewport] = useState<HTMLElement | null>(null);
  const [state, setState] = useState<ReadingState>("paused");
  const [speed, displaySpeed] = useState(() => normalizeSpeed(initialSpeed));
  const currentSpeed = useRef(speed);
  const engine = useRef<ReturnType<typeof createTeleprompter> | null>(null);

  useLayoutEffect(() => {
    setState("paused");
    if (!viewport) return;
    const reader = createTeleprompter(viewport, { speed: currentSpeed.current, onState: setState });
    engine.current = reader;
    const onVisibility = () => { if (document.hidden) reader.pause(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", reader.pause);
    window.addEventListener("pagehide", reader.pause);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", reader.pause);
      window.removeEventListener("pagehide", reader.pause);
      reader.destroy();
      engine.current = null;
    };
  }, [viewport]);

  const setSpeed = useCallback((value: number) => {
    currentSpeed.current = engine.current?.setSpeed(value) ?? normalizeSpeed(value);
    displaySpeed(currentSpeed.current);
  }, []);

  return {
    viewportRef: setViewport, state, speed, setSpeed,
    adjustSpeed: (direction: 1 | -1, quick = false) =>
      setSpeed(currentSpeed.current + direction * (quick ? speedLimits.quick : speedLimits.fine)),
    play: () => engine.current?.play(),
    pause: () => engine.current?.pause(),
    reset: () => engine.current?.reset(),
    seek: (px: number) => engine.current?.seek(px),
  };
}
