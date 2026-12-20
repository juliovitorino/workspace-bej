/** Independent slide durations; missing or invalid values use each module default (20 seconds for Interpretation). */
export const PRESENTATION_DEFAULT_SECONDS = 10;
export const PRESENTATION_DURATION_KEYS = [
  "hashmap-examples",
  "chunk-flashcards",
  "chunk-favorites",
  "daily-phrases",
  "small-talk",
  "interpretation"
] as const;
export type PresentationDurationKey = typeof PRESENTATION_DURATION_KEYS[number];
const STORAGE_KEY = "bej:presentation-durations:v1";

const defaultSeconds = (key: PresentationDurationKey) => key === "interpretation" ? 20 : PRESENTATION_DEFAULT_SECONDS;

export function normalizePresentationSeconds(value: unknown, fallback = PRESENTATION_DEFAULT_SECONDS): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 3600 ? parsed : fallback;
}

export function readPresentationDuration(key: PresentationDurationKey): number {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return defaultSeconds(key);
    return (stored as Record<string, unknown>)[key] == null ? defaultSeconds(key) : normalizePresentationSeconds((stored as Record<string, unknown>)[key], defaultSeconds(key));
  } catch {
    return defaultSeconds(key);
  }
}

export function writePresentationDuration(key: PresentationDurationKey, seconds: number): void {
  const normalized = normalizePresentationSeconds(seconds, defaultSeconds(key));
  let stored: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) stored = value as Record<string, unknown>;
  } catch { /* Recover from corrupt settings without affecting presentation. */ }
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, [key]: normalized }));
}
