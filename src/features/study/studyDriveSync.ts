import {deviceId} from "./deviceId";
import {profileSnapshot, mergeProfiles, applyProfiles} from "../teleprompter/profileBackup";
export {deviceId};
import {applyRecording,recordingSnapshot} from "../recording/recordingStore";
import {emptyRecording,mergeRecording,validateRecording,type RecordingData} from "../recording/recordingSync";
import { readYouTubeListeningLibrary, writeYouTubeListeningLibrary, validateYouTubeListeningLibrary, mergeYouTubeListeningLibraries, type YouTubeListeningLibrary } from "../youtube-listening/youtubeListeningStorage";
import { readYouTubeShadowingLibrary, writeYouTubeShadowingLibrary, validateYouTubeShadowingLibrary, mergeYouTubeShadowingLibraries, type YouTubeShadowingLibrary } from "../youtube-shadowing/youtubeShadowingStorage";
import { mergeDailyPhrases, readDailyPhrases, validateDailyPhrases, writeDailyPhrases, type DailyPhraseData } from "../daily-phrases/dailyPhraseStorage";
import { FAVORITE_CHUNKS_KEY, parseFavoriteChunks, readFavoriteChunks, type FavoriteChunk } from "../../utils/favoriteChunks";
import { MAX_BACKUP_BYTES, serializeStudyBackup, backupOf, mergeStudyData, parseStudyBackup, readStudyCheckpoints, readStudyStore, reconcileOrphanedCheckpoints, updateStudyStore, STUDY_CHANGED, StudyError, type StudyBackup, type StudyData, type StudySession } from "./studyStorage";
import type { StudentLanguage } from "../../config/languages";
import { studyTracker } from "./studyTrackingService";
import { mergeWyrAnswers, readWyrAnswers, saveWyrAnswers, validateWyrAnswers, readWyrProgress, validateWyrProgress, mergeWyrProgress, writeWyrProgress, type WyrCustomAnswers, type WyrProgressSync } from "../would-you-rather/wouldYouRatherStorage";

import { readSmallTalkSync, validateSmallTalkSync, mergeSmallTalkSync, writeSmallTalkSync, type SmallTalkSyncData } from "./smallTalkDriveSync";
import { mergeChunkLikes, readChunkLikes, validateChunkLikes, writeChunkLikes, type ChunkLikes } from "../../utils/chunkLikes";

const FOLDER_KEY = "bej-sync-folder-v1";
const PENDING_PUBLICATION_KEY = "bej-sync-pending-publication-v1";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const SCOPE = "https://www.googleapis.com/auth/drive.file";
export type SyncFile = { recording?:RecordingData; schemaVersion: 1; kind: "bej-study-sync"; deviceId: string; exportedAt: string; study: StudyBackup; favorites: FavoriteChunk[]; wyrAnswers?: WyrCustomAnswers; wyrProgress?: WyrProgressSync; smallTalk?: SmallTalkSyncData; likes?: ChunkLikes; dailyPhrases?: DailyPhraseData; youtubeShadowing?: YouTubeShadowingLibrary; youtubeListening?: YouTubeListeningLibrary };
export type DriveFile = { id: string; name: string };
export type SyncBaseline = { study: string; checkpoints: string; favorites: string; wyrAnswers: string; wyrProgress: string; smallTalk: string; likes: string; dailyPhrases: string; youtubeShadowing: string; youtubeListening: string };
export type PendingDrivePublication = { folder: string; deviceId: string; startedAt: string };

/** A failed Drive upload never undoes a completed local merge. Persist the pending state across reloads. */
export function pendingDrivePublication(): PendingDrivePublication | null {
  const raw = localStorage.getItem(PENDING_PUBLICATION_KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const pending = value as Partial<PendingDrivePublication>;
    return typeof pending.folder === "string" && typeof pending.deviceId === "string" &&
      typeof pending.startedAt === "string" && pending.deviceId === deviceId() ? pending as PendingDrivePublication : null;
  } catch { return null; }
}
export function markPendingDrivePublication(folder: string): PendingDrivePublication {
  const pending = { folder, deviceId: deviceId(), startedAt: new Date().toISOString() };
  localStorage.setItem(PENDING_PUBLICATION_KEY, JSON.stringify(pending));
  return pending;
}
export function clearPendingDrivePublication(folder: string): void {
  if (pendingDrivePublication()?.folder === folder) localStorage.removeItem(PENDING_PUBLICATION_KEY);
}

