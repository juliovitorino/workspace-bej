import { isAuthorMode } from "../../utils/authorMode";
import type { MentalIntention } from "../../types/hashmap";

export const DAILY_PHRASES_KEY = "bej:daily-phrases:v1";
export const MAX_CAPTURED_DAILY_PHRASES = 10;
export const DAILY_PHRASES_CHANGED = "bej:daily-phrases-changed";
export type CapturedDailyPhrase = { sourceLanguage: string; language: string; source: string; target: string; level: "A1" | "A2" | "B1" | "B2" | "C1" | "C2"; createdAt: string };
export type DailyPhraseEntry = { capture?: CapturedDailyPhrase; intentionId: string; exampleId: string; updatedAt: string; deleted?: boolean; favorite?: boolean; favoriteUpdatedAt?: string };
export type DailyPhraseData = Record<string, DailyPhraseEntry>;

export function dailyPhraseKey(intentionId: string, exampleId: string): string {
  return intentionId + ":" + exampleId;
}

function isCapturedDailyPhrase(value: unknown): value is CapturedDailyPhrase {
  if (!value || typeof value !== "object") return false;
  const c = value as Partial<CapturedDailyPhrase>;
  return typeof c.sourceLanguage === "string" && typeof c.language === "string" &&
    typeof c.source === "string" && !!c.source.trim() && typeof c.target === "string" && !!c.target.trim() &&
    ["A1", "A2", "B1", "B2", "C1", "C2"].includes(c.level ?? "") &&
    typeof c.createdAt === "string" && Number.isFinite(Date.parse(c.createdAt));
}

export function addCapturedDailyPhrase(sourceLanguage: string, language: string, source: string, target: string, level: CapturedDailyPhrase["level"]): void {
  if (!isAuthorMode()) throw new Error("Captura disponível somente no Modo Autor.");
  if (!source.trim() || !target.trim()) throw new Error("Informe as duas frases.");
  const data = readDailyPhrases();
  if (countCapturedDailyPhrases(data) >= MAX_CAPTURED_DAILY_PHRASES) throw new Error("Limite de 10 capturas atingido. Atualize o acervo para liberar novas capturas.");
  const normalize = (text: string) => text.trim().toLocaleLowerCase().replace(/[.!?…]+$/g, "").trim();
  if (Object.values(data).some(entry => !entry.deleted && entry.capture?.language === language && entry.capture?.sourceLanguage === sourceLanguage && normalize(entry.capture.target) === normalize(target))) throw new Error("Esta frase já foi capturada.");
  const id = "capture-" + crypto.randomUUID();
  const now = new Date().toISOString();
  data[dailyPhraseKey(id, id)] = { intentionId: id, exampleId: id, updatedAt: now, capture: { sourceLanguage, language, source: source.trim(), target: target.trim(), level, createdAt: now } };
  writeDailyPhrases(data);
}

export function removeCapturedDailyPhrase(id: string): void {
  if (!isAuthorMode()) throw new Error("Gerenciamento de capturas disponível somente no Modo Autor.");
  const data = readDailyPhrases();
  const key = dailyPhraseKey(id, id);
  if (!data[key]?.capture) return;
  data[key] = { ...data[key], deleted: true, updatedAt: new Date().toISOString() };
  writeDailyPhrases(data);
}

export function countCapturedDailyPhrases(data: DailyPhraseData): number {
  return Object.values(data).filter(entry => !entry.deleted && !!entry.capture).length;
}

export function capturedDailyPhrases(data: DailyPhraseData, sourceLanguage: string, language: string): Array<{ id: string; capture: CapturedDailyPhrase }> {
  return Object.values(data).filter(entry => !entry.deleted && entry.capture && entry.capture.sourceLanguage === sourceLanguage && entry.capture.language === language)
    .map(entry => ({ id: entry.intentionId, capture: entry.capture! }));
}

export function validateDailyPhrases(input: unknown): DailyPhraseData {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const entries: DailyPhraseData = {};
  for (const [key, value] of Object.entries(input)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Partial<DailyPhraseEntry>;
    if (typeof entry.intentionId !== "string" || !entry.intentionId ||
        typeof entry.exampleId !== "string" || !entry.exampleId ||
        key !== dailyPhraseKey(entry.intentionId, entry.exampleId) ||
        typeof entry.updatedAt !== "string" || !Number.isFinite(Date.parse(entry.updatedAt))) continue;
    entries[key] = { intentionId: entry.intentionId, exampleId: entry.exampleId, updatedAt: entry.updatedAt,
      ...(entry.deleted === true ? { deleted: true } : {}), ...(isCapturedDailyPhrase(entry.capture) ? { capture: entry.capture } : {}), ...(entry.favorite === true ? { favorite: true } : {}), ...(typeof entry.favoriteUpdatedAt === "string" && Number.isFinite(Date.parse(entry.favoriteUpdatedAt)) ? { favoriteUpdatedAt: entry.favoriteUpdatedAt } : {}) };
  }
  return entries;
}

