import { readPresentationDuration, type PresentationDurationKey } from "../../utils/presentationDuration";
import { useCallback, useEffect, useRef, useState } from "react";
import { startChunkPresentationCycle } from "../../utils/chunkPresentationCycle";
import type { SourceLanguage, StudentLanguage } from "../../config/languages";
import { LANGUAGES } from "../../config/languages";
import { celebrateCompletedSession } from "../../utils/achievements";
import type { HashmapExampleV4, MentalIntention } from "../../types/hashmap";
import { DailyPhraseCardActions } from "./DailyPhraseCardActions";
import { cancelStudyAudio } from "../study/studyAudio";
import { playNeuralExampleAudio, type NeuralPlaybackSource } from "../study/neuralExampleAudio";
import { PresentationStudyClock } from "../../components/PresentationStudyClock";
import "./dailyPhrasesPresentation.css";
import { ShuffleIcon } from "./ShuffleIcon";
import { AUTHOR_MODE_CHANGED, isAuthorMode } from "../../utils/authorMode";

const iconPaths = {
  details: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></>,
  star: <path d="m12 2 3.1 6.3 7 .99-5.05 4.93 1.2 6.97L12 17.9l-6.25 3.29 1.2-6.97L1.9 9.29l7-.99L12 2Z"/>,
  presentation: <><rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21h8M12 17v4M8 8l3 3 5-5"/></>,
  previous: <><path d="M5 5v14M19 6l-10 6 10 6V6Z"/></>,
  next: <><path d="M19 5v14M5 6l10 6-10 6V6Z"/></>,
  pause: <><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></>,
  play: <path d="m8 5 11 7-11 7V5Z"/>,
  volume: <><path d="M11 5 6 9H3v6h3l5 4V5ZM15 9a5 5 0 0 1 0 6M18 6a9 9 0 0 1 0 12"/></>,
  muted: <><path d="M11 5 6 9H3v6h3l5 4V5ZM16 9l5 6m0-6-5 6"/></>,
  exit: <><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
  eyeOff: <><path d="M3 3 21 21M10.6 5.1A11 11 0 0 1 12 5c6.5 0 10 7 10 7a15 15 0 0 1-3.2 3.9M6.4 6.4C3.5 8.4 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4.2-.9M10 10a3 3 0 0 0 4 4"/></>,
  fontSize: <><path d="M3 19 9 5l6 14M5 15h8"/><path d="M15 12h6M18 9v6"/></>,
  close: <path d="M18 6 6 18M6 6l12 12"/>,
  lockOpen: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M9 10V6a4 4 0 0 1 7.5-2"/></>,
  lockClosed: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  trash: <><path d="M3 6h18M8 6V4h8v2M5 6l1 15h12l1-15M10 10v7M14 10v7"/></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
  check: <path d="m4 12 5 5L20 6"/>,
  clear: <><path d="M5 5l14 14M19 5 5 19"/></>,
  noRepeat: <><path d="M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10"/><path d="m2 12 2 2 3-4"/></>
} as const;

type PresentationIconName = keyof typeof iconPaths;
function PresentationIcon({ name }: { name: PresentationIconName }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{iconPaths[name]}</svg>;
}

export type PresentationCard = {
  id: string;
  intentionId: string;
  isExample: boolean;
  target: string;
  source: string;
  level?: string;
  audioExample: HashmapExampleV4;
  item: MentalIntention;
  favorite: boolean;
  storyParagraph?: boolean;
};

type WakeLockSentinelLike = { release: () => Promise<void> };
type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
};

type Props = {
  cards: PresentationCard[];
  initialIndex: number;
  progressScope: string;
  language: StudentLanguage;
  sourceLanguage: SourceLanguage;
  onClose: (position: number) => void;
  shuffle: boolean;
  onToggleShuffle: () => void;
  onShowDetails: (item: MentalIntention, position: number) => void;
  onToggleFavorite: (item: MentalIntention, id: string) => void;
  presentationKind?: "daily-phrases" | "chunks";
  presentationMedia?: HTMLAudioElement | null;
  durationKey?: PresentationDurationKey;
  onPresentationStudyState?: (active: boolean) => void;
};

