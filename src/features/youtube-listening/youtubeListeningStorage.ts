import { STUDY_CHANGED } from "../study/studyStorage";

export const YOUTUBE_LISTENING_KEY = "bej-youtube-listening-v1";
export const MAX_YOUTUBE_LISTENING_VIDEOS_PER_LANGUAGE = 10;
const videoKey = (v: Pick<YouTubeListeningVideo, "language" | "youtubeVideoId">) => `${v.language}:${v.youtubeVideoId}`;
export interface YouTubeListeningVideo {
  id: string;
  youtubeVideoId: string;
  url: string;
  title: string;
  language: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}
export interface YouTubeListeningFavorite { language: string; youtubeVideoId: string; favorite: boolean; updatedAt: string }
export interface YouTubeListeningLibrary { schemaVersion: 1; videos: YouTubeListeningVideo[]; favorites?: YouTubeListeningFavorite[] }

const empty = (): YouTubeListeningLibrary => ({ schemaVersion: 1, videos: [] });
const videoIdPattern = /^[a-zA-Z0-9_-]{11}$/;
const timestamp = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
export function parseYouTubeVideoId(input: string): string | null {
  try {
    const url = new URL(input.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    let id: string | null = null;
    if (host === "youtu.be" || host === "www.youtu.be") id = url.pathname.split("/")[1] ?? null;
    else if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else if (/^\/(shorts|embed)\//.test(url.pathname)) id = url.pathname.split("/")[2] ?? null;
    }
    return id && videoIdPattern.test(id) ? id : null;
  } catch { return null; }
}
export function validateYouTubeListeningLibrary(value: unknown): YouTubeListeningLibrary {
  if (value === undefined || value === null) return empty();
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Biblioteca YouTube Listening inválida.");
  const obj = value as Partial<YouTubeListeningLibrary>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.videos) || obj.videos.length > 3000) throw new Error("Biblioteca YouTube Listening incompatível.");
  const seen = new Set<string>();
  const videos = obj.videos.map(v => {
    if (!v || typeof v.id !== "string" || v.id.length > 128 || !v.id ||
      typeof v.youtubeVideoId !== "string" || !videoIdPattern.test(v.youtubeVideoId) ||
      typeof v.url !== "string" || parseYouTubeVideoId(v.url) !== v.youtubeVideoId ||
      typeof v.title !== "string" || v.title.length > 200 ||
      typeof v.language !== "string" || v.language.length > 20 ||
      !timestamp(v.createdAt) || !timestamp(v.updatedAt) ||
      (v.deletedAt !== undefined && !timestamp(v.deletedAt))) throw new Error("Vídeo YouTube Listening inválido.");
    if (seen.has(videoKey(v))) throw new Error("Vídeo duplicado na biblioteca para este idioma.");
    seen.add(videoKey(v));
    return { ...v, url: `https://www.youtube.com/watch?v=${v.youtubeVideoId}` };
  });
  const favorites = obj.favorites === undefined ? [] : obj.favorites;
  if (!Array.isArray(favorites) || favorites.length > 3000) throw new Error("Favoritos YouTube Listening inválidos.");
  const seenFavorites = new Set<string>();
  const validatedFavorites = favorites.map(entry => {
    if (!entry || typeof entry !== "object" || typeof entry.language !== "string" || entry.language.length > 20 ||
      typeof entry.youtubeVideoId !== "string" || !videoIdPattern.test(entry.youtubeVideoId) ||
      typeof entry.favorite !== "boolean" || !timestamp(entry.updatedAt)) throw new Error("Favorito YouTube Listening inválido.");
    const key = entry.language + ":" + entry.youtubeVideoId;
    if (seenFavorites.has(key)) throw new Error("Favorito duplicado na biblioteca.");
    seenFavorites.add(key);
    return { language: entry.language, youtubeVideoId: entry.youtubeVideoId, favorite: entry.favorite, updatedAt: entry.updatedAt };
  });
  return { schemaVersion: 1, videos, favorites: validatedFavorites };
}
export function readYouTubeListeningLibrary(): YouTubeListeningLibrary {
  const raw = localStorage.getItem(YOUTUBE_LISTENING_KEY);
  return validateYouTubeListeningLibrary(raw ? JSON.parse(raw) : undefined);
}
export function writeYouTubeListeningLibrary(library: YouTubeListeningLibrary): void {
  localStorage.setItem(YOUTUBE_LISTENING_KEY, JSON.stringify(validateYouTubeListeningLibrary(library)));
  window.dispatchEvent(new Event(STUDY_CHANGED));
}
export function mergeYouTubeListeningLibraries(...libraries: YouTubeListeningLibrary[]): YouTubeListeningLibrary {
  const merged = new Map<string, YouTubeListeningVideo>();
  for (const library of libraries) for (const video of validateYouTubeListeningLibrary(library).videos) {
    const key = videoKey(video);
    const existing = merged.get(key);
    // Last-write-wins with deterministic tie breaking; deletion tombstones prevent resurrection.
    const revision = (v: YouTubeListeningVideo) => v.deletedAt && v.deletedAt > v.updatedAt ? v.deletedAt : v.updatedAt;
    if (!existing || revision(video) > revision(existing) ||
      (revision(video) === revision(existing) && (Boolean(video.deletedAt) !== Boolean(existing.deletedAt)
        ? Boolean(video.deletedAt) : JSON.stringify(video) > JSON.stringify(existing)))) merged.set(key, video);
  }
  const favorites = new Map<string, YouTubeListeningFavorite>();
  for (const library of libraries) for (const entry of validateYouTubeListeningLibrary(library).favorites ?? []) {
    const key = entry.language + ":" + entry.youtubeVideoId;
    const previous = favorites.get(key);
    if (!previous || entry.updatedAt > previous.updatedAt ||
      (entry.updatedAt === previous.updatedAt && !entry.favorite && previous.favorite)) favorites.set(key, entry);
  }
  return validateYouTubeListeningLibrary({ schemaVersion: 1, videos: [...merged.values()].sort((a,b) => a.youtubeVideoId.localeCompare(b.youtubeVideoId)), favorites: [...favorites.values()].sort((a,b) => (a.language + ":" + a.youtubeVideoId).localeCompare(b.language + ":" + b.youtubeVideoId)) });
}
export function addYouTubeListeningVideo(library: YouTubeListeningLibrary, input: string, language: string): YouTubeListeningLibrary {
  const youtubeVideoId = parseYouTubeVideoId(input);
  if (!youtubeVideoId) throw new Error("Informe uma URL válida de vídeo do YouTube.");
  const existing = library.videos.find(v => v.youtubeVideoId === youtubeVideoId && v.language === language);
  if (existing && !existing.deletedAt) throw new Error("Este vídeo já está na sua biblioteca deste idioma.");
  if (library.videos.filter(v => !v.deletedAt && v.language === language).length >= MAX_YOUTUBE_LISTENING_VIDEOS_PER_LANGUAGE) throw new Error("Limite de 10 vídeos por idioma atingido. Exclua um vídeo antes de adicionar outro.");
  const now = new Date().toISOString();
  const video: YouTubeListeningVideo = { id: existing?.id ?? crypto.randomUUID(), youtubeVideoId,
    url: `https://www.youtube.com/watch?v=${youtubeVideoId}`, title: existing?.title ?? "", language,
    createdAt: existing?.createdAt ?? now, updatedAt: now };
  return validateYouTubeListeningLibrary({ schemaVersion: 1, videos: [...library.videos.filter(v => !(v.youtubeVideoId === youtubeVideoId && v.language === language)), video], favorites: library.favorites });
}
export function deleteYouTubeListeningVideo(library: YouTubeListeningLibrary, id: string): YouTubeListeningLibrary {
  const now = new Date().toISOString();
  return validateYouTubeListeningLibrary({ schemaVersion: 1, videos: library.videos.map(v => v.id === id ? { ...v, updatedAt: now, deletedAt: now } : v), favorites: library.favorites });
}

export function setYouTubeListeningFavorite(library: YouTubeListeningLibrary, language: string, youtubeVideoId: string, favorite: boolean): YouTubeListeningLibrary {
  if (!videoIdPattern.test(youtubeVideoId)) throw new Error("Vídeo inválido.");
  const updatedAt = new Date().toISOString();
  return validateYouTubeListeningLibrary({ ...library, favorites: [
    ...(library.favorites ?? []).filter(v => v.language !== language || v.youtubeVideoId !== youtubeVideoId),
    { language, youtubeVideoId, favorite, updatedAt }
  ] });
}
