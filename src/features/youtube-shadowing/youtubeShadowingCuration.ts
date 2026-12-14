import type { StudentLanguage } from "../../config/languages";

export type CuratedYouTubeVideo = { youtubeVideoId: string; title: string };

const youtubeId = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeShadowingCurationWithTitles(value: unknown, language: StudentLanguage): CuratedYouTubeVideo[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Curadoria BEJ inválida.");
  const data = value as { schemaVersion?: unknown; language?: unknown; videos?: unknown };
  if (data.schemaVersion !== 1 || data.language !== language || !Array.isArray(data.videos)) throw new Error("Contrato da curadoria incompatível.");
  const seen = new Set<string>();
  const visible: CuratedYouTubeVideo[] = [];
  for (const item of data.videos) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Short inválido na curadoria.");
    const video = item as { short?: unknown; visible?: unknown; title?: unknown };
    if (typeof video.short !== "string" || !youtubeId.test(video.short) || typeof video.visible !== "boolean") throw new Error("Short ou visibilidade inválidos na curadoria.");
    if (video.title !== undefined && (typeof video.title !== "string" || video.title.trim().length > 200)) throw new Error("Título inválido na curadoria.");
    if (seen.has(video.short)) throw new Error("Short duplicado na curadoria.");
    seen.add(video.short);
    if (video.visible) visible.push({ youtubeVideoId: video.short, title: typeof video.title === "string" ? video.title.trim() : "" });
  }
  return visible;
}

export function parseYouTubeShadowingCuration(value: unknown, language: StudentLanguage): string[] {
  return parseYouTubeShadowingCurationWithTitles(value, language).map(video => video.youtubeVideoId);
}

export async function loadYouTubeShadowingCuration(language: StudentLanguage): Promise<CuratedYouTubeVideo[]> {
  const response = await fetch(`${import.meta.env.BASE_URL}youtube-shadowing/curadoria-${language}.json`, { cache: "no-cache" });
  if (!response.ok) throw new Error("Não foi possível obter a curadoria.");
  return parseYouTubeShadowingCurationWithTitles(await response.json(), language);
}
