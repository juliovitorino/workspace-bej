import { useEffect, useMemo, useState } from "react";
import type { MentalIntention } from "../../types/hashmap";
import type { SourceLanguage, StudentLanguage } from "../../config/languages";
import { LANGUAGES } from "../../config/languages";
import { useStudyReading } from "../study/useStudyReading";
import { DAILY_PHRASES_CHANGED, dailyPhraseEligible, hasDailyPhrase, readDailyPhrases, setDailyPhrase } from "./dailyPhraseStorage";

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
  const seconds = useStudyReading("daily-phrases", language);
  useEffect(() => {
    const refresh = () => setEntries(readDailyPhrases());
    window.addEventListener(DAILY_PHRASES_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(DAILY_PHRASES_CHANGED, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  useEffect(() => { onStudyState?.(true, "manual"); return () => onStudyState?.(false); }, [onStudyState]);
  const cards = useMemo(() => intentions.flatMap(item => {
    const chunks = hasDailyPhrase(entries, item.id, item.id) && dailyPhraseEligible(item, item.id)
      ? [{ item, id: item.id, source: item.intention, target: item.targetIntention ?? item.english }]
      : [];
    const examples = (item.examples ?? []).filter(example =>
      hasDailyPhrase(entries, item.id, example.id) && dailyPhraseEligible(item, example.id)
    ).map(example => ({ item, id: example.id, source: example.pt, target: example.exampleItem || example.en }));
    return [...chunks, ...examples];
  }), [intentions, entries]);
  const card = cards[position % Math.max(cards.length, 1)];
  function next() { setPosition(p => p + 1); setRevealed(false); }
  function speak() {
    if (!card || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(card.target);
    utterance.lang = language;
    window.speechSynthesis.speak(utterance);
  }
  return <section className="memory-flashcards" aria-labelledby="daily-phrases-title">
    <header className="memory-heading"><h2 id="daily-phrases-title">💬 Frases do Dia a Dia</h2></header>
    <div className="memory-stats">
      <div><strong>{cards.length}</strong><span>Frases selecionadas</span></div>
      <div><strong>{cards.length ? position % cards.length + 1 : 0} / {cards.length}</strong><span>Card atual</span></div>
      <div><strong>{seconds ?? 0}s</strong><span>Tempo de estudo</span></div>
    </div>
    <div className="memory-card" data-side={revealed ? "back" : "front"} aria-live="polite">
      {!card ? <p>Selecione frases completas no Hashmap ou no Flashcard de Memória para começar.</p> : <>
        <p className="memory-card-label">{revealed ? LANGUAGES[language].flag : LANGUAGES[sourceLanguage].flag}</p>
        <h3 lang={revealed ? language : sourceLanguage}>{revealed ? card.target : card.source}</h3>
        <p>{revealed ? "Frase pronta para usar em conversas." : "Tente dizer a frase no idioma estudado antes de revelar."}</p>
      </>}
    </div>
    <div className="memory-actions">
      <button className="primary-button" type="button" disabled={!card} onClick={() => setRevealed(v => !v)}>{revealed ? "Ver origem" : "Revelar resposta"}</button>
      <button className="secondary-button" type="button" disabled={!card} onClick={next}>Próxima frase</button>
      <button className="secondary-button" type="button" disabled={!card || !revealed} onClick={speak}>🔊 Ouvir</button>
      <button className="secondary-button" type="button" disabled={!card} onClick={() => {
        if (!card) return;
        setDailyPhrase(card.item.id, card.id, false);
        setPosition(0);
        setRevealed(false);
      }}>Remover da coleção</button>
    </div>
  </section>;
}
