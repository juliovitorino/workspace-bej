export type ReaderProfile = "small-talk" | "interpretation" | "recording" | "demo" | "rehearsal";
export type ReaderFormat = "9:16" | "16:9";
export type DisplayMode = "left" | "right" | "both";
export const defaults = {
  font: 36, spacing: 1.5, width: 92, margin: 16, align: "left" as "left"|"center"|"right",
  ink: "#f4f7fb", paper: "#101722", opacity: 100, guide: true, line: 38, autoHide: true,
};
export type Settings = typeof defaults;
export interface Preferences {
  horizontal?: number;
  prompt?: boolean;
  settings: Settings;
  speed: number;
  mode: DisplayMode;
}

export const preferenceKey = (profile:ReaderProfile, format?:ReaderFormat) =>
  "bej.teleprompter.v1."+profile+(format?"."+format:"");

export function readPreferences(profile: ReaderProfile, initialSpeed: number, initialSettings: Settings = defaults, format?:ReaderFormat): Preferences {
  const fallback: Preferences = {settings: {...initialSettings}, speed: initialSpeed, mode: "both"};
  try {
    // The legacy entry remains the seed for each format until its first save.
    const stored = format ? localStorage.getItem(preferenceKey(profile,format)) : null;
    const raw = JSON.parse(stored ?? localStorage.getItem(preferenceKey(profile)) ?? "null");
    return decodePreferences(profile, raw, fallback);
  } catch {
    return fallback;
  }
}

export function decodePreferences(profile: ReaderProfile, raw: Partial<Preferences> | null, fallback: Preferences): Preferences {
    const {settings: initialSettings, speed: initialSpeed} = fallback;
    if (!raw || typeof raw !== "object") return fallback;
    const s = raw.settings ?? initialSettings;
    const number = (name: keyof Settings, min: number, max: number, step = 1) => {
      const n = s[name];
      return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max
        ? Math.round(n * step) / step : Number(initialSettings[name]);
    };
    const color = (name: "ink" | "paper") =>
      typeof s[name] === "string" && /^#[a-f0-9]{6}$/i.test(s[name]) ? s[name] : defaults[name];
    return {
      ...(profile==="recording" && typeof raw.horizontal==="number" && Number.isFinite(raw.horizontal) && raw.horizontal>=0 && raw.horizontal<=100
        ? {horizontal:raw.horizontal} : {}),
      ...(profile==="recording" && typeof raw.prompt==="boolean" ? {prompt:raw.prompt} : {}),
      mode: raw.mode === "left" || raw.mode === "right" ? raw.mode : "both",
      speed: typeof raw.speed==="number" && Number.isFinite(raw.speed) ? raw.speed : initialSpeed,
      settings: {
        font: number("font",16,120), spacing: number("spacing",1,2.5,10),
        width: number("width",30,100), margin: number("margin",0,80),
        opacity: number("opacity",0,100), line: number("line",profile==="recording"?0:10,80),
        align: s.align === "center" || s.align === "right" ? s.align : defaults.align,
        ink: color("ink"), paper: color("paper"),
        guide: typeof s.guide === "boolean" ? s.guide : defaults.guide,
        autoHide: typeof s.autoHide === "boolean" ? s.autoHide : defaults.autoHide,
      },
    };
}

export function savePreferences(profile: ReaderProfile, {settings,speed,mode,horizontal,prompt}: Preferences, format?:ReaderFormat) {
  try {
    const storageKey = preferenceKey(profile,format);
    const value = {settings,speed,mode,...(profile==="recording"?{horizontal,prompt}:{})};
    const previous = localStorage.getItem(storageKey);
    let updatedAt = Date.now();
    if (previous) {
      try {
        const {updatedAt: timestamp, ...old} = JSON.parse(previous);
        const current = decodePreferences(profile, old, {settings:defaults, speed:0, mode});
        if (JSON.stringify(current) === JSON.stringify(decodePreferences(profile, value, value))) return true;
        if (Number.isSafeInteger(timestamp)) updatedAt = Math.max(updatedAt, timestamp + 1);
      } catch { /* Replace corrupt preferences on the next save. */ }
    }
    localStorage.setItem(storageKey, JSON.stringify({...value,updatedAt}));
    return true;
  } catch {
    return false;
  }
}
