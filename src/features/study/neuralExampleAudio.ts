import type { HashmapExampleV4 } from "../../types/hashmap";
import { studyTracker } from "./studyTrackingService";
import { cancelStudyAudio, speakStudyAudio } from "./studyAudio";

export type NeuralVoice = "cedar" | "marin";
export const DEFAULT_NEURAL_VOICE: NeuralVoice = "cedar";
export const STORAGE_TTS_VOICE_KEY = "bej.tts.voice";
let selectedVoice: NeuralVoice = DEFAULT_NEURAL_VOICE;
try {
  const saved = localStorage.getItem(STORAGE_TTS_VOICE_KEY);
  if (saved === "cedar" || saved === "marin") selectedVoice = saved;
} catch { /* Storage may be unavailable; keep the session preference. */ }
export const getNeuralVoice = () => selectedVoice;
const subscribers = new Set<() => void>();
export function subscribeNeuralVoice(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function setNeuralVoice(voice: NeuralVoice) {
  if (voice !== "cedar" && voice !== "marin" || voice === selectedVoice) return;
  cancelStudyAudio();
  selectedVoice = voice;
  try { localStorage.setItem(STORAGE_TTS_VOICE_KEY, voice); } catch { /* Session still works. */ }
  subscribers.forEach(listener => listener());
}

// A presentation owns one media element. Prime it inside the actual Start
// button's gesture, using 50 ms of PCM silence (not a spoken phrase).
// Safari can associate playback permission with the element, not with the URL.
const SILENT_AUDIO = "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";
const PRESENTATION_MP3_START_TIMEOUT_MS = 1800;
const PRESENTATION_MP3_RETRY_DELAY_MS = 150;

function requestPlaybackAudioSession() {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && /iPhone|iPad|iPod/i.test(navigator.userAgent)) session.type = "playback";
  } catch { /* Optional browser API. */ }
}

export function preparePresentationMedia(): HTMLAudioElement | null {
  try {
    const media = new Audio();
    media.preload = "auto";
    requestPlaybackAudioSession();
    media.src = SILENT_AUDIO;
    // Do not await: play() must run in the actual click handler.
    try { void media.play().catch(() => { /* Real MP3 playback will report any failure. */ }); }
    catch { /* Retain the element and retry real playback. */ }
    return media;
  } catch { return null; }
}

export function disposePresentationMedia(media: HTMLAudioElement | null) {
  if (!media) return;
  media.onplaying = media.onended = media.onerror = null;
  media.pause();
  media.removeAttribute("src");
  media.load();
}

export type NeuralPlaybackSource =
  | { type: "mp3"; voice: NeuralVoice }
  | { type: "tts"; reason: "no-mp3" | "mp3-failed" };

interface PlayOptions {
  example: HashmapExampleV4;
  language: string;
  voice?: NeuralVoice;
  presentationMedia?: HTMLAudioElement | null;
  onSource?: (source: NeuralPlaybackSource) => void;
  onLoading?: () => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}
let audio: HTMLAudioElement | null = null;
let preserveMedia = false;
let startWatchdog: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let token: string | null = null;
let onCancel: (() => void) | undefined;

function releaseAudio() {
  if (startWatchdog !== undefined) clearTimeout(startWatchdog);
  if (retryTimer !== undefined) clearTimeout(retryTimer);
  startWatchdog = retryTimer = undefined;
  if (audio) {
    audio.onplaying = audio.onended = audio.onerror = null;
    audio.pause();
    if (!preserveMedia) {
      audio.removeAttribute("src");
      audio.load();
    }
    audio = null;
    preserveMedia = false;
  }
  if (token) { studyTracker.media(token, false); token = null; }
}
export function cancelNeuralExampleAudio(): void {
  generation++;
  releaseAudio();
  const notify = onCancel;
  onCancel = undefined;
  notify?.();
}

/** Play only this locale's registered local URL; missing/failed files use browser speech. */
export async function playNeuralExampleAudio({ example, language, voice = getNeuralVoice(),
  presentationMedia, onSource, onLoading, onStart, onEnd, onError }: PlayOptions): Promise<void> {
  cancelStudyAudio();
  const request = generation;
  onCancel = onEnd;
  const active = () => request === generation;
  const finish = (error = false) => {
    if (!active()) return;
    generation++;
    onCancel = undefined;
    releaseAudio();
    if (error) onError?.(); else onEnd?.();
  };
  const text = example.exampleItem;
  if (!text.trim()) { finish(true); return; }
  onLoading?.();
  const fallback = (reason: "no-mp3" | "mp3-failed") => {
    if (!active()) return;
    releaseAudio();
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") { finish(true); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = 0.9;
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find(v => v.lang.toLowerCase() === language.toLowerCase()) ??
      voices.find(v => v.lang.toLowerCase().split("-")[0] === language.toLowerCase().split("-")[0]) ?? null;
    utterance.onstart = () => { if (active()) { onSource?.({ type: "tts", reason }); onStart?.(); } };
    utterance.onend = () => finish();
    utterance.onerror = () => finish(true);
    try { speakStudyAudio(utterance, true); } catch { finish(true); }
  };
  const url = example.mp3?.[voice];
  // Accept registered filenames without deriving one from the example UUID.
  if (language !== "en-US" || typeof url !== "string" ||
      !/^\/audio\/en-US\/(cedar|marin)\/[a-zA-Z0-9_-]+\.mp3$/.test(url)) { fallback("no-mp3"); return; }
  const tryMp3 = (attempt: number) => {
    if (!active()) return;
    let failed = false;
    let started = false;
    const fail = () => {
      if (!active() || failed) return;
      failed = true;
      // In a chunk presentation, give a registered recording a second try
      // on the same element before falling back to browser synthesis.
      if (presentationMedia && !started && attempt === 0) {
        releaseAudio();
        retryTimer = setTimeout(() => tryMp3(1), PRESENTATION_MP3_RETRY_DELAY_MS);
      } else {
        fallback("mp3-failed");
      }
    };
    try {
      audio = presentationMedia ?? new Audio(url);
      preserveMedia = !!presentationMedia;
      const current = audio;
      token = `neural-${request}`;
      if (presentationMedia) {
        requestPlaybackAudioSession();
        if (current.getAttribute("src") !== url) current.src = url;
        else if (attempt > 0) current.load();
        try { current.currentTime = 0; } catch { /* Metadata not loaded yet. */ }
      }
      current.onplaying = () => {
        if (!active() || failed) return;
        if (startWatchdog !== undefined) clearTimeout(startWatchdog);
        startWatchdog = undefined;
        started = true;
        if (token) studyTracker.media(token, true);
        onSource?.({ type: "mp3", voice });
        onStart?.();
      };
      current.onended = () => { if (!failed) finish(); };
      current.onerror = fail;
      // A browser can leave play() pending; this timeout is only for the
      // opt-in presentation player. The shared legacy path is unchanged.
      if (presentationMedia) startWatchdog = setTimeout(fail, PRESENTATION_MP3_START_TIMEOUT_MS);
      void current.play().catch(fail);
    } catch { fail(); }
  };
  tryMp3(0);
}
