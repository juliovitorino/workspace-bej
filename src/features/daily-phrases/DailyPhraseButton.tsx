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
  return <button type="button" className="secondary-button"
    aria-pressed={selected}
    title={selected ? "Remover das Frases do Dia a Dia" : "Adicionar às Frases do Dia a Dia"}
    aria-label={selected ? "Remover das Frases do Dia a Dia" : "Adicionar às Frases do Dia a Dia"}
    onClick={() => setDailyPhrase(item.id, exampleId, !selected)}>
    {selected ? "✓ Dia a Dia" : "＋ Dia a Dia"}
  </button>;
}
