import { useEffect, useMemo, useRef, useState } from "react";
import type { MentalIntention } from "../../types/hashmap";
import type { SourceLanguage, StudentLanguage } from "../../config/languages";
import { LANGUAGES } from "../../config/languages";
import { useStudyReading } from "../study/useStudyReading";
import { celebrateCompletedSession } from "../../utils/achievements";
import { DAILY_PHRASES_CHANGED, dailyPhraseEligible, hasDailyPhrase, readDailyPhrases, setDailyPhrase } from "./dailyPhraseStorage";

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
};

export function DailyPhrases({ intentions, language, sourceLanguage, onStudyState }: Props) {
  const [entries, setEntries] = useState(readDailyPhrases);
  const [position, setPosition] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [started, setStarted] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState<string>("all");
  const revealedCards = useRef(new Set<string>());
  const roundComplete = useRef(false);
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
  const cards = useMemo(() => intentions.flatMap(item => {
    const chunks = hasDailyPhrase(entries, item.id, item.id) && dailyPhraseEligible(item, item.id)
      ? [{ item, id: item.id, source: item.intention, target: item.targetIntention ?? item.english }]
      : [];
    const examples = (item.examples ?? []).filter(example =>
      hasDailyPhrase(entries, item.id, example.id) && dailyPhraseEligible(item, example.id)
    ).map(example => ({ item, id: example.id, source: example.pt, target: example.exampleItem || example.en }));
    return [...chunks, ...examples];
  }), [intentions, entries]);
  const levels = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
  const filteredCards = useMemo(() => selectedLevel === "all" ? cards : cards.filter(({ item }) => (item.level ?? item.englishLevel) === selectedLevel), [cards, selectedLevel]);
  const card = filteredCards[position % Math.max(filteredCards.length, 1)];
  function next() {
    if (!card) return;
    setStarted(true);
    if (roundComplete.current) { revealedCards.current.clear(); roundComplete.current = false; }
    setPosition(p => p + 1);
    setRevealed(false);
  }
  function toggleReveal() {
    if (!card) return;
    setStarted(true);
    if (!revealed && !roundComplete.current) {
      revealedCards.current.add(`${card.item.id}:${card.id}`);
      if (filteredCards.length > 0 && filteredCards.every(entry => revealedCards.current.has(`${entry.item.id}:${entry.id}`))) {
        roundComplete.current = true;
        celebrateCompletedSession("daily-phrases:round", "Rodada concluída!", `Você revelou todas as ${filteredCards.length} frases desta rodada. Parabéns!`);
      }
    }
    setRevealed(value => !value);
  }
  function speak() {
    if (!card) return;
    setStarted(true);
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(card.target);
    utterance.lang = language;
    window.speechSynthesis.speak(utterance);
  }
  return <section className="memory-flashcards" aria-labelledby="daily-phrases-title">
    <header className="memory-heading"><h2 id="daily-phrases-title">💬 Frases do Dia a Dia</h2></header>
    <div className="memory-actions" style={{ marginBottom: "1rem" }}>
      <label htmlFor="daily-phrases-level-filter">Nível</label>
      <select id="daily-phrases-level-filter" value={selectedLevel} onChange={event => { setSelectedLevel(event.target.value); setPosition(0); setRevealed(false); revealedCards.current.clear(); roundComplete.current = false; }}>
        <option value="all">Todos os níveis</option>
        {levels.map(level => <option key={level} value={level}>{level}</option>)}
      </select>
    </div>
    <div className="memory-stats">
      <div><strong>{filteredCards.length}</strong><span>Frases selecionadas</span></div>
      <div><strong>{filteredCards.length ? position % filteredCards.length + 1 : 0} / {filteredCards.length}</strong><span>Card atual</span></div>
      <div><strong>{formatStudyTime(seconds ?? 0)}</strong><span>Tempo de estudo</span></div>
    </div>
    <div className="memory-card" data-side={revealed ? "back" : "front"} aria-live="polite">
      {!card ? <p>{cards.length ? "Nenhuma frase selecionada neste nível." : "Selecione frases completas no Hashmap ou no Flashcard de Memória para começar."}</p> : <>
        <p className="memory-card-label">{revealed ? LANGUAGES[sourceLanguage].flag : LANGUAGES[language].flag}{(card.item.level ?? card.item.englishLevel) && <span className="pill english-level-pill" style={{ marginLeft: "0.75rem" }}>{card.item.level ?? card.item.englishLevel}</span>}</p>
        <h3 lang={revealed ? sourceLanguage : language}>{revealed ? card.source : card.target}</h3>
        <p>{revealed ? "Frase no seu idioma de origem." : "Tente lembrar o significado antes de revelar."}</p>
      </>}
    </div>
    <div className="memory-actions">
      <button className="primary-button" type="button" disabled={!card} onClick={toggleReveal}>{revealed ? "Ver idioma estudado" : "Revelar tradução"}</button>
      <button className="secondary-button" type="button" disabled={!card} onClick={next}>Próxima frase</button>
      <button className="secondary-button" type="button" disabled={!card} onClick={speak}>🔊 Ouvir</button>
      <button className="secondary-button" type="button" disabled={!card} onClick={() => {
        if (!card) return;
        setStarted(true);
        revealedCards.current.clear();
        roundComplete.current = false;
        setDailyPhrase(card.item.id, card.id, false);
        setPosition(0);
        setRevealed(false);
      }}>Remover da coleção</button>
    </div>
  </section>;
}
