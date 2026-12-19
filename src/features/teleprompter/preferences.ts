export type ReaderProfile = "interpretation" | "recording" | "demo";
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

const key = (profile:ReaderProfile, format?:ReaderFormat) =>
  "bej.teleprompter.v1."+profile+(format?"."+format:"");

export function readPreferences(profile: ReaderProfile, initialSpeed: number, initialSettings: Settings = defaults, format?:ReaderFormat): Preferences {
  const fallback: Preferences = {settings: {...initialSettings}, speed: initialSpeed, mode: "both"};
  try {
    // The legacy entry remains the seed for each format until its first save.
    const stored = format ? localStorage.getItem(key(profile,format)) : null;
    const raw = JSON.parse(stored ?? localStorage.getItem(key(profile)) ?? "null");
    if (!raw || typeof raw !== "object") return fallback;
    const s = raw.settings ?? {};
    const number = (name: keyof Settings, min: number, max: number, step = 1) => {
      const n = s[name];
      return Number.isFinite(n) && n >= min && n <= max
        ? Math.round(n * step) / step : Number(initialSettings[name]);
    };
    const color = (name: "ink" | "paper") =>
      typeof s[name] === "string" && /^#[a-f0-9]{6}$/i.test(s[name]) ? s[name] : defaults[name];
    return {
      ...(profile==="recording" && Number.isFinite(raw.horizontal) && raw.horizontal>=0 && raw.horizontal<=100
        ? {horizontal:raw.horizontal} : {}),
      ...(profile==="recording" && typeof raw.prompt==="boolean" ? {prompt:raw.prompt} : {}),
      mode: raw.mode === "left" || raw.mode === "right" ? raw.mode : "both",
      speed: Number.isFinite(raw.speed) ? raw.speed : initialSpeed,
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
  } catch {
    return fallback;
  }
}

export function savePreferences(profile: ReaderProfile, {settings,speed,mode,horizontal,prompt}: Preferences, format?:ReaderFormat) {
  try {
    localStorage.setItem(key(profile,format), JSON.stringify({settings,speed,mode,
      ...(profile==="recording"?{horizontal,prompt}:{})}));
    return true;
  } catch {
    return false;
  }
}
