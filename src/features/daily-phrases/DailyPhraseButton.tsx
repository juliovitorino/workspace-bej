import { useEffect, useRef, useState } from "react";
import type { MentalIntention } from "../../types/hashmap";
import { DAILY_PHRASES_CHANGED, dailyPhraseEligible, hasDailyPhrase, readDailyPhrases, setDailyPhrase } from "./dailyPhraseStorage";

export function DailyPhraseButton({ item, exampleId, circular = false }: { item: MentalIntention; exampleId: string; circular?: boolean }) {
  const [data, setData] = useState(readDailyPhrases);
  const [showCheck, setShowCheck] = useState(false);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const refresh = () => setData(readDailyPhrases());
    window.addEventListener(DAILY_PHRASES_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(DAILY_PHRASES_CHANGED, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  useEffect(() => () => {
    if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
  }, []);
  if (!dailyPhraseEligible(item, exampleId)) return null;
  const selected = hasDailyPhrase(data, item.id, exampleId);
  return <button type="button" className={circular ? "chunk-flashcards-details chunk-favorite-button" : "chunk-favorite-button"}
    aria-pressed={selected}
    title={selected ? "Remover das Frases do Dia a Dia" : "Adicionar às Frases do Dia a Dia"}
    aria-label={selected ? "Remover das Frases do Dia a Dia" : "Adicionar às Frases do Dia a Dia"}
    style={circular ? { backgroundColor: selected ? "#146C43" : "transparent", color: selected ? "#FFFFFF" : "inherit", border: selected ? "2px solid #146C43" : "2px solid currentColor", borderRadius: "50%", boxShadow: selected ? "0 0 0 2px rgba(20,108,67,0.2)" : "none", transition: "background-color 150ms ease, color 150ms ease, border-color 150ms ease" } : { width: "2.5rem", minWidth: "2.5rem", height: "2.5rem", minHeight: "2.5rem", flex: "0 0 2.5rem", margin: 0, padding: 0, border: "none", background: "transparent", color: selected ? "var(--accent)" : "currentColor", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
    onClick={event => {
      event.stopPropagation();
      setDailyPhrase(item.id, exampleId, !selected);
      setShowCheck(true);
      if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
      feedbackTimer.current = setTimeout(() => {
        setShowCheck(false);
        feedbackTimer.current = null;
      }, 2000);
    }}>
    {showCheck ? (
      <svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5 10 17l9-10" />
      </svg>
    ) : (
      <svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-2.9-.4-4.1-1.1L3 20l1.2-4.5a8.5 8.5 0 1 1 16.3-4.5Z" fill="none" />
        <circle cx="8" cy="11.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="12" cy="11.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="16" cy="11.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    )}
  </button>;
}
