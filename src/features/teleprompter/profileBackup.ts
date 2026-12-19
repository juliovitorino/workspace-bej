import {decodePreferences, defaults, preferenceKey, type Preferences, type ReaderFormat, type ReaderProfile} from "./preferences";
import {loadStudio} from "../recording/studioPreferences";

const archiveKey = "bej.teleprompter.archive.v1";
const profiles: ReaderProfile[] = ["recording", "interpretation", "demo"];
const formats: ReaderFormat[] = ["9:16", "16:9"];
type Entry = {
  deviceId: string;
  profile: ReaderProfile;
  format: ReaderFormat;
  updatedAt: number;
  value: Preferences;
};

function clean(profile: ReaderProfile, value: Preferences) {
  return decodePreferences(profile, value, {settings: defaults, speed: 130, mode: "both"});
}

export function mergeProfiles(...sources: unknown[]): Entry[] {
  const entries = new Map<string, Entry>();
  for (const source of sources) {
    if (source === undefined) continue;
    if (!Array.isArray(source)) throw new Error("Perfis de teleprompter inválidos.");
    for (const item of source) {
      const {deviceId, profile, format, updatedAt, value} = item ?? {};
      if (typeof deviceId !== "string" || !deviceId || deviceId.length > 128 ||
          !profiles.includes(profile) || !formats.includes(format) ||
          !Number.isSafeInteger(updatedAt) || updatedAt < 0 ||
          !Number.isFinite(value?.speed) || !value.settings || typeof value.settings !== "object") {
        throw new Error("Perfil de teleprompter inválido.");
      }
      const id = JSON.stringify([deviceId, profile, format]);
      const previous = entries.get(id);
      if (!previous || previous.updatedAt < updatedAt) {
        entries.set(id, {deviceId, profile, format, updatedAt, value: clean(profile,value)});
      }
    }
  }
  return [...entries.values()];
}

function archivedProfiles() {
  return mergeProfiles(JSON.parse(localStorage.getItem(archiveKey) ?? "[]"));
}

export function profileSnapshot(deviceId: string): Entry[] {
  const entries = archivedProfiles().filter(entry => entry.deviceId !== deviceId);
  for (const profile of profiles) {
    for (const format of formats) {
      const stored = localStorage.getItem(preferenceKey(profile,format)) ?? localStorage.getItem(preferenceKey(profile));
      if (!stored) continue;
      let raw;
      try { raw = JSON.parse(stored); } catch { continue; }
      if (!raw?.settings) continue;
      const value = clean(profile,raw);
      if (profile === "recording") {
        const studio = loadStudio();
        value.horizontal ??= studio.horizontal;
        value.prompt ??= studio.prompt;
      }
      entries.push({deviceId, profile, format, updatedAt: Number.isSafeInteger(raw.updatedAt) ? raw.updatedAt : 0, value});
    }
  }
  return entries;
}

export function applyProfiles(deviceId: string, incoming: Entry[]) {
  if (!incoming.length) return;
  // Re-read at confirmation time so changes made during preview survive.
  const local = profileSnapshot(deviceId);
  const merged = mergeProfiles(local, incoming);
  const foreign = merged.filter(entry => entry.deviceId !== deviceId);
  if (foreign.length) localStorage.setItem(archiveKey, JSON.stringify(foreign));
  for (const entry of merged) {
    if (entry.deviceId !== deviceId) continue;
    const previous = local.find(p => p.deviceId === deviceId && p.profile === entry.profile && p.format === entry.format);
    if (previous && previous.updatedAt >= entry.updatedAt) continue;
    localStorage.setItem(preferenceKey(entry.profile,entry.format), JSON.stringify({...entry.value, updatedAt:entry.updatedAt}));
  }
}
