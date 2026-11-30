import { useEffect, useState } from "react";
import type { MentalIntention } from "../../types/hashmap";
import { DAILY_PHRASES_CHANGED, dailyPhraseEligible, hasDailyPhrase, readDailyPhrases, setDailyPhrase } from "./dailyPhraseStorage";

export function DailyPhraseButton({ item, exampleId }: { item: MentalIntention; exampleId: string }) {
  const [data, setData] = useState(readDailyPhrases);
  useEffect(() => {
    const refresh = () => setData(readDailyPhrases());
    window.addEventListener(DAILY_PHRASES_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(DAILY_PHRASES_CHANGED, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  if (!dailyPhraseEligible(item, exampleId)) return null;
  const selected = hasDailyPhrase(data, item.id, exampleId);
  return <button type="button" className="chunk-favorite-button"
    aria-pressed={selected}
    title={selected ? "Remover das Frases do Dia a Dia" : "Adicionar às Frases do Dia a Dia"}
    aria-label={selected ? "Remover das Frases do Dia a Dia" : "Adicionar às Frases do Dia a Dia"}
    style={{ width: "2.5rem", minWidth: "2.5rem", height: "2.5rem", minHeight: "2.5rem", flex: "0 0 2.5rem", margin: 0, padding: 0, border: "none", background: "transparent", color: selected ? "var(--accent)" : "currentColor", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
    onClick={event => { event.stopPropagation(); setDailyPhrase(item.id, exampleId, !selected); }}>
    <svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3.5h9l5 5v3" /><path d="M14 3.5v5h5" /><path d="M5 3.5v17h7" /><path d="M8 11h5M8 14h3" />
      <path d="M14.5 13.5a7 7 0 0 1 6.2 10l-2.9-1.2a7 7 0 1 1-3.3-8.8Z" transform="translate(-1 -2) scale(.9)" fill={selected ? "currentColor" : "none"} fillOpacity={selected ? 0.14 : 0} />
      <circle cx="13.8" cy="16.8" r=".7" fill="currentColor" stroke="none" /><circle cx="16.8" cy="16.8" r=".7" fill="currentColor" stroke="none" /><circle cx="19.8" cy="16.8" r=".7" fill="currentColor" stroke="none" />
    </svg>
  </button>;
}
