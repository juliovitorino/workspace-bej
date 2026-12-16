import type { SourceLanguage, StudentLanguage } from "../config/languages";
import type { HashmapData, HashmapExampleV4 } from "../types/hashmap";

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isExampleV4(value: unknown): value is HashmapExampleV4 {
  return isObject(value) && typeof value.id === "string" &&
    typeof value.exampleItem === "string" && typeof value.intent === "string";
}

export function isCachedHashmapV4(value: unknown, language: StudentLanguage, source: SourceLanguage): value is HashmapData {
  if (!isObject(value) || !isObject(value.metadata) ||
      value.metadata.schemaVersion !== "4.0.0" || value.metadata.language !== language ||
      value.metadata.sourceLanguage !== source ||
      !Array.isArray(value.mentalMap) || !value.mentalMap.length) return false;

  return value.mentalMap.every((item: unknown) =>
    isObject(item) && typeof item.id === "string" &&
    typeof item.intention === "string" && typeof item.english === "string" &&
    Array.isArray(item.sourceTags) && item.sourceTags.every((tag: unknown) => typeof tag === "string") &&
    Array.isArray(item.targetTags) && item.targetTags.every((tag: unknown) => typeof tag === "string") &&
    Array.isArray(item.examples) && item.examples.every((example: unknown) =>
      isExampleV4(example) && typeof (example as unknown as Record<string, unknown>).pt === "string" &&
      typeof (example as unknown as Record<string, unknown>).en === "string")
  );
}
