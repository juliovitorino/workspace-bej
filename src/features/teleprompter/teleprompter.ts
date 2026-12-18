export const speedLimits = { min: 1, max: 200, initial: 30, fine: 1, quick: 5 } as const;
export type ReadingState = "paused" | "playing" | "ended";
type Viewport = Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight" | "addEventListener" | "removeEventListener">;
type Clock = Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame"> & { now(): number };

export function readingEstimate(text: string, distancePx: number, pixelsPerSecond: number) {
  const words = text.match(/\S+/gu)?.length ?? 0;
  const seconds = distancePx / pixelsPerSecond;
  if (!(seconds > 0 && Number.isFinite(seconds) && pixelsPerSecond > 0)) return null;
  return { seconds, wordsPerMinute: Math.round(words * 60 / seconds) };
}

export function normalizeSpeed(value: number): number {
  if (!Number.isFinite(value)) return speedLimits.initial;
  return Math.max(speedLimits.min, Math.min(speedLimits.max, Math.round(value)));
}

// Bind once to a native scroll container with scroll-behavior: auto.
// The caller owns text, layout, study time and recording.
export function createTeleprompter(view: Viewport, options: {
  speed?: number;
  onState?: (state: ReadingState) => void;
  clock?: Clock;
} = {}) {
  const clock = options.clock ?? {
    now: () => performance.now(),
    requestAnimationFrame: (fn: FrameRequestCallback) => window.requestAnimationFrame(fn),
    cancelAnimationFrame: (id: number) => window.cancelAnimationFrame(id),
  };
  let state: ReadingState = "paused";
  let speed = normalizeSpeed(options.speed ?? speedLimits.initial);
  let frame: number | undefined;
  let last = 0;
  let disposed = false;
  // Keep subpixel movement even when the browser rounds scrollTop.
  let position = view.scrollTop;
  let rendered = position;
  const limit = () => Math.max(0, view.scrollHeight - view.clientHeight);

  function transition(next: ReadingState) {
    if (state === next || disposed) return;
    if (frame !== undefined) clock.cancelAnimationFrame(frame);
    frame = undefined;
    state = next;
    if (next === "playing") {
      last = clock.now();
      frame = clock.requestAnimationFrame(tick);
    }
    options.onState?.(next);
  }

  function reposition(px: number, native = false) {
    if (disposed || !Number.isFinite(px)) return;
    const max = limit();
    position = Math.max(0, Math.min(px, max));
    if (!native) view.scrollTop = position;
    rendered = view.scrollTop;
    last = clock.now();
    if (position >= max && max > 0) transition("ended");
    else if (state === "ended") transition("paused");
  }

  function manualScroll() {
    if (view.scrollTop !== rendered) reposition(view.scrollTop, true);
  }

  function advance(now: number) {
    if (disposed || state !== "playing") return;
    if (view.scrollTop !== rendered) return manualScroll();
    const max = limit();
    position = Math.min(max, position + speed * Math.max(0, now - last) / 1000);
    last = Math.max(now, last);
    view.scrollTop = position;
    rendered = view.scrollTop;
    if (position >= max) transition("ended");
  }

  function tick() {
    frame = undefined;
    advance(clock.now());
    if (!disposed && state === "playing" && frame === undefined)
      frame = clock.requestAnimationFrame(tick);
  }

  function pause() {
    if (state === "playing") transition("paused");
  }

  function setSpeed(value: number) {
    advance(clock.now());
    speed = normalizeSpeed(value);
    return speed;
  }

  view.addEventListener("scroll", manualScroll);
  return {
    get state() { return state; },
    get speed() { return speed; },
    play() {
      if (disposed || state === "playing") return;
      manualScroll();
      if (position >= limit()) return transition("ended");
      transition("playing");
    },
    pause,
    seek: (px: number) => reposition(px),
    reset() { pause(); reposition(0); },
    setSpeed,
    adjustSpeed(direction: 1 | -1, quick = false) {
      return setSpeed(speed + direction * (quick ? speedLimits.quick : speedLimits.fine));
    },
    destroy() {
      disposed = true;
      if (frame !== undefined) clock.cancelAnimationFrame(frame);
      view.removeEventListener("scroll", manualScroll);
    },
  };
}
