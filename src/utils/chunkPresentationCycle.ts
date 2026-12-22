// The chunk presentation intentionally restarts the player before each phrase.
// Keep the user's audio preference separate from this internal off/on cycle.
export const CHUNK_AUDIO_RESET_DELAY_MS = 150;

type Ref<T> = { current: T };
type Options = {
  durationMs: number;
  audioEnabled: boolean;
  audioStartTimerRef: Ref<ReturnType<typeof setTimeout> | null>;
  deadlineRef: Ref<number | null>;
  remainingRef: Ref<number>;
  isCurrent: () => boolean;
  isLocked: () => boolean;
  stopAudio: () => void;
  speak: () => void;
  onRemaining: (remaining: number) => void;
  onAdvance: () => void;
};

/** One lifecycle owns both the audio restart and the progress deadline. */
export function startChunkPresentationCycle({
  durationMs, audioEnabled, audioStartTimerRef, deadlineRef, remainingRef,
  isCurrent, isLocked, stopAudio, speak, onRemaining, onAdvance
}: Options): () => void {
  let disposed = false;
  let interval: ReturnType<typeof setInterval> | null = null;
  const clearClock = () => {
    if (interval !== null) clearInterval(interval);
    interval = null;
  };
  const startClock = () => {
    if (disposed || !isCurrent()) return;
    deadlineRef.current = Date.now() + remainingRef.current;
    interval = setInterval(tick, 100);
  };
  const restart = () => {
    clearClock();
    deadlineRef.current = null;
    // Exactly the same cancellation path as switching the speaker off.
    stopAudio();
    if (!audioEnabled) {
      startClock();
      return;
    }
    const timer = setTimeout(() => {
      if (disposed || audioStartTimerRef.current !== timer || !isCurrent()) return;
      audioStartTimerRef.current = null;
      // Equivalent to switching the speaker on. Do not spend slide time
      // on the reset delay or change the visible audio preference.
      speak();
      startClock();
    }, CHUNK_AUDIO_RESET_DELAY_MS);
    audioStartTimerRef.current = timer;
  };
  const tick = () => {
    if (disposed || !isCurrent() || deadlineRef.current === null) return;
    const left = Math.max(0, deadlineRef.current - Date.now());
    onRemaining(left);
    if (left !== 0) return;
    clearClock();
    deadlineRef.current = null;
    if (isLocked()) {
      remainingRef.current = durationMs;
      onRemaining(durationMs);
      restart();
    } else {
      onAdvance();
    }
  };
  restart();
  return () => {
    disposed = true;
    clearClock();
    stopAudio();
    if (deadlineRef.current !== null) {
      remainingRef.current = Math.max(0, deadlineRef.current - Date.now());
      deadlineRef.current = null;
    }
  };
}
