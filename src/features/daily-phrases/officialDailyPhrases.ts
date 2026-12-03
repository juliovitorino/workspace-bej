import type { MentalIntention } from "../../types/hashmap";

export const OFFICIAL_DAILY_PHRASES_SETTING = "bej:daily-phrases:official-enabled:v1";
export const OFFICIAL_DAILY_PHRASES_SETTING_CHANGED = "bej:daily-phrases:official-setting-changed";

type OfficialCatalog = { version: number; [language: string]: unknown };

export function readOfficialDailyPhrasesEnabled(): boolean {
  try { return localStorage.getItem(OFFICIAL_DAILY_PHRASES_SETTING) !== "false"; }
  catch { return false; }
}

export function setOfficialDailyPhrasesEnabled(enabled: boolean): void {
  localStorage.setItem(OFFICIAL_DAILY_PHRASES_SETTING, String(enabled));
  window.dispatchEvent(new Event(OFFICIAL_DAILY_PHRASES_SETTING_CHANGED));
}

export async function loadOfficialDailyPhraseIds(language: string, signal?: AbortSignal): Promise<string[]> {
  const response = await fetch("/frases-do-dia-a-dia.json", { signal, cache: "no-cache" });
  if (!response.ok) throw new Error("Catálogo oficial indisponível");
  const catalog: OfficialCatalog = await response.json();
  if (catalog.version !== 1) throw new Error("Versão do catálogo oficial não suportada");
  const section = catalog[language];
  if (!section || typeof section !== "object" || Array.isArray(section)) return [];
  const values = (section as { intentions?: unknown }).intentions;
  const fallback = (catalog["en-US"] as { intentions?: unknown } | undefined)?.intentions;
  const selected = Array.isArray(values) && values.length > 0 ? values : fallback;
  return Array.isArray(selected) ? [...new Set(selected.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
}

export function resolveOfficialDailyPhraseIds(intentions: MentalIntention[], ids: string[]): Set<string> {
  // Each ID identifies one intention OR one example; never expand an intention to all examples.
  const valid = new Set<string>();
  const requested = new Set(ids);
  for (const item of intentions) {
    if (requested.has(item.id)) valid.add(item.id);
    for (const example of item.examples ?? []) {
      if (requested.has(example.id)) valid.add(example.id);
    }
  }
  return valid;
}