export function readDailyPhrases(): DailyPhraseData {
  try { return validateDailyPhrases(JSON.parse(localStorage.getItem(DAILY_PHRASES_KEY) ?? "{}")); }
  catch { return {}; }
}

export function writeDailyPhrases(data: DailyPhraseData): void {
  localStorage.setItem(DAILY_PHRASES_KEY, JSON.stringify(validateDailyPhrases(data)));
  window.dispatchEvent(new Event(DAILY_PHRASES_CHANGED));
}

export function mergeDailyPhrases(left: DailyPhraseData, right: DailyPhraseData): DailyPhraseData {
  const merged = { ...validateDailyPhrases(left) };
  for (const [key, incoming] of Object.entries(validateDailyPhrases(right))) {
    const current = merged[key];
    if (!current) { merged[key] = incoming; continue; }
    const selection = incoming.updatedAt > current.updatedAt ||
      (incoming.updatedAt === current.updatedAt && incoming.deleted && !current.deleted) ? incoming : current;
    const favorite = (incoming.favoriteUpdatedAt ?? "") > (current.favoriteUpdatedAt ?? "") ? incoming : current;
    merged[key] = { ...selection, ...(selection.capture || current.capture || incoming.capture ? { capture: selection.capture ?? current.capture ?? incoming.capture } : {}),
      ...(favorite.favorite ? { favorite: true } : { favorite: false }),
      ...(favorite.favoriteUpdatedAt ? { favoriteUpdatedAt: favorite.favoriteUpdatedAt } : {}) };
  }
  return merged;
}

export function isCompleteDailyPhrase(text: string): boolean {
  const value = text.trim();
  return value.length > 1 && !/(?:\+|\.\.\.|…)\s*(?:noun|verb|clause|phrase|adjective|adverb)?\s*$/i.test(value);
}

export function dailyPhraseEligible(item: MentalIntention, exampleId: string): boolean {
  if (exampleId === item.id) return item.allowLanguageChunkPractice === true &&
    isCompleteDailyPhrase(item.intention) && isCompleteDailyPhrase(item.targetIntention ?? item.english);
  const example = item.examples?.find(value => value.id === exampleId);
  return !!example && isCompleteDailyPhrase(example.pt) && isCompleteDailyPhrase(example.exampleItem || example.en);
}

export function setDailyPhrase(intentionId: string, exampleId: string, selected: boolean): void {
  const data = readDailyPhrases();
  const key = dailyPhraseKey(intentionId, exampleId);
  data[key] = { intentionId, exampleId, updatedAt: new Date().toISOString(), ...(selected ? {} : { deleted: true }), ...(data[key]?.capture ? { capture: data[key].capture } : {}), ...(data[key]?.favorite ? { favorite: true } : {}), ...(data[key]?.favoriteUpdatedAt ? { favoriteUpdatedAt: data[key].favoriteUpdatedAt } : {}) };
  writeDailyPhrases(data);
}

export function hasDailyPhrase(data: DailyPhraseData, intentionId: string, exampleId: string): boolean {
  return data[dailyPhraseKey(intentionId, exampleId)]?.deleted !== true && !!data[dailyPhraseKey(intentionId, exampleId)];
}

/** Favorites are independent of personal selection and work for official catalog entries too. */
export function hasDailyPhraseFavorite(data: DailyPhraseData, intentionId: string, exampleId: string): boolean {
  return data[dailyPhraseKey(intentionId, exampleId)]?.favorite === true;
}

export function setDailyPhraseFavorite(intentionId: string, exampleId: string, favorite: boolean): void {
  const data = readDailyPhrases();
  const key = dailyPhraseKey(intentionId, exampleId);
  const current = data[key];
  data[key] = { intentionId, exampleId, updatedAt: current?.updatedAt ?? "1970-01-01T00:00:00.000Z",
    ...(!current || current.deleted ? { deleted: true } : {}), ...(current?.capture ? { capture: current.capture } : {}), favorite,
    favoriteUpdatedAt: new Date().toISOString() };
  writeDailyPhrases(data);
}
