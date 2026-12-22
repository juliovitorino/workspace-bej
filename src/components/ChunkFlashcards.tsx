import { DailyPhrasesPresentation, type PresentationCard } from "../features/daily-phrases/DailyPhrasesPresentation";
import type { HashmapExampleV4 } from "../types/hashmap";
import { DailyPhraseButton } from "../features/daily-phrases/DailyPhraseButton";
import { useExampleAudio } from "../features/study/useExampleAudio";
import { preparePresentationMedia, disposePresentationMedia } from "../features/study/neuralExampleAudio";
import { studyTracker } from "../features/study/studyTrackingService";
import { roundKey, readRound, reconcileRound, finishRound, presentItem } from "../utils/learningRound";
import { cancelStudyAudio } from "../features/study/studyAudio";
import { useStudyReading } from "../features/study/useStudyReading";
import { favoriteStudyItems, type FavoriteStudyItem } from "../utils/favoriteStudyItems";
import { walkingStudyItems, type WalkingContentType } from "../utils/walkingStudyItems";
import { t, languageName as localizedLanguageName } from "../i18n";
import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MentalIntention } from "../types/hashmap";
import { isAuthorMode } from "../utils/authorMode";
import { LANGUAGES, type SourceLanguage, type StudentLanguage } from "../config/languages";
import { isMobileDevice } from "../utils/mobileDevice";
import { WalkingMode } from "./WalkingMode";
import { eligibleChunks, type ChunkLevel } from "../utils/chunkEligibility";
import { ChunkLevelSelect } from "./ChunkLevelSelect";
import type { FavoriteChunk } from "../utils/favoriteChunks";
import type { WalkingSummary } from "../utils/walkingSession";
import { FavoriteChunkButton } from "./FavoriteChunkButton";
import { WalkingSessionSummary } from "./WalkingSessionSummary";
import { GoogleTranslateIcon } from "./GoogleTranslateIcon";
import { ShareStudyButton, studyShareText } from "./ShareStudyButton";
import { createStudyDeepLink } from "../utils/studyDeepLink";
import { CHUNK_LIKES_CHANGED, CHUNK_LIKES_KEY, chunkLikeTotal, incrementChunkLike, readChunkLikes } from "../utils/chunkLikes";
import { deviceId } from "../features/study/studyDriveSync";
import { celebrateAchievement, celebrateFlashcardMilestone, recordPracticedChunk } from "../utils/achievements";

const NO_FAVORITES: FavoriteChunk[] = [];

interface ChunkFlashcardsProps {
  onStudyState?: (active: boolean, mode?: "manual" | "walking") => void;
  mode?: "all" | "favorites";
  favorites?: FavoriteChunk[];
  onToggleFavorite?: (id: string, type?: "example") => void;
  onBackToAll?: () => void;
  studyChunk?: MentalIntention;
  intentions: MentalIntention[];
  deepLinkId?: string;
  language: StudentLanguage;
  sourceLanguage: SourceLanguage;
  onWalkingChange: (active: boolean) => void;
  onShowDetails: (intention: MentalIntention) => void;
  onBasicTraining: (intention: MentalIntention) => void;
  onAdvancedTraining: (intention: MentalIntention) => void;
}