const AUDIO_START_DELAY_MS = 350;
const CELEBRATION_MS = 8400;
const MILESTONE_MESSAGES = [
  "🎉 Sensacional! Você está evoluindo!",
  "🚀 Seu inglês está decolando!",
  "🧠 Seu cérebro está criando novas conexões!",
  "💪 Cada frase deixa você mais forte!",
  "🔥 Você está mandando muito bem!",
  "🌟 Continue assim! Seu futuro agradece!",
  "🏆 Mais uma conquista desbloqueada!",
  "🎯 Consistência é o segredo da fluência!",
  "❤️ Você está investindo em você!",
  "🇺🇸 You're doing great! Keep going!",
  "⚡ Seu inglês melhora a cada repetição!",
  "🗣️ Você está cada vez mais perto da fluência!",
  "🎊 Mais uma etapa vencida na sua jornada!",
  "💎 Pequenos passos, grandes resultados!",
  "🌎 O mundo está ficando menor para você!",
  "🥇 Você está construindo um hábito poderoso!",
  "✨ A fluência nasce da prática diária!",
  "🚀 Don't stop now! You've got this!",
  "🧩 Cada frase é uma peça da sua fluência!",
  "🎉 Brazilian English Journey: você consegue!"
] as const;
const MILESTONE_INTERVAL = 10;
const NO_REPEAT_SETTING_KEY = "bej-daily-phrases-no-repeat";
const CURATION_STORAGE_KEY = "bej-daily-phrases-curation-intention-ids:v1";
function readCurationIds(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(CURATION_STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? [...new Set(stored.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
  } catch { return []; }
}
function historyKey(language: StudentLanguage, ids: string[]) {
  const signature = [...new Set(ids)].sort().join("|");
  let hash = 2166136261;
  for (let i = 0; i < signature.length; i++) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
  return `bej-daily-phrases-presented-ids:${language}:${(hash >>> 0).toString(16)}`;
}
type StudyProgress = { count: number; seen: Set<string> };
function readProgress(key: string, allowed: Set<string>): StudyProgress {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    // v2 stored an array of unique IDs. Migrate without discarding its count.
    if (Array.isArray(value)) {
      const seen = new Set(value.filter((id): id is string => typeof id === "string" && allowed.has(id)));
      return seen.size >= allowed.size && allowed.size > 0 ? { count: 0, seen: new Set() } : { count: seen.size, seen };
    }
    if (value && typeof value === "object" && "count" in value && "seen" in value) {
      const saved = value as { count: unknown; seen: unknown };
      const seen = new Set(Array.isArray(saved.seen) ? saved.seen.filter((id): id is string => typeof id === "string" && allowed.has(id)) : []);
      // Legacy count could exceed the eligible deck; the unique IDs are authoritative.
      return seen.size >= allowed.size && allowed.size > 0 ? { count: 0, seen: new Set() } : { count: seen.size, seen };
    }
  } catch { /* Invalid or unavailable storage */ }
  return { count: 0, seen: new Set() };
}



function nextUnseenIndex(cards: PresentationCard[], seen: Set<string>, currentIndex: number): number {
  for (let step = 1; step <= cards.length; step++) {
    const position = (currentIndex + step) % cards.length;
    if (!seen.has(cards[position].id)) return position;
  }
  return currentIndex;
}
function previousUnseenIndex(cards: PresentationCard[], seen: Set<string>, currentIndex: number): number {
  for (let step = 1; step <= cards.length; step++) {
    const position = (currentIndex - step + cards.length) % cards.length;
    if (!seen.has(cards[position].id)) return position;
  }
  return currentIndex;
}

export function DailyPhrasesPresentation({ cards, initialIndex, progressScope, language, sourceLanguage, onClose, shuffle, onToggleShuffle, onShowDetails, onToggleFavorite, presentationKind = "daily-phrases", presentationMedia, durationKey, onPresentationStudyState }: Props) {
  const slideSeconds = useRef(readPresentationDuration(durationKey ?? (presentationKind === "chunks" ? "chunk-flashcards" : "daily-phrases"))).current;
  const slideDurationMs = slideSeconds * 1000;
  // Other presentations retain their existing audio and countdown behavior.
  const resetChunkAudio = presentationKind === "chunks" && (durationKey === "chunk-favorites" || durationKey === "chunk-flashcards");
  const [chunkSlideRevision, setChunkSlideRevision] = useState(0);
  const [index, setIndex] = useState(initialIndex % cards.length);
  const [paused, setPaused] = useState(false);
  const [slideLocked, setSlideLocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [remaining, setRemaining] = useState(slideDurationMs);
  const [celebrating, setCelebrating] = useState(false);
  const [celebrationMessage, setCelebrationMessage] = useState<{ title: string; description: string } | null>(null);
  const messageQueueRef = useRef<number[]>([]);
  const lastMessageRef = useRef<number | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioPlaybackError, setAudioPlaybackError] = useState(false);
  const [playedSource, setPlayedSource] = useState<{ cardId: string; source: NeuralPlaybackSource } | null>(null);
  const [authorMode, setAuthorMode] = useState(isAuthorMode);
  const [curationIds, setCurationIds] = useState<string[]>(readCurationIds);
  const [curationFeedback, setCurationFeedback] = useState<"marked" | "unmarked" | "copied" | "error" | "cleared" | null>(null);
  const curationFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const refresh = () => setAuthorMode(isAuthorMode());
    window.addEventListener(AUTHOR_MODE_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(AUTHOR_MODE_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const showCurationFeedback = (value: "marked" | "unmarked" | "copied" | "error" | "cleared") => {
    if (curationFeedbackTimerRef.current) clearTimeout(curationFeedbackTimerRef.current);
    setCurationFeedback(value);
    curationFeedbackTimerRef.current = setTimeout(() => { setCurationFeedback(null); curationFeedbackTimerRef.current = null; }, 2000);
  };
  const saveCuration = (ids: string[]) => {
    try {
      localStorage.setItem(CURATION_STORAGE_KEY, JSON.stringify(ids));
      setCurationIds(ids);
      return true;
    } catch {
      showCurationFeedback("error");
      return false;
    }
  };
  const toggleCuration = (intentionId: string) => {
    if (!isAuthorMode()) return;
    const marked = curationIds.includes(intentionId);
    const next = marked ? curationIds.filter(id => id !== intentionId) : [...curationIds, intentionId];
    if (saveCuration(next)) showCurationFeedback(marked ? "unmarked" : "marked");
  };
  const copyCuration = async () => {
    if (!isAuthorMode() || !curationIds.length) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(curationIds, null, 2));
      showCurationFeedback("copied");
    } catch { showCurationFeedback("error"); }
  };
  const clearCuration = () => {
    if (!isAuthorMode() || !curationIds.length) return;
    if (!window.confirm(`A curadoria dos ${curationIds.length} IDs já foi concluída? Limpar a lista persistida?`)) return;
    if (saveCuration([])) showCurationFeedback("cleared");
  };
  const [noRepeat, setNoRepeat] = useState(() => {
    try { return localStorage.getItem(NO_REPEAT_SETTING_KEY) !== "false"; } catch { return true; }
  });
  // Stable per-filter key: leaving the screen, changing levels or reshuffling
  // must not create a fresh study session. Keep the legacy signature only for migration.
  const storageKey = `bej-${presentationKind}-presented-ids:v2:${language}:${progressScope}`;
  const legacyKey = presentationKind === "daily-phrases" ? historyKey(language, cards.map(card => card.id)) : "";
  const historyRef = useRef<{ key: string; progress: StudyProgress } | null>(null);
  if (historyRef.current?.key !== storageKey) {
    const allowed = new Set(cards.map(card => card.id));
    let progress = readProgress(storageKey, allowed);
    try {
      if (presentationKind === "daily-phrases" && localStorage.getItem(storageKey) === null) {
        progress = readProgress(legacyKey, allowed);
        localStorage.setItem(storageKey, JSON.stringify({ count: progress.count, seen: [...progress.seen] }));
      }
    } catch { /* Storage unavailable */ }
    historyRef.current = { key: storageKey, progress };
  }
  const [shownCount, setShownCount] = useState(() => historyRef.current?.progress.count ?? 0);
  useEffect(() => {
    setShownCount(historyRef.current?.progress.count ?? 0);
    // A resumed level must start on a card that has not been presented this cycle.
    if (!noRepeat || !cards.length) return;
    const seen = historyRef.current?.progress.seen ?? new Set<string>();
    const firstAvailable = cards.findIndex(card => !seen.has(card.id));
    if (firstAvailable >= 0 && seen.has(cards[indexRef.current]?.id)) setIndex(firstAvailable);
  }, [storageKey]);
  const persistProgress = (progress: StudyProgress) => {
    setShownCount(progress.count);
    historyRef.current = { key: storageKey, progress };
    try { localStorage.setItem(storageKey, JSON.stringify({ count: progress.count, seen: [...progress.seen] })); } catch { /* Storage unavailable */ }
  };

  const [largeOriginFont, setLargeOriginFont] = useState(false);
  const audioStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioRequestRef = useRef(0);
  const deadlineRef = useRef<number | null>(null);
  const remainingRef = useRef(slideDurationMs);
  const pausedRef = useRef(false);
  const slideLockedRef = useRef(false);
  const audioSourceRef = useRef({ cards, language, audioEnabled, presentationMedia, resetChunkAudio });
  const celebrationRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const celebrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const indexRef = useRef(index);
  indexRef.current = index;
  pausedRef.current = paused;
  slideLockedRef.current = slideLocked;
  audioSourceRef.current = { cards, language, audioEnabled, presentationMedia, resetChunkAudio };
  celebrationRef.current = celebrating;

  const stopAudio = useCallback(() => {
    audioRequestRef.current += 1;
    if (audioStartTimerRef.current !== null) {
      clearTimeout(audioStartTimerRef.current);
      audioStartTimerRef.current = null;
    }
    cancelStudyAudio();
  }, []);


  // Keep audio playback independent from render-time card references and lock toggles.
  // Only a genuine slide change, pause, celebration or audio toggle may stop playback.
  const speak = useCallback((manual = false) => {
    const { cards: currentCards, language: currentLanguage, audioEnabled: enabled,
      presentationMedia: media, resetChunkAudio: chunkMode } = audioSourceRef.current;
    if (!enabled && !manual) return;
    const current = currentCards[indexRef.current];
    if (!current) return;
    const request = ++audioRequestRef.current;
    setAudioPlaybackError(false);
    if (chunkMode) setPlayedSource(null);
    void playNeuralExampleAudio({
      example: current.audioExample,
      language: currentLanguage,
      presentationMedia: chunkMode ? media : undefined,
      onSource: chunkMode ? source => {
        if (request === audioRequestRef.current) setPlayedSource({ cardId: current.id, source });
      } : undefined,
      onError: () => {
        // A browser may reject automatic playback after the first slide.
        // Keep the audio preference ON and expose a user-initiated retry.
        if (request === audioRequestRef.current) setAudioPlaybackError(true);
      }
    });
  }, []);

  const resetSlide = useCallback((nextIndex: number) => {
    stopAudio();
    setAudioPlaybackError(false);
    remainingRef.current = slideDurationMs;
    setRemaining(remainingRef.current);
    deadlineRef.current = null;
    setIndex(nextIndex);
    // Even navigating back to the same index must restart a chunk.
    if (resetChunkAudio) setChunkSlideRevision(value => value + 1);
  }, [stopAudio, resetChunkAudio, slideDurationMs]);

  const pickNext = useCallback(() => {
    const currentId = cards[indexRef.current]?.id;
    const seen = historyRef.current?.progress.seen ?? new Set<string>();
    let pool = cards.map((card, position) => ({ id: card.id, position }))
      .filter(card => !noRepeat || !seen.has(card.id));
    if (pool.length > 1) pool = pool.filter(card => card.id !== currentId);
    if (!pool.length) {
      // Exhaustion starts a new shuffle cycle, never a new cumulative count.
      pool = cards.map((card, position) => ({ id: card.id, position }));
      if (pool.length > 1) pool = pool.filter(card => card.id !== currentId);
    }
    return pool[Math.floor(Math.random() * pool.length)]?.position ?? 0;
  }, [cards, noRepeat, storageKey]);

  const toggleNoRepeat = useCallback(() => {
    const next = !noRepeat;
    try { localStorage.setItem(NO_REPEAT_SETTING_KEY, String(next)); } catch { /* Storage unavailable */ }
    setNoRepeat(next);
  }, [noRepeat]);

  const advance = useCallback(() => {
    if (celebrationRef.current || !cards.length) return;
    const current = cards[indexRef.current];
    if (!current) return;
    // Count a completed presentation, not a render or a unique card.
    const previousProgress = historyRef.current?.progress ?? { count: 0, seen: new Set<string>() };
    const seen = new Set(previousProgress.seen);
    seen.add(current.id);
    const count = seen.size;
    persistProgress({ count, seen });
    const finalCard = noRepeat
      ? seen.size >= new Set(cards.map(card => card.id)).size
      : !shuffle && indexRef.current === cards.length - 1;
    const milestone = count > 0 && count % MILESTONE_INTERVAL === 0;
    if (!finalCard && !milestone) {
      resetSlide(shuffle ? pickNext() : noRepeat ? nextUnseenIndex(cards, seen, indexRef.current) : (indexRef.current + 1) % cards.length);
      return;
    }
    stopAudio();
    deadlineRef.current = null;
    celebrationRef.current = true;
    setCelebrating(true);
    let title: string;
    let description: string;
    if (finalCard) {
      title = "Rodada concluída! 🎉";
      description = `Você percorreu todas as ${cards.length} frases. Parabéns!`;
    } else {
      if (!messageQueueRef.current.length) {
        const queue = Array.from({ length: MILESTONE_MESSAGES.length }, (_, i) => i);
        for (let i = queue.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [queue[i], queue[j]] = [queue[j], queue[i]];
        }
        if (queue.length > 1 && queue[0] === lastMessageRef.current) {
          [queue[0], queue[1]] = [queue[1], queue[0]];
        }
        messageQueueRef.current = queue;
      }
      const messageIndex = messageQueueRef.current.shift()!;
      lastMessageRef.current = messageIndex;
      title = MILESTONE_MESSAGES[messageIndex];
      const progressMessages = [
        `Parabéns, você é fera! Acabou de atingir ${count} cartões lidos!`,
        `Meus parabéns! Você já estudou ${count} cartões nesta rodada!`,
        `Incrível! Você acabou de completar ${count} cartões!`,
        `Mais uma vitória: ${count} cartões concluídos!`,
        `Você já praticou ${count} cartões. Continue assim!`
      ];
      description = progressMessages[(count / MILESTONE_INTERVAL - 1) % progressMessages.length];
    }
    setCelebrationMessage({ title, description });
    celebrateCompletedSession(`daily-phrases:presentation:${finalCard ? "finished" : count}`, title, description);
    celebrationTimerRef.current = setTimeout(() => {
      celebrationTimerRef.current = null;

      remainingRef.current = slideDurationMs;
      setRemaining(remainingRef.current);
      deadlineRef.current = null;
      if (finalCard) persistProgress({ count: 0, seen: new Set() });
      setIndex(shuffle ? pickNext() : finalCard ? 0 : noRepeat ? nextUnseenIndex(cards, historyRef.current?.progress.seen ?? new Set(), indexRef.current) : (indexRef.current + 1) % cards.length);
      celebrationRef.current = false;
      setCelebrating(false);
      setCelebrationMessage(null);
    }, CELEBRATION_MS);
  }, [cards, resetSlide, stopAudio, shuffle, noRepeat, pickNext]);

  const previous = useCallback(() => {
    if (celebrationRef.current || !cards.length) return;
    resetSlide(shuffle ? pickNext() : noRepeat ? previousUnseenIndex(cards, historyRef.current?.progress.seen ?? new Set(), indexRef.current) : (indexRef.current - 1 + cards.length) % cards.length);
  }, [cards.length, resetSlide, shuffle, pickNext]);

  const toggleShuffle = useCallback(() => {
    if (celebrationRef.current) return;
    resetSlide(0);
    onToggleShuffle();
  }, [onToggleShuffle, resetSlide]);

  const toggleSlideLock = useCallback(() => {
    // Only block automatic navigation; keep the timer and current audio untouched.
    slideLockedRef.current = !slideLockedRef.current;
    setSlideLocked(slideLockedRef.current);
  }, []);

  const togglePause = useCallback(() => {
    setPaused(value => {
      if (!value) {
        if (deadlineRef.current !== null) remainingRef.current = Math.max(0, deadlineRef.current - Date.now());
        deadlineRef.current = null;
        stopAudio();
      }
      return !value;
    });
  }, [stopAudio]);

  useEffect(() => {
    return () => {
      stopAudio();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
      if (curationFeedbackTimerRef.current) clearTimeout(curationFeedbackTimerRef.current);
    };
  }, [stopAudio]);

  // Report only effective presentation time; pauses and celebration do not count.
  // Cleanup stops the tracking interval when presentation closes or unmounts.
  useEffect(() => {
    onPresentationStudyState?.(!paused && !celebrating);
    return () => onPresentationStudyState?.(false);
  }, [paused, celebrating, onPresentationStudyState]);

  // Chunks use one synchronized lifecycle for automatic playback and progress.
  // Keep navigation current without restarting playback on parent re-renders.
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const chunkSlideId = cards[index]?.id;
  const previousChunkSlideRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!resetChunkAudio) return;
    if (previousChunkSlideRef.current !== chunkSlideId) {
      previousChunkSlideRef.current = chunkSlideId;
      remainingRef.current = slideDurationMs;
      setRemaining(slideDurationMs);
      deadlineRef.current = null;
    }
    setAudioPlaybackError(false);
    if (paused || celebrating || !chunkSlideId) return;
    return startChunkPresentationCycle({
      durationMs: slideDurationMs,
      audioEnabled,
      audioStartTimerRef,
      deadlineRef,
      remainingRef,
      isCurrent: () => indexRef.current === index &&
        audioSourceRef.current.cards[index]?.id === chunkSlideId &&
        audioSourceRef.current.audioEnabled === audioEnabled &&
        !pausedRef.current && !celebrationRef.current,
      isLocked: () => slideLockedRef.current,
      stopAudio,
      speak,
      onRemaining: setRemaining,
      onAdvance: () => advanceRef.current()
    });
  }, [resetChunkAudio, index, chunkSlideId, chunkSlideRevision, paused, celebrating, audioEnabled, slideDurationMs, stopAudio, speak]);

  // A slide transition owns its playback lifecycle. Cancel the previous phrase
  // before scheduling the next one, and never let an obsolete timer start audio.
  useEffect(() => {
    if (resetChunkAudio) return;
    stopAudio();
    setAudioPlaybackError(false);
    if (paused || celebrating || !audioEnabled) return;
    const slideIndex = index;
    audioStartTimerRef.current = setTimeout(() => {
      audioStartTimerRef.current = null;
      if (indexRef.current !== slideIndex || pausedRef.current || celebrationRef.current) return;
      speak();
    }, AUDIO_START_DELAY_MS);
    return stopAudio;
  }, [resetChunkAudio, index, paused, celebrating, audioEnabled, speak, stopAudio]);

  useEffect(() => {
    if (resetChunkAudio) return;
    if (paused || celebrating) { deadlineRef.current = null; return; }
    deadlineRef.current = Date.now() + remainingRef.current;
    const interval = setInterval(() => {
      if (deadlineRef.current === null) return;
      const left = Math.max(0, deadlineRef.current - Date.now());
      setRemaining(left);
      if (left === 0) {
        if (slideLockedRef.current) {
          // Repeat the same phrase at the configured slide interval, including its Cedar/TTS audio.
          // Keep the same slide and timer effect; never reset the presentation or cancel
          // audio merely because the lock was toggled.
          remainingRef.current = slideDurationMs;
          deadlineRef.current = Date.now() + remainingRef.current;
          setRemaining(remainingRef.current);
          if (audioStartTimerRef.current !== null) clearTimeout(audioStartTimerRef.current);
          audioStartTimerRef.current = setTimeout(() => {
            audioStartTimerRef.current = null;
            if (!pausedRef.current && !celebrationRef.current && slideLockedRef.current) speak();
          }, AUDIO_START_DELAY_MS);
        } else {
          clearInterval(interval);
          deadlineRef.current = null;
          advance();
        }
      }
    }, 100);
    return () => {
      clearInterval(interval);
      if (deadlineRef.current !== null) {
        remainingRef.current = Math.max(0, deadlineRef.current - Date.now());
        deadlineRef.current = null;
      }
    };
  }, [resetChunkAudio, index, paused, celebrating, advance, speak]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        setPaused(true);
        stopAudio();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [stopAudio]);

  useEffect(() => {
    let cancelled = false;
    const requestWakeLock = async () => {
      if (paused || document.hidden) return;
      try {
        const lock = await (navigator as WakeLockNavigator).wakeLock?.request("screen");
        if (!lock) return;
        if (cancelled) await lock.release();
        else wakeLockRef.current = lock;
      } catch { /* Not supported or denied; presentation remains usable */ }
    };
    void requestWakeLock();
    return () => {
      cancelled = true;
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) void lock.release().catch(() => {});
    };
  }, [paused]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose(indexRef.current);
      else if (event.key === "ArrowRight") { event.preventDefault(); advance(); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); previous(); }
      else if (event.key === " ") { event.preventDefault(); togglePause(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, previous, togglePause, onClose]);

  const card = cards[index];
  if (!card) return null;
  return (
    <div className="daily-presentation" role="dialog" aria-modal="true" aria-label="BEJ Modo Apresentação">
      <div className="daily-presentation-top">
        <span className="daily-presentation-brand"><PresentationIcon name="presentation" /> BEJ · Apresentação</span>
        <div className="daily-presentation-badges">
          <span className="daily-presentation-shown-count" aria-label={"Cartões apresentados neste filtro: " + shownCount} title={"Cartões apresentados neste filtro: " + shownCount}><PresentationIcon name="noRepeat" />{shownCount}</span>
          {card.level && <span className="daily-presentation-level">{card.level}</span>}
          {card.isExample && <span className="daily-presentation-level" title="Exemplo" aria-label="Exemplo">E</span>}
        </div>
      </div>
      <div className="daily-presentation-slide">
        <div className="bej-presentation-clock-position"><PresentationStudyClock /></div>
        {authorMode && !card.storyParagraph && (
          <div className="daily-presentation-curation" aria-label="Fila de curadoria do Author">
            <button type="button" className={curationIds.includes(card.intentionId) ? "is-marked" : ""} onClick={() => toggleCuration(card.intentionId)} aria-pressed={curationIds.includes(card.intentionId)} aria-label={curationIds.includes(card.intentionId) ? "Remover intenção da fila de curadoria" : "Adicionar intenção à fila de curadoria"} title="Marcar ou desmarcar intenção para curadoria">
              <PresentationIcon name={curationFeedback === "marked" || curationFeedback === "unmarked" ? "check" : "trash"} />
              <span className="daily-presentation-curation-count">{curationIds.length}</span>
            </button>
            <button type="button" disabled={!curationIds.length} onClick={() => { void copyCuration(); }} aria-label="Copiar IDs da fila de curadoria" title="Copiar IDs da curadoria em JSON"><PresentationIcon name={curationFeedback === "copied" ? "check" : "copy"} /></button>
            <button type="button" disabled={!curationIds.length} onClick={clearCuration} aria-label="Limpar fila de curadoria após concluir revisão" title="Limpar lista após concluir a curadoria (com confirmação)"><PresentationIcon name="clear" /></button>
            <span className="daily-presentation-curation-feedback" role="status" aria-live="polite">{curationFeedback === "marked" ? "Adicionada" : curationFeedback === "unmarked" ? "Removida" : curationFeedback === "copied" ? "Copiada" : curationFeedback === "cleared" ? "Lista limpa" : curationFeedback === "error" ? "Não foi possível salvar ou copiar" : ""}</span>
          </div>
        )}
        <span className="daily-presentation-caption">{LANGUAGES[language].flag} IDIOMA ESTUDADO</span>
        <h2 lang={language} className={largeOriginFont ? "is-large-studied-font" : undefined}>{card.target}</h2>
        <div className="daily-presentation-divider" />
        <span className="daily-presentation-caption daily-presentation-origin">{LANGUAGES[sourceLanguage].flag} IDIOMA DE ORIGEM</span>
        <p lang={sourceLanguage} className={largeOriginFont ? "is-large-origin-font" : undefined}>{card.source}</p>
      </div>
      {paused && !celebrating && !card.storyParagraph && (
        <div className="daily-presentation-paused-actions" aria-label="Ações de estudo durante a pausa">
          {presentationKind === "daily-phrases" ? <DailyPhraseCardActions
            key={card.id}
            item={card.item}
            id={card.id}
            target={card.target}
            source={card.source}
            language={language}
            sourceLanguage={sourceLanguage}
            onShowDetails={item => { stopAudio(); onShowDetails(item, indexRef.current); }}
            onSpeak={() => { stopAudio(); void playNeuralExampleAudio({ example: card.audioExample, language }); }}
            favorite={card.favorite}
            onToggleFavorite={() => onToggleFavorite(card.item, card.id)}
          /> : <div className="daily-presentation-chunk-actions" aria-label="Ações do chunk durante a pausa">
            <button type="button" onClick={() => { stopAudio(); onShowDetails(card.item, indexRef.current); }} aria-label="Ver detalhes do chunk" title="Detalhes"><PresentationIcon name="details" /></button>
            <button type="button" onClick={() => { stopAudio(); if (resetChunkAudio) speak(true); else void playNeuralExampleAudio({ example: card.audioExample, language }); }} aria-label="Reproduzir áudio do chunk" title="Ouvir"><PresentationIcon name="volume" /></button>
            <button type="button" onClick={() => onToggleFavorite(card.item, card.id)} aria-label={card.favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"} aria-pressed={card.favorite} title="Favorito"><PresentationIcon name="star" /></button>
          </div>}
        </div>
      )}
      {celebrating && celebrationMessage && (
        <div className="daily-presentation-milestone" role="status" aria-live="polite">
          <span className="daily-presentation-milestone-symbol" aria-hidden="true">🎉 🏆 🎊</span>
          <strong>{celebrationMessage.title}</strong>
          <p>{celebrationMessage.description}</p>
        </div>
      )}
      <div className={`daily-presentation-controls ${controlsVisible ? "is-visible" : ""}`}>
        <span className="daily-presentation-count">{index + 1} / {cards.length}</span>
        <div className="daily-presentation-buttons">
          <button type="button" onClick={previous} aria-label="Slide anterior" title="Anterior"><PresentationIcon name="previous" /></button>
          <button type="button" onClick={togglePause} aria-label={paused ? "Continuar" : "Pausar"} title={paused ? "Continuar" : "Pausar"}><PresentationIcon name={paused ? "play" : "pause"} /></button>
          <button type="button" onClick={advance} aria-label="Próximo slide" title="Próximo"><PresentationIcon name="next" /></button>
          <button type="button" className={slideLocked ? "is-slide-locked" : ""} onClick={toggleSlideLock} aria-label={slideLocked ? "Destravar frase e retomar avanço automático" : "Travar frase atual"} aria-pressed={slideLocked} title={slideLocked ? "Frase travada · destravar" : "Travar frase"}><PresentationIcon name={slideLocked ? "lockClosed" : "lockOpen"} /></button>
          <button type="button" onClick={() => { setAudioEnabled(v => !v); stopAudio(); setAudioPlaybackError(false); }} aria-label={audioEnabled ? "Desativar áudio automático" : "Ativar áudio automático"} aria-pressed={audioEnabled} title="Áudio automático"><PresentationIcon name={audioEnabled ? "volume" : "muted"} /></button>
          {audioEnabled && audioPlaybackError && <button type="button" onClick={() => speak()} aria-label="Tentar reproduzir o áudio novamente" title="Reproduzir áudio novamente"><PresentationIcon name="volume" /></button>}
          <button type="button" className={noRepeat ? "is-shuffle-active" : ""} onClick={toggleNoRepeat} aria-label={noRepeat ? "Desativar não repetir" : "Ativar não repetir"} aria-pressed={noRepeat} title={noRepeat ? "Não repetir ligado" : "Permitir repetições"}><PresentationIcon name="noRepeat" /></button>
          <button type="button" className={shuffle ? "is-shuffle-active" : ""} onClick={toggleShuffle} aria-label={shuffle ? "Desativar modo aleatório" : "Ativar modo aleatório"} aria-pressed={shuffle} title={shuffle ? "Modo aleatório ligado" : "Modo aleatório desligado"}><ShuffleIcon /></button>
          <button type="button" className={`daily-font-toggle${largeOriginFont ? " is-font-active" : ""}`} onClick={() => setLargeOriginFont(value => !value)} aria-label={largeOriginFont ? "Restaurar tamanho das duas frases" : "Ampliar tamanho das duas frases"} aria-pressed={largeOriginFont} title={largeOriginFont ? "Restaurar fontes" : "Ampliar as duas frases"}><PresentationIcon name="fontSize" /></button>
          <button type="button" onClick={() => setControlsVisible(false)} aria-label="Ocultar controles" title="Ocultar controles"><PresentationIcon name="eyeOff" /></button>
          <button type="button" onClick={() => onClose(indexRef.current)} aria-label="Sair da apresentação" title="Sair da apresentação"><PresentationIcon name="exit" /></button>
        </div>
        {resetChunkAudio && audioEnabled && !celebrating && playedSource && playedSource.cardId === card.id && (
          <span className="daily-presentation-time" title={playedSource.source.type === "mp3" ? "Gravação MP3 reproduzida" : playedSource.source.reason === "mp3-failed" ? "Falha ao iniciar o MP3; reprodução alternativa" : "Sem gravação MP3 cadastrada para a voz selecionada"}>
            {playedSource.source.type === "mp3" ? `${playedSource.source.voice === "cedar" ? "Cedar" : "Marin"} · MP3` : playedSource.source.reason === "mp3-failed" ? "Sintetizador · falha no MP3" : "Sintetizador · sem MP3"}
          </span>
        )}
        {audioEnabled && audioPlaybackError && <span role="status" className="daily-presentation-time">Áudio não iniciado · toque no alto-falante para tentar novamente</span>}
        <span className="daily-presentation-time">{paused ? "Pausado" : celebrating ? "Parabéns!" : `${Math.ceil(remaining / 1000)}s`}</span>
      </div>
      <div className="daily-presentation-progress" aria-hidden="true">
        <div style={{ width: `${(1 - remaining / (slideDurationMs)) * 100}%` }} />
      </div>
      {controlsVisible ? <button className="daily-presentation-exit is-visible" type="button" onClick={() => onClose(indexRef.current)} aria-label="Fechar apresentação" title="Fechar apresentação"><PresentationIcon name="close" /></button> : <button className="daily-presentation-show-controls" type="button" onClick={() => setControlsVisible(true)} aria-label="Mostrar controles" title="Mostrar controles"><PresentationIcon name="eye" /></button>}
    </div>
  );
}
