import { useEffect, useMemo, useState } from "react";
import type { MentalIntention, HashmapExampleV4 } from "../../types/hashmap";
import { cancelStudyAudio } from "../study/studyAudio";
import { playNeuralExampleAudio } from "../study/neuralExampleAudio";
import type { SourceLanguage, StudentLanguage } from "../../config/languages";
import { LANGUAGES } from "../../config/languages";
import { useStudyReading } from "../study/useStudyReading";
import { celebrateCompletedSession } from "../../utils/achievements";
import { DailyPhrasesPresentation, type PresentationCard } from "./DailyPhrasesPresentation";
import { ShuffleIcon } from "./ShuffleIcon";
import { AUTHOR_MODE_CHANGED, isAuthorMode } from "../../utils/authorMode";
import { DailyPhraseCardActions } from "./DailyPhraseCardActions";
import { OFFICIAL_DAILY_PHRASES_SETTING_CHANGED, loadOfficialDailyPhraseIds, readOfficialDailyPhrasesEnabled, resolveOfficialDailyPhraseIds } from "./officialDailyPhrases";
import { DAILY_PHRASES_CHANGED, dailyPhraseEligible, hasDailyPhrase, hasDailyPhraseFavorite, readDailyPhrases, setDailyPhrase, setDailyPhraseFavorite, addCapturedDailyPhrase, capturedDailyPhrases, removeCapturedDailyPhrase, countCapturedDailyPhrases, MAX_CAPTURED_DAILY_PHRASES } from "./dailyPhraseStorage";

function formatStudyTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainingSeconds = String(total % 60).padStart(2, "0");
  if (hours > 0) return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${remainingSeconds}`;
  if (minutes > 0) return `${String(minutes).padStart(2, "0")}:${remainingSeconds}`;
  return remainingSeconds;
}

type Props = {
  intentions: MentalIntention[];
  language: StudentLanguage;
  sourceLanguage: SourceLanguage;
  onStudyState?: (active: boolean, mode?: "manual" | "walking") => void;
  onShowDetails: (item: MentalIntention) => void;
};

export function DailyPhrases({ intentions, language, sourceLanguage, onStudyState, onShowDetails }: Props) {
  const [entries, setEntries] = useState(readDailyPhrases);
  const [officialEnabled, setOfficialEnabled] = useState(readOfficialDailyPhrasesEnabled);
  const [officialIds, setOfficialIds] = useState<string[]>([]);
  const [position, setPosition] = useState(0);
  const [started, setStarted] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState<string>("all");
  const [presenting, setPresenting] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [authorMode, setAuthorMode] = useState(isAuthorMode);
  const [pasteFeedback, setPasteFeedback] = useState("");
  useEffect(() => {
    const refresh = () => { const enabled = isAuthorMode(); setAuthorMode(enabled); if (!enabled) setCaptureOpen(false); };
    window.addEventListener(AUTHOR_MODE_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(AUTHOR_MODE_CHANGED, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  const [captureSource, setCaptureSource] = useState("");
  const [captureTarget, setCaptureTarget] = useState("");
  const [captureLevel, setCaptureLevel] = useState<"A1" | "A2" | "B1" | "B2" | "C1" | "C2">("B1");
  const [captureError, setCaptureError] = useState("");
  useEffect(() => () => cancelStudyAudio(), []);
  useEffect(() => {
    const refresh = () => setOfficialEnabled(readOfficialDailyPhrasesEnabled());
    window.addEventListener(OFFICIAL_DAILY_PHRASES_SETTING_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(OFFICIAL_DAILY_PHRASES_SETTING_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  useEffect(() => {
    if (!officialEnabled) { setOfficialIds([]); return; }
    const controller = new AbortController();
    setOfficialIds([]);
    void loadOfficialDailyPhraseIds(language, controller.signal)
      .then(ids => { if (!controller.signal.aborted) setOfficialIds(ids); })
      .catch(() => { if (!controller.signal.aborted) setOfficialIds([]); });
    return () => controller.abort();
  }, [language, officialEnabled]);
  const officialResolved = useMemo(
    () => officialEnabled ? resolveOfficialDailyPhraseIds(intentions, officialIds) : new Set<string>(),
    [intentions, officialIds, officialEnabled]
  );
  const captureCount = useMemo(() => countCapturedDailyPhrases(entries), [entries]);
  const pendingCaptures = useMemo(() => capturedDailyPhrases(entries, sourceLanguage, language), [entries, sourceLanguage, language]);
  const normalizePhrase = (text: string) => text.trim().toLocaleLowerCase().replace(/[.!?…]+$/g, "").trim();
  // Only reconcile after both language catalogs are loaded. Never remove a capture based on a loose similarity.
  useEffect(() => {
    if (!authorMode || !intentions.length || !pendingCaptures.length) return;
    const catalogPairs = new Set(intentions.flatMap(item => [
      [item.intention, item.targetIntention ?? item.english],
      ...(item.examples ?? []).map(example => [example.pt, example.exampleItem || example.en])
    ]).map(([source, target]) => normalizePhrase(source) + "\\u0000" + normalizePhrase(target)));
    pendingCaptures.forEach(({ id, capture }) => {
      if (catalogPairs.has(normalizePhrase(capture.source) + "\\u0000" + normalizePhrase(capture.target))) removeCapturedDailyPhrase(id);
    });
  }, [intentions, pendingCaptures, authorMode]);
  const seconds = useStudyReading("daily-phrases", language);
  useEffect(() => {
    const refresh = () => setEntries(readDailyPhrases());
    window.addEventListener(DAILY_PHRASES_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(DAILY_PHRASES_CHANGED, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  useEffect(() => {
    onStudyState?.(started, "manual");
    return () => onStudyState?.(false);
  }, [onStudyState, started]);
  const cards = useMemo(() => {
    const catalogCards = intentions.flatMap(item => {
    const chunks = (hasDailyPhrase(entries, item.id, item.id) && dailyPhraseEligible(item, item.id)) || officialResolved.has(item.id)
      ? [{ item, id: item.id, source: item.intention, target: item.targetIntention ?? item.english, audioExample: item.examples?.find(example => example.exampleItem.trim() === (item.targetIntention ?? item.english).trim()) ?? { id: item.id, exampleItem: item.targetIntention ?? item.english, intent: "" } as HashmapExampleV4 }]
      : [];
    const examples = (item.examples ?? []).filter(example =>
      (hasDailyPhrase(entries, item.id, example.id) && dailyPhraseEligible(item, example.id)) || officialResolved.has(example.id)
    ).map(example => ({ item, id: example.id, source: example.pt, target: example.exampleItem || example.en, audioExample: { ...example, exampleItem: example.exampleItem || example.en } as HashmapExampleV4 }));
    return [...chunks, ...examples];
    });
    const capturedCards = pendingCaptures.map(({ id, capture }) => {
      const item: MentalIntention = { id, intention: capture.source, english: capture.target, targetIntention: capture.target, level: capture.level, allowLanguageChunkPractice: true, examples: [] };
      return { item, id, source: capture.source, target: capture.target, audioExample: { id, exampleItem: capture.target, intent: "" } as HashmapExampleV4 };
    });
    return [...catalogCards, ...capturedCards];
  }, [intentions, entries, officialResolved, pendingCaptures]);
  const levels = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
  const filteredCards = useMemo(() => cards.filter(({ item, id }) =>
    (selectedLevel === "all" || (item.level ?? item.englishLevel) === selectedLevel) &&
    (!favoritesOnly || hasDailyPhraseFavorite(entries, item.id, id))
  ), [cards, selectedLevel, favoritesOnly, entries]);
  const orderedCards = useMemo(() => {
    if (!shuffle) return filteredCards;
    const shuffled = [...filteredCards];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }, [filteredCards, shuffle]);
  const card = orderedCards[position % Math.max(orderedCards.length, 1)];
  const presentationCards: PresentationCard[] = useMemo(() => orderedCards.map(entry => ({
    id: entry.id,
    intentionId: entry.item.id,
    isExample: entry.id !== entry.item.id,
    source: entry.source,
    target: entry.target,
    level: entry.item.level ?? entry.item.englishLevel,
    audioExample: entry.audioExample,
    item: entry.item,
    favorite: hasDailyPhraseFavorite(entries, entry.item.id, entry.id),
    captured: entry.id.startsWith("capture-")
  })), [orderedCards, entries]);
  function toggleShuffle() {
    cancelStudyAudio();
    setPosition(0);
    setShuffle(value => !value);
  }
  function next() {
    if (!card) return;
    cancelStudyAudio();
    setStarted(true);
    if ((position % filteredCards.length) === filteredCards.length - 1) {
      celebrateCompletedSession("daily-phrases:round", "Rodada concluída!", `Você percorreu todas as ${filteredCards.length} frases desta rodada. Parabéns!`);
      setPosition(0);
    } else {
      setPosition(p => p + 1);
    }
  }
  // Exit browser fullscreen before restoring the normal level selector.
  // Presentation itself remains unchanged.
  function closePresentation(nextPosition: number) {
    cancelStudyAudio();
    if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => { /* Browser may already be exiting fullscreen. */ });
    }
    setPosition(nextPosition);
    setPresenting(false);
  }
  function changeLevel(level: string) {
    cancelStudyAudio();
    setPosition(0);
    setSelectedLevel(level);
  }
  async function pasteInto(field: "source" | "target") {
    try {
      if (!navigator.clipboard?.readText) throw new Error("Área de transferência indisponível. Toque e segure o campo para colar.");
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("A área de transferência está vazia.");
      if (field === "source") setCaptureSource(value); else setCaptureTarget(value);
      setPasteFeedback("");
    } catch (error) { setPasteFeedback(error instanceof Error ? error.message : "Não foi possível colar. Use a opção Colar do teclado."); }
  }
  function speak() {
    if (!card) return;
    setStarted(true);
    void playNeuralExampleAudio({ example: card.audioExample, language });
  }
  return <section className="memory-flashcards" aria-labelledby="daily-phrases-title">
    {presenting && presentationCards.length > 0 && <DailyPhrasesPresentation
      cards={presentationCards}
      initialIndex={position % presentationCards.length}
      progressScope={`${selectedLevel}:${favoritesOnly ? "favorites" : "all"}`}
      language={language}
      sourceLanguage={sourceLanguage}
      onClose={closePresentation}
      shuffle={shuffle}
      onToggleShuffle={toggleShuffle}
      onShowDetails={(item, nextPosition) => {
        closePresentation(nextPosition);
        onShowDetails(item);
      }}
      onToggleFavorite={(item, id) => setDailyPhraseFavorite(item.id, id, !hasDailyPhraseFavorite(readDailyPhrases(), item.id, id))}
    />}
    {authorMode && <div className="memory-actions" style={{ marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.75rem" }}><button type="button" className="secondary-button" disabled={!captureOpen && captureCount >= MAX_CAPTURED_DAILY_PHRASES} onClick={() => { if (captureOpen) setCaptureOpen(false); else { cancelStudyAudio(); setCaptureOpen(true); setCaptureError(""); setPasteFeedback(""); } }} aria-label={captureOpen ? "Voltar às frases do dia a dia" : "Adicionar frase capturada"} title={captureOpen ? "Voltar ao estudo" : "Capturar nova frase"}>{captureOpen ? "← Voltar ao estudo" : <><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg> Capturar frase</>}</button><span style={{ fontSize: "0.85rem", opacity: 0.8 }}>{captureCount}/{MAX_CAPTURED_DAILY_PHRASES} capturas pendentes</span></div>}
    {authorMode && captureCount >= MAX_CAPTURED_DAILY_PHRASES && <p role="status" style={{ fontSize: "0.9rem" }}>Limite de 10 capturas atingido. Atualize seu acervo para liberar novas capturas.</p>}
    {captureOpen && authorMode ? (
    <form className="memory-card" style={{ marginBottom: "1rem", display: "grid", gap: "0.75rem" }} onSubmit={event => {
      event.preventDefault();
      try { addCapturedDailyPhrase(sourceLanguage, language, captureSource, captureTarget, captureLevel); setCaptureSource(""); setCaptureTarget(""); setCaptureError(""); setCaptureOpen(false); }
      catch (error) { setCaptureError(error instanceof Error ? error.message : "Não foi possível salvar a frase."); }
    }}>
      <strong>Capturar frase · aguardando curadoria ({captureCount}/{MAX_CAPTURED_DAILY_PHRASES})</strong>
      <label htmlFor="capture-source">Frase no idioma de origem ({sourceLanguage})</label><div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}><textarea id="capture-source" required value={captureSource} onChange={event => setCaptureSource(event.target.value)} rows={3} style={{ flex: 1, minWidth: 0 }}/><button type="button" className="secondary-button" onClick={() => void pasteInto("source")} title="Colar texto no idioma de origem" aria-label="Colar frase de origem"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="17" rx="2"/><path d="M9 5V3h6v2M9 12h6M9 16h4"/></svg> Colar</button></div>
      <label htmlFor="capture-target">Frase no idioma estudado ({language})</label><div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}><textarea id="capture-target" required value={captureTarget} onChange={event => setCaptureTarget(event.target.value)} rows={3} style={{ flex: 1, minWidth: 0 }}/><button type="button" className="secondary-button" onClick={() => void pasteInto("target")} title="Colar texto no idioma estudado" aria-label="Colar frase estudada"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="17" rx="2"/><path d="M9 5V3h6v2M9 12h6M9 16h4"/></svg> Colar</button></div>
      <label>Nível <select value={captureLevel} onChange={event => setCaptureLevel(event.target.value as typeof captureLevel)}>{levels.map(level => <option key={level} value={level}>{level}</option>)}</select></label>
      {pasteFeedback && <span role="status">{pasteFeedback}</span>}
      {captureError && <span role="alert">{captureError}</span>}
      <div className="memory-actions"><button type="submit" className="primary-button">Salvar captura</button><button type="button" className="secondary-button" onClick={() => { setCaptureOpen(false); setCaptureSource(""); setCaptureTarget(""); setCaptureError(""); setPasteFeedback(""); }}>Cancelar</button></div>
    </form>
    ) : <>
    <header className="memory-heading" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}><h2 id="daily-phrases-title">💬 Frases do Dia a Dia</h2><div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}><button type="button" className={`daily-shuffle-button ${favoritesOnly ? "is-active" : ""}`} aria-label={favoritesOnly ? "Mostrar todas as frases" : "Mostrar somente frases favoritas"} aria-pressed={favoritesOnly} title={favoritesOnly ? "Filtro de favoritos ligado" : "Filtrar frases favoritas"} onClick={() => { cancelStudyAudio(); setPosition(0); setFavoritesOnly(value => !value); }}><span aria-hidden="true" style={{ fontSize: "1.4rem" }}>{favoritesOnly ? "★" : "☆"}</span></button><button type="button" className={`daily-shuffle-button ${shuffle ? "is-active" : ""}`} aria-label={shuffle ? "Desativar modo aleatório" : "Ativar modo aleatório"} aria-pressed={shuffle} title={shuffle ? "Modo aleatório ligado" : "Modo aleatório desligado"} onClick={toggleShuffle}><ShuffleIcon /></button></div></header>
    {authorMode && pendingCaptures.length > 0 && <p style={{ fontSize: "0.85rem", opacity: 0.8 }}>◌ {pendingCaptures.length} {pendingCaptures.length === 1 ? "frase capturada aguardando curadoria" : "frases capturadas aguardando curadoria"}</p>}
    <div className="memory-actions" style={{ marginBottom: "1rem" }}>
      <label htmlFor="daily-phrases-level-filter">Nível</label>
      <select id="daily-phrases-level-filter" value={selectedLevel}
        onInput={event => changeLevel(event.currentTarget.value)}
        onChange={event => changeLevel(event.target.value)}>
        <option value="all">Todos os níveis</option>
        {levels.map(level => <option key={level} value={level}>{level}</option>)}
      </select>
    </div>
    <div className="memory-actions" style={{ marginBottom: "1rem" }}>
      <button className="primary-button" type="button" disabled={!card} onClick={() => { cancelStudyAudio(); setStarted(true); if (document.documentElement.requestFullscreen) void document.documentElement.requestFullscreen().catch(() => { /* iOS uses the full-viewport overlay */ }); setPresenting(true); }}>▣ Iniciar apresentação</button>
    </div>
    <div className="memory-stats">
      <div><strong>{filteredCards.length}</strong><span>Frases selecionadas</span></div>
      <div><strong>{filteredCards.length ? position % filteredCards.length + 1 : 0} / {filteredCards.length}</strong><span>Card atual</span></div>
      <div><strong>{formatStudyTime(seconds ?? 0)}</strong><span>Tempo de estudo</span></div>
    </div>
    <div className="memory-card" aria-live="polite">
      {!card ? <p>{favoritesOnly ? "Nenhuma frase favorita neste nível." : cards.length ? "Nenhuma frase selecionada neste nível." : "Selecione frases completas no Hashmap ou no Flashcard de Memória para começar."}</p> : <>
        <p className="memory-card-label">{LANGUAGES[language].flag} Idioma estudado{card.id.startsWith("capture-") && <span title="Frase capturada · ainda não faz parte do acervo" aria-label="Frase capturada, aguardando curadoria" style={{ marginLeft: "0.5rem", opacity: 0.65, display: "inline-flex", verticalAlign: "middle" }}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M8 11l4 4 4-4M5 17v3h14v-3"/></svg></span>}{(card.item.level ?? card.item.englishLevel) && <span className="pill english-level-pill" style={{ marginLeft: "0.75rem" }}>{card.item.level ?? card.item.englishLevel}</span>}</p>
        <h3 lang={language}>{card.target}</h3>
        <DailyPhraseCardActions item={card.item} id={card.id} target={card.target} source={card.source} language={language} sourceLanguage={sourceLanguage} onShowDetails={onShowDetails} onSpeak={speak} captured={card.id.startsWith("capture-")} favorite={hasDailyPhraseFavorite(entries, card.item.id, card.id)} onToggleFavorite={() => setDailyPhraseFavorite(card.item.id, card.id, !hasDailyPhraseFavorite(entries, card.item.id, card.id))} />
        <hr style={{ width: "100%", opacity: 0.2, margin: "1rem 0" }} />
        <p className="memory-card-label">{LANGUAGES[sourceLanguage].flag} Idioma de origem</p>
        <p lang={sourceLanguage} style={{ fontSize: "1.05rem" }}>{card.source}</p>
      </>}
    </div>
    <div className="memory-actions">
      <button className="secondary-button" type="button" disabled={!card} onClick={next}>Próxima frase</button>
      <button className="secondary-button" type="button" disabled={!card || (card.id.startsWith("capture-") && !authorMode) || (officialResolved.has(card.id) && !hasDailyPhrase(entries, card.item.id, card.id))} onClick={() => {
        if (!card) return;
        setStarted(true);
        cancelStudyAudio();
        if (card.id.startsWith("capture-")) removeCapturedDailyPhrase(card.id); else setDailyPhrase(card.item.id, card.id, false);
        setPosition(0);
      }}>Remover da coleção</button>
    </div>
    </>}
  </section>;
}