/** Dashboard may include durable active checkpoints that are deliberately absent from backup JSON. */
export function studySyncDiagnostics(): { rows: { language: StudentLanguage; completedSeconds: number; checkpointSeconds: number; checkpoints: StudySession[] }[] } {
  const data = readStudyStore().studyData;
  const completedIds = new Set(data.sessions.map(session => session.id));
  const checkpoints = readStudyCheckpoints().filter(session => !completedIds.has(session.id));
  const languages = new Set<StudentLanguage>([
    ...data.sessions.map(session => session.language),
    ...data.manualAdjustments.map(adjustment => adjustment.language),
    ...checkpoints.map(session => session.language)
  ]);
  return { rows: [...languages].sort().map(language => ({
    language,
    completedSeconds: data.sessions.filter(session => session.language === language).reduce((sum, session) => sum + session.activeSeconds, 0) +
      data.manualAdjustments.filter(adjustment => adjustment.language === language).reduce((sum, adjustment) => sum + adjustment.seconds, 0),
    checkpointSeconds: checkpoints.filter(session => session.language === language).reduce((sum, session) => sum + session.activeSeconds, 0),
    checkpoints: checkpoints.filter(session => session.language === language)
  })) };
}

export function folderId(): string { return localStorage.getItem(FOLDER_KEY) ?? ""; }
export function saveFolder(input: string): string {
  const value = input.trim();
  const match = value.match(/(?:drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/)([A-Za-z0-9_-]+)/);
  const id = match?.[1] ?? (/^[A-Za-z0-9_-]{15,}$/.test(value) ? value : "");
  if (!id) throw new Error("Invalid Google Drive folder link or ID.");
  localStorage.setItem(FOLDER_KEY, id);
  return id;
}
type TokenResponse = { access_token?: string; error?: string };
type TokenClient = { requestAccessToken: (options?: { prompt?: string }) => void };
type GoogleIdentity = { accounts: { oauth2: { initTokenClient: (options: { client_id: string; scope: string; callback: (response: TokenResponse) => void }) => TokenClient } } };
declare global { interface Window { google?: GoogleIdentity } }
let scriptPromise: Promise<void> | undefined;
async function loadGoogle(): Promise<void> {
  if (window.google) return;
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client"; script.async = true;
    script.onload = () => window.google ? resolve() : reject(new Error("Google Identity Services unavailable."));
    script.onerror = () => reject(new Error("Could not load Google sign-in."));
    document.head.appendChild(script);
  });
  return scriptPromise;
}
/** Called only by a user click; OAuth token stays in memory, never localStorage. */
export async function authorizeDrive(): Promise<string> {
  if (!GOOGLE_CLIENT_ID) throw new Error("Configure VITE_GOOGLE_CLIENT_ID before using Drive Sync.");
  await loadGoogle();
  return new Promise((resolve, reject) => {
    window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID!, scope: SCOPE,
      callback: response => response.access_token ? resolve(response.access_token) : reject(new Error(response.error || "Google authorization cancelled."))
    }).requestAccessToken({ prompt: "consent" });
  });
}
/** Retry only read-only Drive requests. Never replay POST/PATCH: a write may have succeeded remotely. */
async function request(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const endpoint = url.startsWith(API) ? "files" : url.startsWith(UPLOAD) ? "upload" : "unknown";
  const attempts = method === "GET" ? 3 : 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { ...init, headers: { Authorization: "Bearer " + token, ...init.headers } });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (attempt < attempts) {
        await new Promise(resolve => setTimeout(resolve, 250 * attempt));
        continue;
      }
      // Do not include OAuth tokens, file IDs or user data in diagnostics.
      throw new Error("Google Drive " + method + " network failure: " + message + " (" + endpoint + ", attempt " + attempt + "/" + attempts + ")");
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 200);
      throw new Error("Google Drive " + method + " HTTP " + response.status + " (" + endpoint + "): " + detail);
    }
    return response;
  }
  throw new Error("Google Drive " + method + " network failure.");
}
export async function listSyncFiles(token: string, folder: string): Promise<DriveFile[]> {
  const result: DriveFile[] = []; let pageToken = "";
  do {
    const params = new URLSearchParams({ q: `'${folder}' in parents and trashed = false and mimeType = 'application/json'`, fields: "nextPageToken,files(id,name)", pageSize: "100" });
    if (pageToken) params.set("pageToken", pageToken);
    const body = await (await request(token, `${API}?${params}`)).json() as { files?: DriveFile[]; nextPageToken?: string };
    result.push(...(body.files ?? []).filter(f => /^bej-study-[a-f0-9-]+\.json$/.test(f.name)));
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);
  return result;
}
export async function readSyncFile(token: string, file: DriveFile): Promise<SyncFile> {
  const response = await request(token, `${API}/${encodeURIComponent(file.id)}?alt=media`);
  const text = await response.text();
  if (new Blob([text]).size > 6 * 1024 * 1024) throw new Error("Sync file too large.");
  const data: unknown = JSON.parse(text);
  if (!data || typeof data !== "object") throw new Error("Invalid sync file.");
  const v = data as Partial<SyncFile>;
  if (v.schemaVersion !== 1 || v.kind !== "bej-study-sync" || typeof v.deviceId !== "string" ||
      !Array.isArray(v.favorites) || !v.study) throw new Error(`Invalid BEJ sync file: ${file.name}`);
  const study = parseStudyBackup(JSON.stringify(v.study));
  // Reject malformed favorites instead of silently dropping entries.
  const favorites = parseFavoriteChunks(JSON.stringify(v.favorites));
  if (favorites.length !== v.favorites.length) throw new Error(`Invalid favorites in ${file.name}`);
  return { schemaVersion: 1, kind: "bej-study-sync", deviceId: v.deviceId, recording:v.recording===undefined?undefined:validateRecording(v.recording), exportedAt: String(v.exportedAt), study, favorites, wyrAnswers: validateWyrAnswers(v.wyrAnswers), wyrProgress: v.wyrProgress === undefined ? undefined : validateWyrProgress(v.wyrProgress), smallTalk: v.smallTalk === undefined ? undefined : validateSmallTalkSync(v.smallTalk), likes: v.likes === undefined ? undefined : validateChunkLikes(v.likes), dailyPhrases: v.dailyPhrases === undefined ? undefined : validateDailyPhrases(v.dailyPhrases), youtubeShadowing: v.youtubeShadowing === undefined ? undefined : validateYouTubeShadowingLibrary(v.youtubeShadowing), youtubeListening: v.youtubeListening === undefined ? undefined : validateYouTubeListeningLibrary(v.youtubeListening) };
}
/** Prevent a live checkpoint from being silently omitted from a Drive snapshot. */
export function assertNoUncommittedCheckpoints(): void {
  const completedIds = new Set(readStudyStore().studyData.sessions.map(item => item.id));
  if (readStudyCheckpoints().some(item => item.module !== "extra-activities" && !completedIds.has(item.id)))
    throw new StudyError("otherTab");
}
export async function createSnapshot(): Promise<SyncFile> {
  await studyTracker.seal();
  // Reconcile durable, orphaned checkpoints before capturing the local backup.
  // Live module owners keep their checkpoints; those are never forcibly closed.
  await reconcileOrphanedCheckpoints();
  assertNoUncommittedCheckpoints();
  const recording=await recordingSnapshot();
  return { schemaVersion: 1, kind: "bej-study-sync", deviceId: deviceId(), recording,
    exportedAt: new Date().toISOString(), study: {...backupOf(readStudyStore()), teleprompter: profileSnapshot(deviceId())}, favorites: readFavoriteChunks(), wyrAnswers: readWyrAnswers(), wyrProgress: readWyrProgress(), smallTalk: readSmallTalkSync(), likes: readChunkLikes(), dailyPhrases: readDailyPhrases(), youtubeShadowing: readYouTubeShadowingLibrary(), youtubeListening: readYouTubeListeningLibrary() };
}
/** Protect all locally editable sync domains during the preview/confirmation interval. */
export function syncBaseline(): SyncBaseline {
  return { study: JSON.stringify(readStudyStore()), checkpoints: JSON.stringify(readStudyCheckpoints()), favorites: JSON.stringify(readFavoriteChunks()), wyrAnswers: JSON.stringify(readWyrAnswers()), wyrProgress: JSON.stringify(readWyrProgress()), smallTalk: JSON.stringify(readSmallTalkSync()), likes: JSON.stringify(readChunkLikes()), dailyPhrases: JSON.stringify(readDailyPhrases()), youtubeShadowing: JSON.stringify(readYouTubeShadowingLibrary()), youtubeListening: JSON.stringify(readYouTubeListeningLibrary()) };
}
export async function uploadSnapshot(token: string, folder: string, files: DriveFile[], snapshot: SyncFile): Promise<void> {
  const name = `bej-study-${snapshot.deviceId}.json`;
  const matches = files.filter(f => f.name === name);
  if (matches.length > 1) throw new Error("Duplicate device files in Drive. Resolve before exporting.");
  // Retain compatibility with older devices while their v1 limits allow it.
  const compact = serializeStudyBackup(snapshot.study);
  const legacy = JSON.stringify(snapshot);
  const maxSync = 6 * 1024 * 1024;
  const content = new Blob([JSON.stringify(snapshot.study)]).size <= MAX_BACKUP_BYTES && new Blob([legacy]).size <= maxSync
    ? legacy : JSON.stringify({ ...snapshot, study: JSON.parse(compact) });
  if (new Blob([content]).size > maxSync) throw new StudyError("tooLarge");
  if (matches.length) {
    // Existing device file: update only its bytes. A media PATCH avoids multipart
    // processing and metadata changes, which are unnecessary for a routine sync.
    await request(token, `${UPLOAD}/${encodeURIComponent(matches[0].id)}?uploadType=media`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: content
    });
    return;
  }
  // Mobile WebKit can fail the multipart/related POST before returning an HTTP response.
  // Create metadata with ordinary JSON, then upload bytes through the same media PATCH
  // already used for existing files. Never retry a write blindly.
  const metadata = { name, parents: [folder], mimeType: "application/json" };
  let createdId: string;
  try {
    const created = await request(token, API + "?fields=id", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(metadata)
    });
    const result = await created.json() as { id?: string };
    if (!result.id) throw new Error("Google Drive create returned no file ID.");
    createdId = result.id;
  } catch (cause) {
    // The POST might have succeeded remotely even if its response was lost.
    // Reconcile by name before deciding whether publication is still pending.
    let matchesAfterFailure: DriveFile[];
    try {
      matchesAfterFailure = (await listSyncFiles(token, folder)).filter(file => file.name === name);
    } catch {
      throw cause;
    }
    if (matchesAfterFailure.length !== 1) throw cause;
    createdId = matchesAfterFailure[0].id;
  }
  await request(token, `${UPLOAD}/${encodeURIComponent(createdId)}?uploadType=media`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: content
  });
}
/** Publish a fresh local snapshot. Safe to retry after a failed upload; never reapplies the merge. */
export async function publishCurrentSnapshot(token: string, folder: string, inspectedFiles?: DriveFile[]): Promise<void> {
  if (readStudyStore().extraActivity) throw new Error("Finish the extra activity before publishing to Drive.");
  const snapshot = await createSnapshot();
  const baseline = syncBaseline();
  if (JSON.stringify(snapshot.likes) !== baseline.likes) throw new Error("Chunk likes changed during Drive snapshot. Retry.");
  assertNoUncommittedCheckpoints();
  // During confirmation, the same Drive listing was already read and validated in the preview.
  // Avoid a redundant GET immediately after the mobile browser starts a safety-backup download.
  // Standalone publication/retry still obtains a fresh listing.
  const files = inspectedFiles ?? await listSyncFiles(token, folder);
  await uploadSnapshot(token, folder, files, snapshot);
  if (JSON.stringify(syncBaseline()) !== JSON.stringify(baseline))
    throw new Error("Local study data changed during Drive upload. Publish again.");
}
export function combineSyncFiles(local: SyncFile, incoming: SyncFile[]): { teleprompter: ReturnType<typeof mergeProfiles>; recording?:RecordingData; study: StudyData; favorites: FavoriteChunk[]; newSessions: number; newAdjustments: number; conflicts: string[]; wyrAnswers: WyrCustomAnswers; wyrProgress: WyrProgressSync; smallTalk: SmallTalkSyncData; likes: ChunkLikes; dailyPhrases: DailyPhraseData; youtubeShadowing: YouTubeShadowingLibrary; youtubeListening: YouTubeListeningLibrary } {
  const teleprompter = mergeProfiles(local.study.teleprompter, ...incoming.map(file => file.study.teleprompter));
  let recording=local.recording&&validateRecording(local.recording);
  let study = local.study.studyData;
  let newSessions = 0, newAdjustments = 0;
  const conflicts: string[] = [];
  let wyrAnswers = validateWyrAnswers(local.wyrAnswers);
  let wyrProgress = validateWyrProgress(local.wyrProgress);
  let smallTalk = validateSmallTalkSync(local.smallTalk ?? readSmallTalkSync());
  let likes = validateChunkLikes(local.likes ?? {});
  let dailyPhrases = validateDailyPhrases(local.dailyPhrases ?? {});
  let youtubeShadowing = validateYouTubeShadowingLibrary(local.youtubeShadowing);
  let youtubeListening = validateYouTubeListeningLibrary(local.youtubeListening);
  const favoriteMap = new Map<string, FavoriteChunk>();
  for (const favorite of local.favorites) favoriteMap.set(`${favorite.language}:${favorite.type ?? "chunk"}:${favorite.id}`, favorite);
  for (const remote of incoming) {
    wyrAnswers = mergeWyrAnswers(wyrAnswers, validateWyrAnswers(remote.wyrAnswers));
    if (remote.wyrProgress) wyrProgress = mergeWyrProgress(wyrProgress, remote.wyrProgress);
    if(remote.recording)recording=mergeRecording(recording??emptyRecording(),remote.recording);
    if (remote.smallTalk) smallTalk = mergeSmallTalkSync(smallTalk, remote.smallTalk);
    if (remote.likes) likes = mergeChunkLikes(likes, remote.likes);
    if (remote.dailyPhrases) dailyPhrases = mergeDailyPhrases(dailyPhrases, remote.dailyPhrases);
    if (remote.youtubeShadowing) youtubeShadowing = mergeYouTubeShadowingLibraries(youtubeShadowing, remote.youtubeShadowing);
    if (remote.youtubeListening) youtubeListening = mergeYouTubeListeningLibraries(youtubeListening, remote.youtubeListening);
    const merged = mergeStudyData(study, remote.study.studyData);
    study = { ...merged.studyData, goals: local.study.studyData.goals, monthlyGoals: local.study.studyData.monthlyGoals };
    newSessions += merged.newSessions; newAdjustments += merged.newAdjustments;
    conflicts.push(...merged.conflicts.map(c => `${remote.deviceId}: ${c}`));
    for (const favorite of remote.favorites) favoriteMap.set(`${favorite.language}:${favorite.type ?? "chunk"}:${favorite.id}`, favorite);
  }
  return { teleprompter, recording, study, favorites: [...favoriteMap.values()], wyrAnswers, wyrProgress, smallTalk, likes, dailyPhrases, youtubeShadowing, youtubeListening, newSessions, newAdjustments, conflicts };
}
export async function applySync(merged: ReturnType<typeof combineSyncFiles>, baseline: SyncBaseline): Promise<void> {
  if (merged.conflicts.length) throw new Error("Conflicting records: synchronization cancelled.");
  const unchangedAuxiliaryData = () => JSON.stringify(readFavoriteChunks()) === baseline.favorites &&
    JSON.stringify(readWyrAnswers()) === baseline.wyrAnswers &&
    JSON.stringify(readWyrProgress()) === baseline.wyrProgress &&
    JSON.stringify(readSmallTalkSync()) === baseline.smallTalk &&
    JSON.stringify(readChunkLikes()) === baseline.likes &&
    JSON.stringify(readDailyPhrases()) === baseline.dailyPhrases &&
    JSON.stringify(readYouTubeShadowingLibrary()) === baseline.youtubeShadowing &&
    JSON.stringify(readYouTubeListeningLibrary()) === baseline.youtubeListening;
  const store = readStudyStore();
  if (JSON.stringify(store) !== baseline.study || JSON.stringify(readStudyCheckpoints()) !== baseline.checkpoints || store.extraActivity || store.activeSession) throw new Error("Study data or checkpoints changed. Retry Sync.");
  if (!unchangedAuxiliaryData()) throw new Error("Auxiliary study data changed. Retry Sync.");
  assertNoUncommittedCheckpoints();
  // Existing import logic enforces storage locks and validation.
  await updateStudyStore(current => {
    if (JSON.stringify(current) !== baseline.study || JSON.stringify(readStudyCheckpoints()) !== baseline.checkpoints) throw new Error("Study data or checkpoints changed. Retry Sync.");
    if (!unchangedAuxiliaryData()) throw new Error("Auxiliary study data changed. Retry Sync.");
    return { ...current, studyData: merged.study };
  });
  // Do not overwrite a favorite or WRG edit made while the study transaction was pending.
  if (!unchangedAuxiliaryData()) throw new Error("Favorites or WRG answers changed. Retry Sync.");
  writeSmallTalkSync(merged.smallTalk);
  if (!saveWyrAnswers(merged.wyrAnswers)) throw new Error("Could not save synchronized WRG answers.");
  if (!writeWyrProgress(merged.wyrProgress)) throw new Error("Could not save synchronized WRG choices and favorites.");
  localStorage.setItem(FAVORITE_CHUNKS_KEY, JSON.stringify(merged.favorites));
  writeChunkLikes(merged.likes);
  writeDailyPhrases(merged.dailyPhrases);
  writeYouTubeShadowingLibrary(merged.youtubeShadowing);
  writeYouTubeListeningLibrary(merged.youtubeListening);
  await applyRecording(merged.recording);
  applyProfiles(deviceId(), merged.teleprompter);
  window.dispatchEvent(new Event(STUDY_CHANGED));
  window.dispatchEvent(new StorageEvent("storage", { key: FAVORITE_CHUNKS_KEY }));
}
