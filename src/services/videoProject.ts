/** BEJ Video Studio 1.0 — portable project metadata only. Never embed media bytes. */
export interface VideoHighlight {
  text: string;
  startSeconds: number | null;
  endSeconds: number | null;
}
export interface VideoCut {
  startSeconds: number;
  endSeconds: number;
  source: "automatic" | "manual";
}
export interface VideoProject {
  schemaVersion: 1;
  id: string;
  intentionId: string;
  title: string;
  script: string;
  customCuts?: string;
  usagePattern?: string;
  usagePatternStart?: number;
  usagePatternDuration?: number;
  createdAt: string;
  updatedAt: string;
  revision: number;
  /** Filename hint only: video is always stored on the MacBook. */
  localVideoFilename?: string;
  highlights: VideoHighlight[];
  cuts: VideoCut[];
  output: { aspectRatio: "9:16"; format: "mp4" };
}
export function extractHighlights(script: string): VideoHighlight[] {
  const found = new Set<string>();
  for (const match of script.matchAll(/\*([^*\n]+)\*/g)) {
    const text = match[1].trim();
    if (text) found.add(text);
  }
  return [...found].map(text => ({ text, startSeconds: null, endSeconds: null }));
}
export function toVideoProject(value: unknown): VideoProject {
  if (!value || typeof value !== "object") throw new Error("Projeto inválido");
  const p = value as Record<string, unknown>;
  for (const key of ["id", "intentionId", "title", "script", "createdAt", "updatedAt"]) {
    if (typeof p[key] !== "string") throw new Error("Campo inválido: " + key);
  }
  if (p.schemaVersion !== undefined && p.schemaVersion !== 1) throw new Error("Versão de projeto incompatível");
  const cuts: VideoCut[] = Array.isArray(p.cuts) ? p.cuts.map((cut: unknown) => {
    const c = cut as Partial<VideoCut>;
    if (!c || !Number.isFinite(c.startSeconds) || !Number.isFinite(c.endSeconds) ||
        (c.startSeconds as number) < 0 || (c.endSeconds as number) <= (c.startSeconds as number) ||
        (c.source !== "automatic" && c.source !== "manual")) throw new Error("Intervalo de corte inválido");
    return { startSeconds: c.startSeconds!, endSeconds: c.endSeconds!, source: c.source };
  }) : [];
  return {
    schemaVersion: 1, id: p.id as string, intentionId: p.intentionId as string,
    title: p.title as string, script: p.script as string,
    customCuts: typeof p.customCuts === "string" ? p.customCuts.slice(0, 10000) : "",
    usagePattern: typeof p.usagePattern === "string" ? p.usagePattern.slice(0, 300) : "",
    usagePatternStart: typeof p.usagePatternStart === "number" && Number.isFinite(p.usagePatternStart) && p.usagePatternStart >= 0 ? p.usagePatternStart : 0,
    usagePatternDuration: typeof p.usagePatternDuration === "number" && Number.isFinite(p.usagePatternDuration) && p.usagePatternDuration > 0 ? p.usagePatternDuration : 5,
    createdAt: p.createdAt as string, updatedAt: p.updatedAt as string,
    revision: typeof p.revision === "number" && Number.isInteger(p.revision) && p.revision >= 1 ? p.revision : 1,
    localVideoFilename: typeof p.localVideoFilename === "string" ? p.localVideoFilename.split(/[\\/]/).pop() : undefined,
    highlights: extractHighlights(p.script as string),
    cuts,
    output: { aspectRatio: "9:16", format: "mp4" }
  };
}
