import { getSourceLanguage } from "../../config/languages";
import { loadYouTubeShadowingCuration } from "./youtubeShadowingCuration";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ControlIcon } from "../../components/ControlIcon";
import type { StudentLanguage } from "../../config/languages";
import { newStudyId, updateStudyStore } from "../study/studyStorage";
import { localDay } from "../study/studyTrackingService";
import { addYouTubeShadowingVideo, deleteYouTubeShadowingVideo, readYouTubeShadowingLibrary, writeYouTubeShadowingLibrary, MAX_YOUTUBE_SHADOWING_VIDEOS_PER_LANGUAGE, type YouTubeShadowingLibrary, type YouTubeShadowingVideo } from "./youtubeShadowingStorage";

type TimerState = "idle" | "running" | "paused" | "saving";
const DRAFT_KEY = "bej-youtube-shadowing-draft-v1";
const format = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
export function YouTubeShadowing({ language }: { language: StudentLanguage }) {
  const [library, setLibrary] = useState<YouTubeShadowingLibrary>(() => readYouTubeShadowingLibrary());
  const [input, setInput] = useState("");
  const [curatedIds, setCuratedIds] = useState<string[]>([]);
  const [curationError, setCurationError] = useState("");
  const [curationOpen, setCurationOpen] = useState(false);
  const [personalOpen, setPersonalOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [timer, setTimer] = useState<TimerState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const timerRef = useRef({ state: "idle" as TimerState, elapsedMs: 0, runningSince: 0, startedAt: "", videoId: "" });
  const current = timerRef.current;
  function saveDraft() {
    const t = timerRef.current;
    if (t.state === "idle") { sessionStorage.removeItem(DRAFT_KEY); return; }
    if (t.state === "running") {
      t.elapsedMs += Math.max(0, Date.now() - t.runningSince);
      t.runningSince = 0; t.state = "paused";
    }
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ elapsedMs: t.elapsedMs, startedAt: t.startedAt, videoId: t.videoId, language }));
  }
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw) as { elapsedMs: number; startedAt: string; videoId: string; language: string };
      if (draft.language !== language || !Number.isSafeInteger(draft.elapsedMs) || draft.elapsedMs < 0 ||
        !Number.isFinite(Date.parse(draft.startedAt)) || !/^[a-zA-Z0-9_-]{11}$/.test(draft.videoId)) return;
      Object.assign(timerRef.current, { state: "paused", elapsedMs: draft.elapsedMs, runningSince: 0, startedAt: draft.startedAt, videoId: draft.videoId });
      setTimer("paused"); setSeconds(Math.floor(draft.elapsedMs / 1000));
      setSelectedId(readYouTubeShadowingLibrary().videos.find(v => v.youtubeVideoId === draft.videoId && v.language === language && !v.deletedAt)?.id ?? `curadoria:${draft.videoId}`);
      setMessage("Sessão anterior recuperada e pausada. Continue ou clique em Stop para registrar.");
    } catch { /* A malformed draft must not block the library. */ }
  }, [language]);
  const videos = library.videos.filter(v => !v.deletedAt && v.language === language).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  const curatedVideos = curatedIds.map(id => ({ id: `curadoria:${id}`, youtubeVideoId: id, url: `https://www.youtube.com/shorts/${id}`, title: "" }));
  const allVideos = [...curatedVideos, ...videos];
  const selected = allVideos.find(v => v.id === selectedId) ?? (selectedId === null ? (videos[0] ?? curatedVideos[0] ?? null) : null);

  useEffect(() => {
    let active = true;
    setCuratedIds([]); setCurationError("");
    loadYouTubeShadowingCuration(language).then(ids => { if (active) setCuratedIds(ids); })
      .catch(() => { if (active) setCurationError("Não foi possível carregar a Curadoria BEJ deste idioma."); });
    return () => { active = false; };
  }, [language]);

  useEffect(() => {
    const refresh = () => { try { setLibrary(readYouTubeShadowingLibrary()); } catch { setError("Não foi possível carregar a biblioteca."); } };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  useEffect(() => {
    const interval = window.setInterval(() => {
      const t = timerRef.current;
      setSeconds(Math.floor((t.elapsedMs + (t.state === "running" ? Math.max(0, Date.now() - t.runningSince) : 0)) / 1000));
    }, 250);
    const onVisibility = () => {
      if (document.hidden && timerRef.current.state === "running") pause();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (timerRef.current.state !== "idle") { event.preventDefault(); event.returnValue = ""; }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => { saveDraft(); window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("beforeunload", onBeforeUnload); };
  }, []);
  function updateLibrary(next: YouTubeShadowingLibrary) {
    writeYouTubeShadowingLibrary(next);
    setLibrary(next);
  }
  async function pasteVideoUrl() {
    setError("");
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { setError("A área de transferência está vazia."); return; }
      setInput(text.trim());
    } catch { setError("Não foi possível acessar a área de transferência. Cole a URL manualmente."); }
  }
  function playOrContinue() {
    if (timerRef.current.state === "idle") start();
    else if (timerRef.current.state === "paused") resume();
  }
  function addVideo(event: FormEvent) {
    event.preventDefault(); setError(""); setMessage("");
    try {
      const next = addYouTubeShadowingVideo(library, input, language);
      const added = next.videos.find(v => v.language === language && !v.deletedAt && !library.videos.some(previous => previous.youtubeVideoId === v.youtubeVideoId && previous.language === v.language && !previous.deletedAt));
      updateLibrary(next); setSelectedId(added?.id ?? null); setPersonalOpen(true); setInput("");
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível adicionar o vídeo."); }
  }
  function renameVideo(video: YouTubeShadowingVideo) {
    const title = window.prompt("Título do vídeo (opcional)", video.title);
    if (title === null) return;
    if (title.trim().length > 200) { setError("O título deve ter no máximo 200 caracteres."); return; }
    try {
      updateLibrary({ ...library, videos: library.videos.map(v => v.id === video.id ? { ...v, title: title.trim(), updatedAt: new Date().toISOString() } : v) });
      setError("");
    } catch { setError("Não foi possível alterar o título."); }
  }
  function removeVideo(video: YouTubeShadowingVideo) {
    if (current.state !== "idle" && current.videoId === video.youtubeVideoId) { setError("Encerre a sessão antes de remover este vídeo."); return; }
    if (!window.confirm("Remover este vídeo da biblioteca? O histórico de estudo será preservado.")) return;
    try { updateLibrary(deleteYouTubeShadowingVideo(library, video.id)); if (selectedId === video.id) setSelectedId(null); }
    catch { setError("Não foi possível remover o vídeo."); }
  }
  function start() {
    if (!selected || current.state !== "idle") return;
    const now = Date.now();
    Object.assign(current, { state: "running", elapsedMs: 0, runningSince: now, startedAt: new Date(now).toISOString(), videoId: selected.youtubeVideoId });
    setSeconds(0); setTimer("running"); setError(""); setMessage("");
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ elapsedMs: 0, startedAt: current.startedAt, videoId: current.videoId, language }));
  }
  function pause() {
    const t = timerRef.current;
    if (t.state !== "running") return;
    t.elapsedMs += Math.max(0, Date.now() - t.runningSince);
    t.runningSince = 0; t.state = "paused"; setTimer("paused"); setSeconds(Math.floor(t.elapsedMs / 1000));
    saveDraft();
  }
  function resume() {
    if (current.state !== "paused") return;
    current.runningSince = Date.now(); current.state = "running"; setTimer("running");
  }
  async function stop() {
    const t = timerRef.current;
    if (t.state === "idle" || t.state === "saving") return;
    if (t.state === "running") pause();
    t.state = "saving"; setTimer("saving"); setError("");
    const duration = Math.floor(t.elapsedMs / 1000);
    if (duration < 1) {
      Object.assign(t, { state: "idle", elapsedMs: 0, runningSince: 0, startedAt: "", videoId: "" });
      sessionStorage.removeItem(DRAFT_KEY); setTimer("idle"); setSeconds(0); setMessage("Sessão inferior a 1 segundo; nenhum tempo registrado.");
      return;
    }
    const endedAt = new Date().toISOString();
    const startedAt = t.startedAt;
    const youtubeVideoId = t.videoId;
    const id = newStudyId();
    try {
      await updateStudyStore(store => ({
        ...store, studyData: { ...store.studyData, sessions: [...store.studyData.sessions, {
          id, language, ...(getSourceLanguage() !== language ? { sourceLanguage: getSourceLanguage() } : {}), module: "youtube-shadowing", mode: "manual", startedAt, endedAt, activeSeconds: duration,
          dailySeconds: { [localDay(new Date(endedAt))]: duration }, note: `YouTube: ${youtubeVideoId}`,
        }] }
      }), "youtube-shadowing");
      Object.assign(t, { state: "idle", elapsedMs: 0, runningSince: 0, startedAt: "", videoId: "" });
      sessionStorage.removeItem(DRAFT_KEY); setTimer("idle"); setSeconds(0); setMessage(`Sessão registrada: ${format(duration)}. O Dashboard consolida este tempo em Shadowing.`);
    } catch (e) {
      t.state = "paused"; setTimer("paused");
      saveDraft();
      setError(e instanceof Error ? e.message : "Erro ao salvar a sessão. Tente Stop novamente.");
    }
  }
  return <section className="youtube-shadowing">
    <h2 className="youtube-shadowing-title"><img src="/images/youtube-video.png" alt="" aria-hidden="true" width="28" height="28" />YouTube Shadowing</h2>
    <p>Salve Shorts, pratique a pronúncia e acompanhe seu tempo de estudo. O cronômetro é independente do player.</p>
    {error && <p role="alert" className="warning-banner">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="youtube-shadowing-layout">
      <div className="youtube-shadowing-library">
        <div className="youtube-shadowing-accordion">
          <button type="button" aria-expanded={curationOpen} onClick={() => setCurationOpen(open => !open)} className="youtube-shadowing-accordion-toggle" style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", padding: "0.75rem", cursor: "pointer" }}>
            <strong>Curadoria BEJ ({curatedVideos.length})</strong><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={curationOpen ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} /></svg>
          </button>
          {curationOpen && <div className="youtube-shadowing-accordion-content">
            {curationError && <p role="alert" className="warning-banner">{curationError}</p>}
            {!curationError && !curatedVideos.length && <p>Nenhum Short disponível na curadoria deste idioma.</p>}
            {curatedVideos.map(video => <div key={video.id} className={`youtube-shadowing-item${selected?.id === video.id ? " selected" : ""}`}>
              <button type="button" onClick={() => { if (current.state !== "idle") { setError("Encerre a sessão antes de trocar de vídeo."); return; } setSelectedId(video.id); setError(""); }} aria-label={`Selecionar Short da curadoria ${video.youtubeVideoId}`}>
                <img src={`https://img.youtube.com/vi/${video.youtubeVideoId}/mqdefault.jpg`} alt="" loading="lazy" />
                <span>{video.youtubeVideoId}</span>
              </button>
            </div>)}
          </div>}
        </div>
        <div className="youtube-shadowing-accordion">
          <button type="button" aria-expanded={personalOpen} onClick={() => setPersonalOpen(open => !open)} className="youtube-shadowing-accordion-toggle" style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", padding: "0.75rem", cursor: "pointer" }}>
            <strong>Meus Vídeos ({videos.length}/{MAX_YOUTUBE_SHADOWING_VIDEOS_PER_LANGUAGE})</strong><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={personalOpen ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} /></svg>
          </button>
          {personalOpen && <div className="youtube-shadowing-accordion-content">
    <form onSubmit={addVideo} className="youtube-shadowing-add">
      <label htmlFor="youtube-shadowing-url">URL do YouTube Short</label>
      <div className="youtube-shadowing-add-row">
        <input id="youtube-shadowing-url" type="url" required value={input} onChange={e => setInput(e.target.value)} placeholder="https://www.youtube.com/shorts/6o4869HA3Aw" />
        <button type="button" className="youtube-shadowing-paste" title="Colar URL da área de transferência" aria-label="Colar URL" onClick={() => void pasteVideoUrl()}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="18" rx="2" /><rect x="9" y="2" width="6" height="4" rx="1" /><path d="M9 12h6M9 16h6" /></svg>
        </button>
        <button type="submit" className="primary-button">Adicionar</button>
      </div>
    </form>

            {!videos.length && <p>Nenhum vídeo salvo. Adicione seu primeiro Short.</p>}
            {videos.map(video => <div key={video.id} className={`youtube-shadowing-item${selected?.id === video.id ? " selected" : ""}`}>
              <button type="button" onClick={() => { if (current.state !== "idle") { setError("Encerre a sessão antes de trocar de vídeo."); return; } setSelectedId(video.id); setError(""); }} aria-label={`Selecionar vídeo ${video.youtubeVideoId}`}>
                <img src={`https://img.youtube.com/vi/${video.youtubeVideoId}/mqdefault.jpg`} alt="" loading="lazy" />
                <span>{video.title || video.youtubeVideoId}</span>
              </button>
              <button type="button" title="Editar título" aria-label={`Editar título do vídeo ${video.youtubeVideoId}`} onClick={() => renameVideo(video)}>✎</button>
              <button type="button" title="Excluir vídeo" aria-label={`Excluir vídeo ${video.youtubeVideoId}`} onClick={() => removeVideo(video)}>🗑</button>
            </div>)}
          </div>}
        </div>
      </div>
      <div className="youtube-shadowing-practice">
        {selected ? <>
          <h3>{selected.title || "Vídeo selecionado"}</h3>
          <div className="youtube-shadowing-player">
            <iframe key={selected.youtubeVideoId} title="YouTube Shadowing" src={`https://www.youtube-nocookie.com/embed/${selected.youtubeVideoId}?playsinline=1`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          </div>
          <a href={selected.url} target="_blank" rel="noopener noreferrer">Abrir no YouTube (caso a incorporação não funcione)</a>
          <div className="youtube-shadowing-clock" role="timer" aria-label="Tempo efetivo de prática">{format(seconds)}</div>
          <div className="youtube-shadowing-actions" role="group" aria-label="Controles do cronômetro">
            <button type="button" onClick={playOrContinue} disabled={timer === "running" || timer === "saving"} title={timer === "paused" ? "Continuar" : "Iniciar"} aria-label={timer === "paused" ? "Continue" : "Play"}><ControlIcon lucide name="play" /></button>
            <button type="button" onClick={pause} disabled={timer !== "running"} title="Pausar" aria-label="Pause"><ControlIcon lucide name="pause" /></button>
            <button type="button" onClick={() => void stop()} disabled={timer === "idle" || timer === "saving"} title="Parar e registrar automaticamente" aria-label="Stop"><ControlIcon lucide name="stop" /></button>
          </div>
          <p>Ao clicar em Stop, o tempo é salvo automaticamente no histórico do BEJ. Pausas não são contabilizadas.</p>
        </> : <p>Selecione um vídeo para começar.</p>}
      </div>
    </div>
  </section>;
}