function formatStudyTime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export function ChunkFlashcards({
  onStudyState,
  mode = "all",
  favorites = NO_FAVORITES,
  onToggleFavorite,
  onBackToAll,
  studyChunk,
  intentions,
  deepLinkId,
  language,
  sourceLanguage,
  onWalkingChange,
  onShowDetails
}: ChunkFlashcardsProps) {
  const { t } = useTranslation();
  const authorMode = isAuthorMode();
  const { playback, play } = useExampleAudio();
  const [walking, setWalking] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const presentationMediaRef = useRef<HTMLAudioElement | null>(null);
  function startPresentation() {
    cancelStudyAudio();
    disposePresentationMedia(presentationMediaRef.current);
    presentationMediaRef.current = preparePresentationMedia();
    setPresenting(true);
  }
  function closePresentation() {
    cancelStudyAudio();
    disposePresentationMedia(presentationMediaRef.current);
    presentationMediaRef.current = null;
    setPresenting(false);
  }
  const [presentationShuffle, setPresentationShuffle] = useState(false);
  const reportPresentationStudyState = useCallback((active: boolean) => {
    onStudyState?.(active, "manual");
  }, [onStudyState]);
  const [walkingContentType, setWalkingContentType] = useState<WalkingContentType>(() => {
    const saved = localStorage.getItem("bej-walking-content-type");
    return saved === "chunk" || saved === "example" ? saved : "both";
  });
  const [walkingCurrentId, setWalkingCurrentId] = useState<string | null>(null);
  const [walkingDrawnIds, setWalkingDrawnIds] = useState<string[]>([]);
  const [walkingRound, setWalkingRound] = useState(1);
  const [walkingSummary, setWalkingSummary] = useState<WalkingSummary | null>(null);
  const [level, setLevel] = useState<ChunkLevel>("all");
  const [mobile, setMobile] = useState(isMobileDevice);
  useEffect(() => {
    const update = () => setMobile(isMobileDevice());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useEffect(() => {
    onWalkingChange(walking);
    return () => onWalkingChange(false);
  }, [walking, onWalkingChange]);

  // O autor escolhe explicitamente quais intenções são chunks completos.
  const chunks = useMemo(
    () => mode === "all" ? eligibleChunks(intentions, level) : favoriteStudyItems(intentions, favorites, language, level),
    [intentions, level, mode, favorites, language]
  );

  const presentationCards = useMemo<PresentationCard[]>(() => chunks.map(chunk => {
    const favorite = chunk as FavoriteStudyItem;
    const origin = favorite.origin ?? chunk;
    const favoriteId = favorite.favoriteId ?? chunk.id;
    const favoriteType = favorite.favoriteType;
    const target = chunk.targetIntention ?? chunk.english;
    // Favorites can represent either an entire intention or one specific example.
    // Keep the registered MP3 metadata when the card is an example; synthesize
    // the intention text only when there is no matching recorded example.
    const isDisplayedExample = (example: HashmapExampleV4 & { en?: string }) =>
      (example.exampleItem || example.en || "").trim() === target.trim();
    // Explicit example favorites retain their catalog UUID even when two
    // examples have identical text.
    const matches = chunk.examples?.filter(isDisplayedExample) ?? [];
    const matchedExample = favoriteType === "example"
      ? matches.find(example => example.id === favoriteId)
      : matches.find(example => example.mp3?.cedar || example.mp3?.marin) ?? matches[0];
    const audioExample: HashmapExampleV4 = matchedExample
      ? { ...matchedExample, exampleItem: matchedExample.exampleItem || matchedExample.en || target }
      : { id: chunk.id, exampleItem: target, intent: "" } as HashmapExampleV4;
    return { id: chunk.id, intentionId: origin.id, isExample: favoriteType === "example", source: chunk.intention,
      target, level: chunk.level ?? chunk.englishLevel, audioExample, item: origin,
      favorite: favorites.some(entry => entry.id === favoriteId && entry.type === favoriteType && entry.language === language) };
  }), [chunks, favorites, language]);
  const walkingPoolFor = (type: WalkingContentType, nextLevel: ChunkLevel) =>
    walkingStudyItems(intentions, favorites, language, mode, nextLevel, type);
  const walkingChunks = useMemo(() => walkingPoolFor(walkingContentType, level),
    [intentions, favorites, language, mode, level, walkingContentType]);
  const walkingAllEligible = useMemo(() => walkingPoolFor(walkingContentType, "all"),
    [intentions, favorites, language, mode, walkingContentType]);
  const walkingKeyFor = (type: WalkingContentType) =>
    roundKey(language, `${mode === "all" ? "walking-chunks" : "walking-favorites"}-${type}`);
  const walkingPersistenceKey = walkingKeyFor(walkingContentType);
  const persistenceKey = roundKey(language, mode === "all" ? "chunk-flashcards" : "favorite-chunks");
  const allEligible = useMemo(() => mode === "all" ? eligibleChunks(intentions, "all") : favoriteStudyItems(intentions, favorites, language, "all"), [intentions, favorites, language, mode]);

  // Estado da rodada em memória: cada ID só pode ser sorteado uma vez.
  const [drawnIds, setDrawnIds] = useState<string[]>([]);
  const [round, setRound] = useState(1);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [copiedChunkId, setCopiedChunkId] = useState<string | null>(null);
  const [copiedIntentionId, setCopiedIntentionId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [likes, setLikes] = useState(() => { try { return readChunkLikes(); } catch { return {}; } });
  const [likeError, setLikeError] = useState<string | null>(null);
  useEffect(() => {
    const refresh = () => {
      try { setLikes(readChunkLikes()); setLikeError(null); }
      catch { setLikeError(t("flashcards.couldNotSaveLike")); }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === CHUNK_LIKES_KEY) refresh(); };
    refresh();
    window.addEventListener(CHUNK_LIKES_CHANGED, refresh);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener(CHUNK_LIKES_CHANGED, refresh); window.removeEventListener("storage", onStorage); };
  }, [t]);
  const previousStudySet = useRef({ intentions, language, mode });
  const presentedInSession = useRef(0);
  const copyFeedbackTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // O feedback desaparece sozinho e novas cópias reiniciam o prazo.
  function showCopyFeedback(type: "chunk" | "id", id: string) {
    if (copyFeedbackTimeout.current !== null) clearTimeout(copyFeedbackTimeout.current);
    setCopiedChunkId(type === "chunk" ? id : null);
    setCopiedIntentionId(type === "id" ? id : null);
    copyFeedbackTimeout.current = setTimeout(() => {
      setCopiedChunkId(null);
      setCopiedIntentionId(null);
      copyFeedbackTimeout.current = null;
    }, 1500);
  }

  useEffect(() => {
    return () => {
      if (copyFeedbackTimeout.current !== null) clearTimeout(copyFeedbackTimeout.current);
    };
  }, []);

  // Cronômetro: tempo de estudo efetivo, descontando todas as pausas.
  // Timestamps evitam perda de precisão quando a aba fica em segundo plano.
  const [studyStartedAt, setStudyStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isStudyTimeVisible, setIsStudyTimeVisible] = useState(false);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [totalPausedMs, setTotalPausedMs] = useState(0);

  useEffect(() => {
    if (studyStartedAt === null) return;

    const refreshElapsed = () => {
      // Quando pausado, usa o instante da pausa para congelar o contador.
      const end = pausedAt ?? Date.now();
      setElapsedSeconds(Math.max(0, Math.floor((end - studyStartedAt - totalPausedMs) / 1000)));
    };

    refreshElapsed();
    if (pausedAt !== null) return; // Nenhum intervalo rodando durante a pausa.

    const intervalId = window.setInterval(refreshElapsed, 1000);
    return () => window.clearInterval(intervalId);
  }, [studyStartedAt, pausedAt, totalPausedMs]);

  function toggleStudyPause() {
    if (studyStartedAt === null) return;

    if (pausedAt === null) {
      const now = Date.now();
      setElapsedSeconds(Math.max(0, Math.floor((now - studyStartedAt - totalPausedMs) / 1000)));
      setPausedAt(now);
    } else {
      // A pausa não entra na duração total, mesmo após várias horas.
      setTotalPausedMs((previous) => previous + (Date.now() - pausedAt));
      setPausedAt(null);
    }
  }

  useEffect(() => {
    setAudioError(null);
    try {
      const saved = readRound(persistenceKey);
      setDrawnIds(saved.presentedItemIds); setRound(saved.round);
    } catch { setAudioError(t("study.errors.storage")); }
    setCurrentId(null);
    if (copyFeedbackTimeout.current !== null) clearTimeout(copyFeedbackTimeout.current);
    setCopiedChunkId(null);
    setCopiedIntentionId(null);
    setCopyError(null);
    setStudyStartedAt(null);
    setElapsedSeconds(0);
    setIsStudyTimeVisible(false);
    setPausedAt(null);
    setTotalPausedMs(0);
    setWalkingSummary(null);
    setWalkingCurrentId(null);
    setWalkingDrawnIds([]);
    setWalkingRound(1);
  }, [intentions, language, mode]);

  const deepLinkApplied = useRef(false);
  useEffect(() => {
    if (!deepLinkId || deepLinkApplied.current || !intentions.length) return;
    deepLinkApplied.current = true;
    const match = eligibleChunks(intentions, "all").find(item => item.id === deepLinkId);
    if (match) {
      setLevel("all");
      setCurrentId(match.id);
    } else setAudioError("Este chunk não está disponível no catálogo. Explore outros flashcards.");
  }, [deepLinkId, intentions]);

  useEffect(() => {
    const previous = previousStudySet.current;
    previousStudySet.current = { intentions, language, mode };
    // A different catalog/language starts a session; editing favorites does not.
    if (previous.intentions !== intentions || previous.language !== language || previous.mode !== mode) return;
    const ids = new Set(chunks.map(item => item.id));
    if (!walking && currentId !== null && !ids.has(currentId)) {
      if (mode === "favorites" && chunks.length > 0) {
        nextChunk(chunks);
        return;
      }
      if (mode === "favorites" && chunks.length === 0) {
        cancelStudyAudio();
        if (studyStartedAt !== null) {
          setElapsedSeconds(Math.max(0, Math.floor(((pausedAt ?? Date.now()) - studyStartedAt - totalPausedMs) / 1000)));
          setStudyStartedAt(null);
          setPausedAt(null);
          setTotalPausedMs(0);
        }
      }
      setCurrentId(null);
    }

  }, [chunks, walking, mode]);

  // Caminhada e apresentação gerenciam seu próprio áudio. O cartão manual
  // não pode cancelar a fala desses modos ao trocar currentId ou catálogo.
  useEffect(() => {
    if (!walking && !presenting) cancelStudyAudio();
  }, [language, sourceLanguage, currentId, studyChunk, walking, presenting]);

  const retainedWalkingChunk = useRef<MentalIntention | null>(null);
  const activeCurrentId = walking ? walkingCurrentId : currentId;
  const currentChunk = studyChunk ?? (walking ? walkingChunks : chunks).find((item) => item.id === activeCurrentId) ??
    (walking && retainedWalkingChunk.current?.id === activeCurrentId ? retainedWalkingChunk.current : null);
  if (currentChunk) retainedWalkingChunk.current = currentChunk;
  const likeCount = currentChunk ? chunkLikeTotal(likes, language, currentChunk.id) : 0;
  const studyItem = currentChunk as FavoriteStudyItem | null;
  const favoriteId = studyItem?.favoriteId ?? currentChunk?.id;
  const favoriteType = studyItem?.favoriteType;
  const origin = studyItem?.origin ?? currentChunk;
  useEffect(() => {
    if (studyChunk || walking || presenting) return;
    onStudyState?.(studyStartedAt !== null && pausedAt === null && chunks.length > 0, "manual");
    return () => onStudyState?.(false, "manual");
  }, [studyChunk, walking, presenting, studyStartedAt, pausedAt, chunks.length > 0, onStudyState]);
  const activePool = walking ? walkingChunks : chunks;
  const activeDrawnIds = walking ? walkingDrawnIds : drawnIds;
  const activeEligible = walking ? walkingAllEligible : allEligible;
  const total = activePool.length;
  const shownCount = activePool.filter(item => activeDrawnIds.includes(item.id)).length;
  const completed = activeEligible.length > 0 &&
    activeEligible.every(item => activeDrawnIds.includes(item.id));
  const shownHistory = activeDrawnIds.filter(id => activePool.some(item => item.id === id));
  const position = activeCurrentId === null ? 0 : Math.min(total, shownCount + (activeDrawnIds.includes(activeCurrentId) ? 0 : 1));

  function nextChunk(pool: MentalIntention[] = chunks) {
    cancelStudyAudio();
    if (pool.length === 0) {

      setCurrentId(null);
      return;
    }
    // Inicia no primeiro chunk; uma nova rodada não zera a sessão.
    if (studyStartedAt === null) setStudyStartedAt(Date.now());
    setAudioError(null);
    if (copyFeedbackTimeout.current !== null) clearTimeout(copyFeedbackTimeout.current);
    setCopiedChunkId(null);
    setCopiedIntentionId(null);
    setCopyError(null);

    try {
      studyTracker.requireControl();
      const state = finishRound(persistenceKey, pool.map(item => item.id), allEligible.map(item => item.id));
      let candidates = pool.filter(item => !state.presentedItemIds.includes(item.id));
      // Se o nível escolhido se esgotar, preservar os demais IDs da rodada.
      // No modo caminhada, continuar automaticamente pelo catálogo completo
      // para não deixar o aluno sem áudio com o telefone no bolso.
      if (!candidates.length && walking && pool.length > 0 &&
          state.presentedItemIds.length < allEligible.length) {
        candidates = allEligible.filter(item => !state.presentedItemIds.includes(item.id));
        setLevel("all");
      }
      if (!candidates.length) { setCurrentId(null); return; }
      const selected = candidates[Math.floor(Math.random() * candidates.length)];
      setRound(state.round); setDrawnIds(state.presentedItemIds); setCurrentId(selected.id);
    } catch (error) { setAudioError(t(error instanceof Error && "code" in error && error.code === "otherTab" ? "study.errors.otherTab" : "study.errors.storage")); }
  }

  function nextWalkingChunk(
    pool: MentalIntention[] = walkingChunks,
    key: string = walkingPersistenceKey,
    eligible: MentalIntention[] = walkingAllEligible,
    allowLevelFallback = true
  ) {
    cancelStudyAudio();
    if (!pool.length) { setWalkingCurrentId(null); return; }
    try {
      studyTracker.requireControl();
      const state = finishRound(key, pool.map(item => item.id), eligible.map(item => item.id));
      let candidates = pool.filter(item => !state.presentedItemIds.includes(item.id));
      if (!candidates.length && allowLevelFallback && level !== "all" &&
          state.presentedItemIds.length < eligible.length) {
        candidates = eligible.filter(item => !state.presentedItemIds.includes(item.id));
        setLevel("all");
      }
      if (!candidates.length) { setWalkingCurrentId(null); return; }
      const selected = candidates[Math.floor(Math.random() * candidates.length)];
      setWalkingRound(state.round);
      setWalkingDrawnIds(state.presentedItemIds);
      setWalkingCurrentId(selected.id);
    } catch (error) {
      setAudioError(t(error instanceof Error && "code" in error && error.code === "otherTab" ? "study.errors.otherTab" : "study.errors.storage"));
    }
  }

  function changeWalkingContentType(nextType: WalkingContentType) {
    if (nextType === walkingContentType) return;
    localStorage.setItem("bej-walking-content-type", nextType);
    setWalkingContentType(nextType);
    // Each filter has its own round; never mix example IDs with chunk IDs.
    nextWalkingChunk(walkingPoolFor(nextType, level), walkingKeyFor(nextType),
      walkingPoolFor(nextType, "all"), false);
  }

  function recordPresentation() {
    if (!currentChunk || studyChunk) return;
    studyTracker.requireControl();
    // Count only a new presentation in the active round, not replays or navigation to previous cards.
    const key = walking ? walkingPersistenceKey : persistenceKey;
    const eligible = walking ? walkingAllEligible : allEligible;
    const alreadyPresented = readRound(key).presentedItemIds.includes(currentChunk.id);
    const state = presentItem(key, eligible.map(item => item.id), currentChunk.id);
    if (walking) {
      setWalkingDrawnIds(state.presentedItemIds); setWalkingRound(state.round);
    } else {
      setDrawnIds(state.presentedItemIds); setRound(state.round);
    }
    if (!alreadyPresented && state.presentedItemIds.includes(currentChunk.id)) {
      presentedInSession.current += 1;
      celebrateFlashcardMilestone("chunks", presentedInSession.current);
    }
    // Count a chunk once per language, regardless of manual/favorite/walking mode.
    // Example cards are not chunks and do not advance this milestone.
    if (favoriteType !== "example") recordPracticedChunk(language, favoriteId ?? currentChunk.id);
  }
  useEffect(() => {
    if (!walking && currentChunk && !studyChunk) {
      try { recordPresentation(); } catch { setCurrentId(null); }
    }
  }, [currentId, walking, persistenceKey]);
  useEffect(() => {
    const refresh = () => {
      try {
        const state = reconcileRound(persistenceKey, allEligible.map(item => item.id));
        setDrawnIds(state.presentedItemIds); setRound(state.round);
      } catch { setAudioError(t("study.errors.storage")); }
    };
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("bej-learning-round-changed", refresh);
    return () => { window.removeEventListener("storage", refresh); window.removeEventListener("bej-learning-round-changed", refresh); };
  }, [persistenceKey, allEligible]);

  function changeLevel(nextLevel: ChunkLevel) {
    if (nextLevel === level) return;
    cancelStudyAudio();
    setLevel(nextLevel);
    setAudioError(null);
    setCopiedChunkId(null);
    setCopiedIntentionId(null);
    setCopyError(null);
    if (copyFeedbackTimeout.current !== null) clearTimeout(copyFeedbackTimeout.current);
    // Keep persisted progress while selecting within the new level.
    if (walking) nextWalkingChunk(walkingPoolFor(walkingContentType, nextLevel), walkingPersistenceKey, walkingAllEligible, false);
    else if (currentId !== null) nextChunk(mode === "all" ? eligibleChunks(intentions, nextLevel) : favoriteStudyItems(intentions, favorites, language, nextLevel));
    else setCurrentId(null);
  }

  // Reutiliza a mesma estratégia de cópia para o texto do chunk e seu ID.
  async function copyText(text: string): Promise<void> {
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        // Alguns navegadores bloqueiam a API; tenta o método alternativo.
      }
    }

    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.pointerEvents = "none";
      document.body.appendChild(textarea);
      try {
        textarea.focus();
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        if (!document.execCommand("copy")) throw new Error(t("flashcards.copyFailed"));
      } finally {
        document.body.removeChild(textarea);
      }
    }
  }

  async function copyChunk() {
    if (!currentChunk) return;
    const text = (currentChunk.targetIntention ?? currentChunk.english).trim();
    if (!text) return;

    try {
      await copyText(text);
      showCopyFeedback("chunk", currentChunk.id);
      setCopyError(null);
    } catch {
      setCopiedChunkId(null);
      setCopyError(t("flashcards.couldNotCopyTheChunkInThisBrowser"));
    }
  }

  async function copyIntentionId() {
    // Protege também a ação, não apenas a visibilidade do botão.
    if (!isAuthorMode() || !currentChunk) return;
    try {
      await copyText(origin!.id);
      showCopyFeedback("id", currentChunk.id);
      setCopyError(null);
    } catch {
      setCopiedIntentionId(null);
      setCopyError(t("flashcards.couldNotCopyTheIntentionIdInThisBrowser"));
    }
  }

  function translateChunk() {
    if (!currentChunk) return;
    const text = (currentChunk.targetIntention ?? currentChunk.english).trim();
    if (!text) return;
    const url = "https://translate.google.com/?sl=" + encodeURIComponent(language.slice(0, 2)) +
      "&tl=" + encodeURIComponent(sourceLanguage.slice(0, 2)) +
      "&text=" + encodeURIComponent(text) + "&op=translate";
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function registerLike() {
    if (!currentChunk) return;
    try {
      setLikes(incrementChunkLike(language, currentChunk.id, deviceId()));
      setLikeError(null);
    } catch { setLikeError(t("flashcards.couldNotSaveLike")); }
  }

  function speak() {
    if (!currentChunk) return;
    const text = (currentChunk.targetIntention ?? currentChunk.english).trim();
    const example = currentChunk.examples?.find(example => example.exampleItem.trim() === text);
    setAudioError(null);
    play(example ?? { id: currentChunk.id, exampleItem: text, intent: text }, language,
      () => setAudioError(t("flashcards.couldNotPlayTheAudioInThisBrowser")));
  }

  useEffect(() => {
    return () => {
      cancelStudyAudio();
      disposePresentationMedia(presentationMediaRef.current);
      presentationMediaRef.current = null;
    };
  }, []);

  const flashcard = <>
          <article className="chunk-flashcards-card" aria-live="polite">
            {currentChunk ? (
              <>
                <div className="chunk-flashcards-card-header">
                  <p className="chunk-flashcards-language">{localizedLanguageName(language)} · {language}</p>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    {onToggleFavorite && <FavoriteChunkButton
                      active={favorites.some(favorite => favorite.id === favoriteId && favorite.type === favoriteType && favorite.language === language)}
                      onToggle={() => onToggleFavorite(favoriteId!, favoriteType)} />}
                    {origin && origin.allowLanguageChunkPractice === true && (
                      <DailyPhraseButton item={origin} exampleId={origin.id} circular />
                    )}
                  </div>
                </div>
                <div className="chunk-flashcards-english-row">
                  <h3>{currentChunk.targetIntention ?? currentChunk.english}</h3>
                  <div className="chunk-flashcards-english-actions">
                    <button
                      type="button"
                      className="chunk-flashcards-speaker"
                      onClick={speak}
                      disabled={playback?.state === "loading"}
                      aria-busy={playback?.state === "loading"}
                      aria-pressed={playback?.state === "playing"}
                      aria-label={t("flashcards.listenToThePronunciationOfText", { text: (currentChunk.targetIntention ?? currentChunk.english) })}
                      title={t("flashcards.listenToPronunciationTargetlanguage", { targetLanguage: (LANGUAGES[language].name) })}
                    >
                      {playback && <span aria-hidden="true">{playback.state === "loading" ? "\u2026" : playback.state === "playing" ? "\u25a0" : "\u26a0"}</span>}
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                        <path d="M19 5a10 10 0 0 1 0 14" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="chunk-flashcards-details"
                      onClick={() => onShowDetails(origin!)}
                      aria-label={t("flashcards.viewDetailsAndExamplesOfText", { text: (currentChunk.targetIntention ?? currentChunk.english) })}
                      title={t("flashcards.viewDetailsAndMoreExamples")}
                    >
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 7v14" />
                        <path d="M3 18V5.5A2.5 2.5 0 0 1 5.5 3H8a4 4 0 0 1 4 2 4 4 0 0 1 4-2h2.5A2.5 2.5 0 0 1 21 5.5V18h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="chunk-flashcards-details"
                      onClick={() => void copyChunk()}
                      aria-label={copiedChunkId === currentChunk.id ? t("flashcards.chunkCopied") : t("flashcards.copyTextToTheClipboard", { text: (currentChunk.targetIntention ?? currentChunk.english) })}
                      title={copiedChunkId === currentChunk.id ? t("stories.copied") : t("flashcards.copyChunkInTheStudyLanguage")}
                    >
                      {copiedChunkId === currentChunk.id ? (
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m5 12 4 4L19 6" />
                        </svg>
                      ) : (
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="8" y="8" width="12" height="12" rx="2" />
                          <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                        </svg>
                      )}
                    </button>
                    <ShareStudyButton className="chunk-flashcards-details"
                      content={() => studyShareText([
                        `🌐 ${localizedLanguageName(language)}: ${(currentChunk.targetIntention ?? currentChunk.english).trim()}`,
                        `🌐 ${localizedLanguageName(sourceLanguage)}: ${currentChunk.intention.trim()}`
                      ], createStudyDeepLink({ module: "chunk", id: currentChunk.id, source: sourceLanguage, target: language }))} />
                    {authorMode && (
                      <button
                        type="button"
                        className="chunk-flashcards-details"
                        onClick={() => void copyIntentionId()}
                        aria-label={copiedIntentionId === currentChunk.id ? t("common.idCopied") : t("common.copyIntentionIdForIntention", { intention: (currentChunk.intention) })}
                        title={copiedIntentionId === currentChunk.id ? t("common.idCopied") : t("flashcards.copyIntentionIdAuthorMode")}
                      >
                        <span aria-hidden="true" style={{ fontSize: "1.25rem", lineHeight: 1 }}>
                          {copiedIntentionId === currentChunk.id ? "✓" : "🔢"}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="chunk-flashcards-details"
                      onClick={translateChunk}
                      aria-label={t("flashcards.openGoogleTranslate")}
                      title={t("flashcards.openGoogleTranslate")}
                    >
                      <GoogleTranslateIcon size={26} />
                    </button>
                    <button
                      type="button"
                      className="chunk-flashcards-details chunk-flashcards-like"
                      onClick={registerLike}
                      aria-label={t("flashcards.likeChunkWithCount", { count: likeCount })}
                      title={t("flashcards.likeChunkWithCount", { count: likeCount })}
                    >
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M7 10v12H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h3Zm0 0 4-8a3 3 0 0 1 3 3v4h5a3 3 0 0 1 2.9 3.8l-2 7A3 3 0 0 1 17 22H7" />
                      </svg>
                      <span className="chunk-flashcards-like-count" aria-hidden="true">{likeCount}</span>
                    </button>
                  </div>
                </div>
                <div className="chunk-flashcards-divider" />
                <p className="chunk-flashcards-language">{localizedLanguageName(sourceLanguage).toUpperCase()} · {sourceLanguage}</p>
                <p className="chunk-flashcards-portuguese">{currentChunk.intention}</p>

              </>
            ) : (
              <div className="chunk-flashcards-start">
                <h3>{t("flashcards.readyToPractice")}</h3>
                <p>{t("flashcards.clickStartToDrawTheFirstChunk")}</p>
              </div>
            )}
          </article>

          {audioError && <p className="chunk-flashcards-audio-error" role="alert">{audioError}</p>}
          {copyError && <p className="chunk-flashcards-audio-error" role="alert">{copyError}</p>}
          {likeError && <p className="chunk-flashcards-audio-error" role="alert">{likeError}</p>}
          {(currentChunk !== null && (copiedChunkId === currentChunk.id || (authorMode && copiedIntentionId === currentChunk.id))) && (
            <p
              role="status"
              style={{
                position: "fixed", bottom: "1.25rem", right: "1.25rem",
                zIndex: 1000, margin: 0, padding: "0.65rem 1rem",
                borderRadius: "0.65rem", background: "var(--text)",
                color: "var(--on-accent)", fontWeight: 600,
                boxShadow: "0 4px 14px rgba(0,0,0,0.22)"
              }}
            >
              {copiedChunkId === currentChunk?.id ? "✓ " + t("flashcards.englishChunkCopied") : "✓ " + t("flashcards.intentionIdCopied")}
            </p>
          )}
  </>;

  if (studyChunk) return flashcard;

  if (walking) {
    return <WalkingMode onStudyState={onStudyState} chunk={currentChunk} language={language} sourceLanguage={sourceLanguage}
      onPresented={recordPresentation}
      onCycleComplete={() => { studyTracker.requireControl(); const state = finishRound(walkingPersistenceKey, walkingChunks.map(item => item.id), walkingAllEligible.map(item => item.id)); setWalkingDrawnIds(state.presentedItemIds); setWalkingRound(state.round); }}
      stopWhenEmpty={mode === "favorites" && favoriteStudyItems(intentions, favorites, language, level).length === 0}
      currentEligible={walkingChunks.some(item => item.id === currentChunk?.id)}
      favorite={favorites.some(favorite => favorite.id === favoriteId && favorite.type === favoriteType && favorite.language === language)}
      onToggleFavorite={onToggleFavorite && currentChunk ? () => onToggleFavorite(favoriteId!, favoriteType) : undefined}
      level={level} onLevelChange={changeLevel}
      contentType={walkingContentType} onContentTypeChange={changeWalkingContentType}
      position={position} total={total} round={walkingRound}
      canPrevious={walkingCurrentId !== null && shownHistory.indexOf(walkingCurrentId) > 0}
      onPrevious={() => { const previous = walkingCurrentId === null ? -1 : shownHistory.indexOf(walkingCurrentId) - 1; if (previous >= 0) setWalkingCurrentId(shownHistory[previous]); }}
      onNext={() => {
        nextWalkingChunk();
        return completed;
      }}
      onStop={summary => {
        if (summary && summary.completed > 0 && summary.phrases > 0) {
          celebrateAchievement("walking-first-session", "Modo Caminhada concluído!", "Você completou sua primeira sessão de repetição em voz alta.");
        }
        setWalkingSummary(summary ?? null); setWalking(false);
      }} />;
  }

  return (
    <section className="chunk-flashcards" aria-labelledby="chunk-flashcards-title">
      {presenting && presentationCards.length > 0 && <DailyPhrasesPresentation
        presentationKind="chunks"
        presentationMedia={presentationMediaRef.current}
         durationKey={mode === "favorites" ? "chunk-favorites" : "chunk-flashcards"}
        onPresentationStudyState={reportPresentationStudyState}
        cards={presentationCards}
        initialIndex={0}
        progressScope={`${mode}:${level}:${sourceLanguage}`}
        language={language}
        sourceLanguage={sourceLanguage}
        onClose={closePresentation}
        shuffle={presentationShuffle}
        onToggleShuffle={() => setPresentationShuffle(value => !value)}
        onShowDetails={item => { closePresentation(); onShowDetails(item); }}
        onToggleFavorite={(_, id) => {
          const selected = chunks.find(chunk => chunk.id === id) as FavoriteStudyItem | undefined;
          if (selected && onToggleFavorite) onToggleFavorite(selected.favoriteId ?? selected.id, selected.favoriteType);
        }}
      />}
      <div className="chunk-flashcards-heading">
        <div>
          <p className="eyebrow">{t("flashcards.completeExpressionPractice")}</p>
          <h2 id="chunk-flashcards-title">{t(mode === "favorites" ? "favorites.title" : "common.chunkFlashcards")}</h2>
          <p>{t("flashcards.readListenAndRepeatEachExpressionAloud")}</p>
        </div>
        <div className="chunk-flashcards-heading-tools">
          <span className="chunk-flashcards-total">{t("flashcards.availableChunks", { count: total })}</span>
          {isStudyTimeVisible && (
            <span className="chunk-flashcards-study-time" aria-label={t("flashcards.studyTimeTime", { time: (formatStudyTime(elapsedSeconds)) })}>
              <span className="chunk-flashcards-study-time-label">{t("common.studyTime")}</span>
              <span className="chunk-flashcards-study-time-value">{formatStudyTime(elapsedSeconds)}</span>
            </span>
          )}
          <button
            type="button"
            className="chunk-flashcards-timer-toggle"
            onClick={() => setIsStudyTimeVisible((visible) => !visible)}
            aria-label={isStudyTimeVisible ? t("flashcards.hideStudyTime") : t("flashcards.showStudyTime")}
            aria-pressed={isStudyTimeVisible}
            title={isStudyTimeVisible ? t("flashcards.hideTimeKeepsCounting") : t("flashcards.showStudyTimer")}
          >
            {isStudyTimeVisible ? (
              // Olho fechado: próximo clique oculta o tempo.
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3 21 21" />
                <path d="M10.6 5.2A10.6 10.6 0 0 1 12 5c4.5 0 8.3 2.9 10 7-0.6 1.5-1.5 2.8-2.6 3.8" />
                <path d="M6.1 6.1C4.2 7.3 2.8 9.3 2 12c1.7 4.1 5.5 7 10 7 1.5 0 2.9-0.3 4.2-0.9" />
                <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
              </svg>
            ) : (
              // Cronômetro: próximo clique exibe o tempo.
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="13" r="8" />
                <path d="M12 13V9m0 4 3 2M9 2h6m-3 0v3m6.4 1.6 1.4-1.4" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="chunk-flashcards-timer-toggle"
            onClick={toggleStudyPause}
            disabled={studyStartedAt === null}
            aria-label={pausedAt !== null ? t("flashcards.resumeStudyTime") : t("flashcards.pauseStudyTime")}
            aria-pressed={pausedAt !== null}
            title={studyStartedAt === null ? t("flashcards.startStudyingToEnablePause") : pausedAt !== null ? t("flashcards.resumeTimer") : t("flashcards.pauseTimer")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.4rem",
              padding: "0.5rem 0.7rem",
              minHeight: "2.6rem",
              cursor: studyStartedAt === null ? "not-allowed" : "pointer",
              opacity: studyStartedAt === null ? 0.5 : 1,
              fontWeight: 700,
              whiteSpace: "nowrap"
            }}
          >
            <span aria-hidden="true">{pausedAt !== null ? "▶" : "⏸"}</span>
          </button>
        </div>
      </div>

      <ChunkLevelSelect value={level} onChange={changeLevel} />
      {mode === "favorites" && <button type="button" className="secondary-button" onClick={onBackToAll}>{t("favorites.backToAll")}</button>}
      {audioError && <p role="alert">{audioError}</p>}
      {walkingSummary && <WalkingSessionSummary summary={walkingSummary} ended />}
      <p className="chunk-intention-count" role="status" aria-label={t("common.chunkPositionInTheRound")}>{position}/{total}</p>

      {pausedAt !== null && (
        <div
          role="status"
          aria-live="polite"
          style={{
            margin: "0.75rem 0 1rem",
            padding: "1rem 1.25rem",
            borderRadius: "12px",
            backgroundColor: "var(--warning)",
            color: "var(--on-accent)",
            border: "2px solid var(--warning)",
            textAlign: "center",
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.18)"
          }}
        >
          <strong style={{ display: "block", fontSize: "1.2rem", letterSpacing: "0.02em" }}>
            
            {"⏸ "}{t("flashcards.studyPaused")}
          </strong>
          <span style={{ display: "block", marginTop: "0.3rem", fontWeight: 600 }}>
            {t("flashcards.timerPaused", { time: formatStudyTime(elapsedSeconds) })}
          </span>
        </div>
      )}

      {total === 0 ? (
        <div className="chunk-flashcards-empty" role="status">
          <h3>{mode === "favorites" ? t("favorites.empty") : level === "all" ? t("flashcards.noChunksEnabled") : t("common.noChunksAvailableForLevelLevel", { level: (level) })}</h3>
          {mode === "all" && level === "all" && <p>
            
            {t("flashcards.markCompleteIntentionsWith")} <code>"allowLanguageChunkPractice": true</code>
            {" "}{t("flashcards.inTheMentalHashmapJsonToPracticeThemHere")}
          </p>}
          {mobile && walkingAllEligible.length > 0 && <button type="button" className="primary-button walking-entry" onClick={() => {
            cancelStudyAudio();
            setWalkingSummary(null);
            nextWalkingChunk();
            setWalking(true);
          }}>{"🎧 "}{t("common.walkingMode")}</button>}
        </div>
      ) : (
        <>
          <div className="chunk-flashcards-progress" aria-live="polite">
            <span>{t("flashcards.roundNumber", { round })}</span>
            <strong>{t("common.countOfTotal", { count: shownCount, total })}</strong>
            <span>{t("flashcards.itemsRemaining")}: {Math.max(0, total - shownCount)}</span>
          </div>
          <div
            className="chunk-flashcards-progress-track"
            role="progressbar"
            aria-label={t("flashcards.chunksPresentedInThisRound")}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={shownCount}
          >
            <div style={{ width: `${(shownCount / total) * 100}%` }} />
          </div>

          {flashcard}
          {completed && (
            <p className="chunk-flashcards-finished" role="status">
              {t("flashcards.roundPracticed", { count: total })}
            </p>
          )}
          <div
            className="chunk-flashcards-actions"
            style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}
          >
            <button type="button" className="primary-button" onClick={() => nextChunk()}>
              {currentChunk === null ? t("flashcards.start") : completed ? t("flashcards.newRound") : t("common.next") + " →"}
            </button>
            <button type="button" className="primary-button" disabled={!presentationCards.length} onClick={startPresentation} aria-label="Iniciar modo apresentação dos chunks">▣ Modo Apresentação</button>
            {mobile && <button type="button" className="primary-button walking-entry" onClick={() => {
              if (!isMobileDevice()) return;
              cancelStudyAudio();
              setWalkingSummary(null);
              nextWalkingChunk();
              setWalking(true);
            }}>{"🎧 "}{t("common.walkingMode")}</button>}
          </div>
        </>
      )}
    </section>
  );
}
