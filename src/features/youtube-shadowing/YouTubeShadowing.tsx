import { getSourceLanguage } from "../../config/languages";
import { loadYouTubeShadowingCuration } from "./youtubeShadowingCuration";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ControlIcon } from "../../components/ControlIcon";
import { isAuthorMode } from "../../utils/authorMode";
import type { StudentLanguage } from "../../config/languages";
import { newStudyId, updateStudyStore } from "../study/studyStorage";
import { localDay } from "../study/studyTrackingService";
import { addYouTubeShadowingVideo, deleteYouTubeShadowingVideo, setYouTubeShadowingFavorite, readYouTubeShadowingLibrary, writeYouTubeShadowingLibrary, MAX_YOUTUBE_SHADOWING_VIDEOS_PER_LANGUAGE, type YouTubeShadowingLibrary, type YouTubeShadowingVideo } from "./youtubeShadowingStorage";

const copy = {
  "pt-BR": { intro:"Salve Shorts, pratique a pronúncia e acompanhe seu tempo de estudo. O cronômetro é independente do player.", curated:"Curadoria BEJ", personal:"Meus Vídeos", emptyCurated:"Nenhum Short disponível na curadoria deste idioma.", emptyPersonal:"Nenhum vídeo salvo. Adicione seu primeiro Short.", url:"URL do YouTube Short", add:"Adicionar", paste:"Colar URL", edit:"Editar título", remove:"Excluir vídeo", selected:"Vídeo selecionado", select:"Selecionar vídeo", selectCurated:"Selecionar Short da curadoria", open:"Abrir no YouTube (caso a incorporação não funcione)", clock:"Tempo efetivo de prática", controls:"Controles do cronômetro", start:"Iniciar", resume:"Continuar", pause:"Pausar", stop:"Parar e registrar automaticamente", hint:"Ao clicar em Stop, o tempo é salvo automaticamente no histórico do BEJ. Pausas não são contabilizadas.", choose:"Selecione um vídeo para começar.", changeBlocked:"Encerre a sessão antes de trocar de vídeo.", curationError:"Não foi possível carregar a Curadoria BEJ deste idioma.", libraryError:"Não foi possível carregar a biblioteca.", clipboardEmpty:"A área de transferência está vazia.", clipboardError:"Não foi possível acessar a área de transferência. Cole a URL manualmente.", titlePrompt:"Título do vídeo (opcional)", titleLimit:"O título deve ter no máximo 200 caracteres.", titleError:"Não foi possível alterar o título.", deleteConfirm:"Remover este vídeo da biblioteca? O histórico de estudo será preservado.", deleteBlocked:"Encerre a sessão antes de remover este vídeo.", deleteError:"Não foi possível remover o vídeo.", recovered:"Sessão anterior recuperada e pausada. Continue ou clique em Stop para registrar.", tooShort:"Sessão inferior a 1 segundo; nenhum tempo registrado.", saved:"Sessão registrada: {time}. O Dashboard consolida este tempo em Shadowing.", saveError:"Erro ao salvar a sessão. Tente Stop novamente.", addError:"Não foi possível adicionar o vídeo." },
  "en-US": { intro:"Save Shorts, practice pronunciation, and track your study time. The timer works independently of the player.", curated:"BEJ Curation", personal:"My Videos", emptyCurated:"No curated Shorts available for this language.", emptyPersonal:"No saved videos. Add your first Short.", url:"YouTube Short URL", add:"Add", paste:"Paste URL", edit:"Edit title", remove:"Delete video", selected:"Selected video", select:"Select video", selectCurated:"Select curated Short", open:"Open on YouTube (if embedding is unavailable)", clock:"Active practice time", controls:"Timer controls", start:"Start", resume:"Resume", pause:"Pause", stop:"Stop and save automatically", hint:"Click Stop to save study time to your BEJ history. Pauses are not counted.", choose:"Select a video to begin.", changeBlocked:"End the session before switching videos.", curationError:"Could not load BEJ curation for this language.", libraryError:"Could not load your library.", clipboardEmpty:"The clipboard is empty.", clipboardError:"Could not access the clipboard. Paste the URL manually.", titlePrompt:"Video title (optional)", titleLimit:"Title must be at most 200 characters.", titleError:"Could not update the title.", deleteConfirm:"Remove this video from your library? Study history will be preserved.", deleteBlocked:"End the session before removing this video.", deleteError:"Could not remove the video.", recovered:"Previous session restored and paused. Resume or click Stop to save.", tooShort:"Session under 1 second; no time saved.", saved:"Session saved: {time}. The Dashboard includes this time in Shadowing.", saveError:"Could not save the session. Try Stop again.", addError:"Could not add the video." },
  "es-ES": { intro:"Guarda Shorts, practica la pronunciación y registra tu tiempo de estudio. El cronómetro funciona independientemente del reproductor.", curated:"Selección BEJ", personal:"Mis vídeos", emptyCurated:"No hay Shorts seleccionados para este idioma.", emptyPersonal:"No hay vídeos guardados. Añade tu primer Short.", url:"URL del Short de YouTube", add:"Añadir", paste:"Pegar URL", edit:"Editar título", remove:"Eliminar vídeo", selected:"Vídeo seleccionado", select:"Seleccionar vídeo", selectCurated:"Seleccionar Short", open:"Abrir en YouTube (si no funciona la inserción)", clock:"Tiempo de práctica", controls:"Controles del cronómetro", start:"Iniciar", resume:"Continuar", pause:"Pausar", stop:"Detener y guardar automáticamente", hint:"Al pulsar Detener, el tiempo se guarda en el historial de BEJ. Las pausas no cuentan.", choose:"Selecciona un vídeo para comenzar.", changeBlocked:"Termina la sesión antes de cambiar de vídeo.", curationError:"No se pudo cargar la selección BEJ.", libraryError:"No se pudo cargar la biblioteca.", clipboardEmpty:"El portapapeles está vacío.", clipboardError:"No se pudo acceder al portapapeles. Pega la URL manualmente.", titlePrompt:"Título del vídeo (opcional)", titleLimit:"El título debe tener 200 caracteres como máximo.", titleError:"No se pudo cambiar el título.", deleteConfirm:"¿Eliminar este vídeo de la biblioteca? Se conservará el historial.", deleteBlocked:"Termina la sesión antes de eliminar el vídeo.", deleteError:"No se pudo eliminar el vídeo.", recovered:"Sesión anterior recuperada y pausada. Continúa o pulsa Detener para guardar.", tooShort:"Sesión inferior a 1 segundo; no se guardó tiempo.", saved:"Sesión guardada: {time}. El Dashboard incluye este tiempo en Shadowing.", saveError:"Error al guardar la sesión. Intenta detenerla de nuevo.", addError:"No se pudo añadir el vídeo." },
  "fr-FR": { intro:"Enregistrez des Shorts, entraînez votre prononciation et suivez votre temps d'étude. Le chronomètre fonctionne indépendamment du lecteur.", curated:"Sélection BEJ", personal:"Mes vidéos", emptyCurated:"Aucun Short sélectionné pour cette langue.", emptyPersonal:"Aucune vidéo enregistrée. Ajoutez votre premier Short.", url:"URL du Short YouTube", add:"Ajouter", paste:"Coller l'URL", edit:"Modifier le titre", remove:"Supprimer la vidéo", selected:"Vidéo sélectionnée", select:"Sélectionner la vidéo", selectCurated:"Sélectionner le Short", open:"Ouvrir sur YouTube (si l'intégration échoue)", clock:"Temps de pratique", controls:"Commandes du chronomètre", start:"Démarrer", resume:"Reprendre", pause:"Pause", stop:"Arrêter et enregistrer", hint:"Cliquez sur Arrêter pour enregistrer votre temps dans BEJ. Les pauses ne sont pas comptées.", choose:"Sélectionnez une vidéo pour commencer.", changeBlocked:"Terminez la session avant de changer de vidéo.", curationError:"Impossible de charger la sélection BEJ.", libraryError:"Impossible de charger la bibliothèque.", clipboardEmpty:"Le presse-papiers est vide.", clipboardError:"Impossible d'accéder au presse-papiers. Collez l'URL manuellement.", titlePrompt:"Titre de la vidéo (facultatif)", titleLimit:"Le titre ne doit pas dépasser 200 caractères.", titleError:"Impossible de modifier le titre.", deleteConfirm:"Supprimer cette vidéo ? L'historique d'étude sera conservé.", deleteBlocked:"Terminez la session avant de supprimer la vidéo.", deleteError:"Impossible de supprimer la vidéo.", recovered:"Session précédente récupérée et mise en pause. Reprenez ou cliquez sur Arrêter pour enregistrer.", tooShort:"Session de moins d'une seconde ; aucun temps enregistré.", saved:"Session enregistrée : {time}. Le Dashboard inclut ce temps dans Shadowing.", saveError:"Erreur d'enregistrement. Réessayez d'arrêter la session.", addError:"Impossible d'ajouter la vidéo." }
} as const;

type TimerState = "idle" | "running" | "paused" | "saving";
const DRAFT_KEY = "bej-youtube-shadowing-draft-v1";
const format = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
export function YouTubeShadowing({ language }: { language: StudentLanguage }) {
  const { i18n, t } = useTranslation();
  const ui = copy[(i18n.resolvedLanguage ?? i18n.language).slice(0, 2) === "en" ? "en-US" : (i18n.resolvedLanguage ?? i18n.language).slice(0, 2) === "es" ? "es-ES" : (i18n.resolvedLanguage ?? i18n.language).slice(0, 2) === "fr" ? "fr-FR" : "pt-BR"];
  const [library, setLibrary] = useState<YouTubeShadowingLibrary>(() => readYouTubeShadowingLibrary());
  const [input, setInput] = useState("");
  const [curatedEntries, setCuratedEntries] = useState<{ youtubeVideoId: string; title: string }[]>([]);
  const [curationError, setCurationError] = useState("");
  const [openAccordion, setOpenAccordion] = useState<"curation" | "favorites" | "personal" | null>("personal");
  const curationOpen = openAccordion === "curation";
  const favoritesOpen = openAccordion === "favorites";
  const personalOpen = openAccordion === "personal";
  const toggleAccordion = (section: "curation" | "favorites" | "personal") => setOpenAccordion(previous => previous === section ? null : section);
  const [expandedCuratedId, setExpandedCuratedId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedPersonalId, setExpandedPersonalId] = useState<string | null>(null);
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
      setMessage(ui.recovered);
    } catch { /* A malformed draft must not block the library. */ }
  }, [language]);
  const videos = library.videos.filter(v => !v.deletedAt && v.language === language).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  useEffect(() => { setExpandedPersonalId(null); setExpandedCuratedId(null); }, [language]);
  const curatedVideos = curatedEntries.map(({ youtubeVideoId, title }) => ({ id: `curadoria:${youtubeVideoId}`, youtubeVideoId, url: `https://www.youtube.com/shorts/${youtubeVideoId}`, title }));
  const favoriteIds = new Set((library.favorites ?? []).filter(entry => entry.language === language && entry.favorite).map(entry => entry.youtubeVideoId));
  const favoriteVideos = [...videos.filter(video => favoriteIds.has(video.youtubeVideoId)), ...curatedVideos.filter(video => favoriteIds.has(video.youtubeVideoId) && !videos.some(personal => personal.youtubeVideoId === video.youtubeVideoId))];
  const allVideos = [...curatedVideos, ...videos];
  const selected = allVideos.find(v => v.id === selectedId) ?? (selectedId === null ? (videos[0] ?? curatedVideos[0] ?? null) : null);

  useEffect(() => {
    let active = true;
    setCuratedEntries([]); setCurationError("");
    loadYouTubeShadowingCuration(language).then(entries => { if (active) setCuratedEntries(entries); })
      .catch(() => { if (active) setCurationError(ui.curationError); });
    return () => { active = false; };
  }, [language]);

  useEffect(() => {
    const refresh = () => { try { setLibrary(readYouTubeShadowingLibrary()); } catch { setError(ui.libraryError); } };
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
  function toggleFavorite(id: string) {
    try { updateLibrary(setYouTubeShadowingFavorite(library, language, id, !favoriteIds.has(id))); setError(""); }
    catch { setError(ui.libraryError); }
  }
  function updateLibrary(next: YouTubeShadowingLibrary) {
    writeYouTubeShadowingLibrary(next);
    setLibrary(next);
  }
  async function pasteVideoUrl() {
    setError("");
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { setError(ui.clipboardEmpty); return; }
      setInput(text.trim());
    } catch { setError(ui.clipboardError); }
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
      updateLibrary(next); setSelectedId(added?.id ?? null); setOpenAccordion("personal"); setInput("");
    } catch (e) { setError(e instanceof Error ? e.message : ui.addError); }
  }
  function renameVideo(video: YouTubeShadowingVideo) {
    const title = window.prompt(ui.titlePrompt, video.title);
    if (title === null) return;
    if (title.trim().length > 200) { setError(ui.titleLimit); return; }
    try {
      updateLibrary({ ...library, videos: library.videos.map(v => v.id === video.id ? { ...v, title: title.trim(), updatedAt: new Date().toISOString() } : v) });
      setError("");
    } catch { setError(ui.titleError); }
  }
  function removeVideo(video: YouTubeShadowingVideo) {
    if (current.state !== "idle" && current.videoId === video.youtubeVideoId) { setError(ui.deleteBlocked); return; }
    if (!window.confirm(ui.deleteConfirm)) return;
    try { updateLibrary(deleteYouTubeShadowingVideo(library, video.id)); if (selectedId === video.id) setSelectedId(null); if (expandedPersonalId === video.id) setExpandedPersonalId(null); }
    catch { setError(ui.deleteError); }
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
      sessionStorage.removeItem(DRAFT_KEY); setTimer("idle"); setSeconds(0); setMessage(ui.tooShort);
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
      sessionStorage.removeItem(DRAFT_KEY); setTimer("idle"); setSeconds(0); setMessage(ui.saved.replace("{time}", format(duration)));
    } catch (e) {
      t.state = "paused"; setTimer("paused");
      saveDraft();
      setError(e instanceof Error ? e.message : ui.saveError);
    }
  }
  const favoriteLabel = ui.personal === "My Videos" ? "Favorites" : ui.personal === "Mes vidéos" ? "Favoris" : "Favoritos";
  const starLabel = (active: boolean) => active ? "★" : "☆";
  const authorMode = isAuthorMode();
  const copyJsonLabel = ui.personal === "My Videos" ? "Copy curation JSON" : ui.personal === "Mes vidéos" ? "Copier le JSON de sélection" : ui.personal === "Mis vídeos" ? "Copiar JSON de selección" : "Copiar JSON da curadoria";
  async function copyCurationJson(youtubeVideoId: string) {
    try {
      const title = selected?.youtubeVideoId === youtubeVideoId ? selected.title.trim() : "";
      await navigator.clipboard.writeText(JSON.stringify({ ...(title ? { title } : {}), short: youtubeVideoId, visible: true }, null, 2));
      setError("");
      setMessage(copyJsonLabel + ": " + youtubeVideoId);
    } catch {
      setError(ui.clipboardError);
    }
  }
  const canCopyCurationJson = (youtubeVideoId: string) => authorMode && selected?.youtubeVideoId === youtubeVideoId && !curatedEntries.some(entry => entry.youtubeVideoId === youtubeVideoId);
  const [copiedUrlVideoId, setCopiedUrlVideoId] = useState<string | null>(null);
  useEffect(() => {
    if (copiedUrlVideoId === null) return;
    const timeout = window.setTimeout(() => setCopiedUrlVideoId(null), 2500);
    return () => window.clearTimeout(timeout);
  }, [copiedUrlVideoId]);
  const copyUrlLabel = t("youtubeVideoUrl.copyVideoUrl", { defaultValue: "Copiar URL do vídeo" });
  async function copyVideoUrl(youtubeVideoId: string) {
    try {
      await navigator.clipboard.writeText(`https://www.youtube.com/shorts/${youtubeVideoId}`);
      setError(""); setCopiedUrlVideoId(youtubeVideoId);
    } catch { setError(t("youtubeVideoUrl.videoUrlCopyFailed", { defaultValue: "Não foi possível copiar a URL." })); }
  }
  const copyUrlButton = (youtubeVideoId: string) => selected?.youtubeVideoId === youtubeVideoId ? <button type="button" title={copyUrlLabel} aria-label={copyUrlLabel + " " + youtubeVideoId} onClick={() => void copyVideoUrl(youtubeVideoId)}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{copiedUrlVideoId === youtubeVideoId ? <path d="M5 12l4 4L19 6" /> : <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>}</svg></button> : null;
  const copyJsonButton = (youtubeVideoId: string) => canCopyCurationJson(youtubeVideoId) ? <button type="button" title={copyJsonLabel} aria-label={copyJsonLabel + " " + youtubeVideoId} onClick={() => void copyCurationJson(youtubeVideoId)}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5 4 12l5 7M15 5l5 7-5 7" /><path d="M13 4 11 20" /></svg></button> : null;
  return <section className="youtube-shadowing">
    <h2 className="youtube-shadowing-title"><img src="/images/youtube-video.png" alt="" aria-hidden="true" width="28" height="28" />YouTube Shadowing</h2>
    <p>{ui.intro}</p>
    {error && <p role="alert" className="warning-banner">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="youtube-shadowing-layout">
      <div className="youtube-shadowing-library">
        <div className="youtube-shadowing-accordion">
          <button type="button" aria-expanded={curationOpen} onClick={() => toggleAccordion("curation")} className="youtube-shadowing-accordion-toggle">
            <strong>{ui.curated} ({curatedVideos.length})</strong><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={curationOpen ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} /></svg>
          </button>
          {curationOpen && <div className="youtube-shadowing-accordion-content">
            {curationError && <p role="alert" className="warning-banner">{curationError}</p>}
            {!curationError && !curatedVideos.length && <p>{ui.emptyCurated}</p>}
            {curatedVideos.map(video => <div key={video.id} className={`youtube-shadowing-item${selected?.id === video.id ? " selected" : ""}`}>
              <button type="button" onClick={() => { if (current.state !== "idle") { setError(ui.changeBlocked); return; } setSelectedId(video.id); setExpandedCuratedId(previous => previous === video.id ? null : video.id); setError(""); }} aria-expanded={expandedCuratedId === video.id} aria-label={`${ui.selectCurated} ${video.title || video.youtubeVideoId}`}>
                <img src={`https://img.youtube.com/vi/${video.youtubeVideoId}/mqdefault.jpg`} alt="" loading="lazy" />
                <span>{video.title || video.youtubeVideoId}</span>
              </button>
              {expandedCuratedId === video.id && <div className="youtube-shadowing-personal-actions">
                <button type="button" className={favoriteIds.has(video.youtubeVideoId) ? "youtube-shadowing-star active" : "youtube-shadowing-star"} aria-pressed={favoriteIds.has(video.youtubeVideoId)} title={starLabel(favoriteIds.has(video.youtubeVideoId))} aria-label={favoriteIds.has(video.youtubeVideoId) ? "Remove favorite" : "Add favorite"} onClick={() => toggleFavorite(video.youtubeVideoId)}>
                  <svg viewBox="0 0 24 24" width="19" height="19" fill={favoriteIds.has(video.youtubeVideoId) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 2 3.1 6.3 7 .9-5 4.9 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5-4.9 7-.9Z" /></svg>
                </button>
                {copyUrlButton(video.youtubeVideoId)}
                {copyJsonButton(video.youtubeVideoId)}
              </div>}
            </div>)}
          </div>}
        </div>
        {favoriteVideos.length > 0 && <div className="youtube-shadowing-accordion">
          <button type="button" aria-expanded={favoritesOpen} onClick={() => toggleAccordion("favorites")} className="youtube-shadowing-accordion-toggle">
            <strong>{favoriteLabel} ({favoriteVideos.length})</strong><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={favoritesOpen ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} /></svg>
          </button>
          {favoritesOpen && <div className="youtube-shadowing-accordion-content">
            {favoriteVideos.map(video => <div key={video.id} className={"youtube-shadowing-item" + (selected?.id === video.id ? " selected" : "")}>
              <button type="button" onClick={() => { if (current.state !== "idle") { setError(ui.changeBlocked); return; } setSelectedId(video.id); setExpandedCuratedId(video.id); setError(""); }} aria-label={ui.select + " " + video.youtubeVideoId}>
                <img src={"https://img.youtube.com/vi/" + video.youtubeVideoId + "/mqdefault.jpg"} alt="" loading="lazy" />
                <span>{video.title || video.youtubeVideoId}</span>
              </button>
              {selected?.youtubeVideoId === video.youtubeVideoId && <div className="youtube-shadowing-personal-actions">
                <button type="button" className="youtube-shadowing-star active" aria-pressed={true} title={starLabel(true)} aria-label="Remove favorite" onClick={() => toggleFavorite(video.youtubeVideoId)}><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 2 3.1 6.3 7 .9-5 4.9 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5-4.9 7-.9Z" /></svg></button>
                {copyUrlButton(video.youtubeVideoId)}
                {copyJsonButton(video.youtubeVideoId)}
              </div>}
            </div>)}
          </div>}
        </div>}
        <div className="youtube-shadowing-accordion">
          <button type="button" aria-expanded={personalOpen} onClick={() => toggleAccordion("personal")} className="youtube-shadowing-accordion-toggle">
            <strong>{ui.personal} ({videos.length}/{MAX_YOUTUBE_SHADOWING_VIDEOS_PER_LANGUAGE})</strong><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={personalOpen ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} /></svg>
          </button>
          {personalOpen && <div className="youtube-shadowing-accordion-content">
    <form onSubmit={addVideo} className="youtube-shadowing-add">
      <label htmlFor="youtube-shadowing-url">{ui.url}</label>
      <div className="youtube-shadowing-add-row">
        <input id="youtube-shadowing-url" type="url" required value={input} onChange={e => setInput(e.target.value)} placeholder="https://www.youtube.com/shorts/6o4869HA3Aw" />
        <button type="button" className="youtube-shadowing-paste" title={ui.paste} aria-label={ui.paste} onClick={() => void pasteVideoUrl()}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="18" rx="2" /><rect x="9" y="2" width="6" height="4" rx="1" /><path d="M9 12h6M9 16h6" /></svg>
        </button>
        <button type="submit" className="primary-button">{ui.add}</button>
      </div>
    </form>

            {!videos.length && <p>{ui.emptyPersonal}</p>}
            {videos.map(video => <div key={video.id} className={`youtube-shadowing-item youtube-shadowing-personal-item${selected?.id === video.id ? " selected" : ""}`}>
              <button type="button" onClick={() => { if (current.state !== "idle") { setError(ui.changeBlocked); return; } setSelectedId(video.id); setExpandedPersonalId(previous => previous === video.id ? null : video.id); setError(""); }} aria-expanded={expandedPersonalId === video.id} aria-label={`${ui.select} ${video.youtubeVideoId}`}>
                <img src={`https://img.youtube.com/vi/${video.youtubeVideoId}/mqdefault.jpg`} alt="" loading="lazy" />
                <span>{video.title || video.youtubeVideoId}</span>
              </button>
              {expandedPersonalId === video.id && <div className="youtube-shadowing-personal-actions">
              <button type="button" className={favoriteIds.has(video.youtubeVideoId) ? "youtube-shadowing-star active" : "youtube-shadowing-star"} aria-pressed={favoriteIds.has(video.youtubeVideoId)} title={starLabel(favoriteIds.has(video.youtubeVideoId))} aria-label={favoriteIds.has(video.youtubeVideoId) ? "Remove favorite" : "Add favorite"} onClick={() => toggleFavorite(video.youtubeVideoId)}><svg viewBox="0 0 24 24" width="19" height="19" fill={favoriteIds.has(video.youtubeVideoId) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 2 3.1 6.3 7 .9-5 4.9 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5-4.9 7-.9Z" /></svg></button>
              <button type="button" title={ui.edit} aria-label={`${ui.edit} ${video.youtubeVideoId}`} onClick={() => renameVideo(video)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z" /></svg></button>
              {copyUrlButton(video.youtubeVideoId)}
              {copyJsonButton(video.youtubeVideoId)}
              <button type="button" title={ui.remove} aria-label={`${ui.remove} ${video.youtubeVideoId}`} onClick={() => removeVideo(video)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 10v7M14 10v7" /></svg></button>
              </div>}
            </div>)}
          </div>}
        </div>
      </div>
      <div className="youtube-shadowing-practice">
        {selected ? <>
          <h3>{selected.title || ui.selected}</h3>
          <div className="youtube-shadowing-player">
            <iframe key={selected.youtubeVideoId} title="YouTube Shadowing" src={`https://www.youtube-nocookie.com/embed/${selected.youtubeVideoId}?playsinline=1`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          </div>
          <a href={selected.url} target="_blank" rel="noopener noreferrer">{ui.open}</a>
          <div className="youtube-shadowing-clock" role="timer" aria-label={ui.clock}>{format(seconds)}</div>
          <div className="youtube-shadowing-actions" role="group" aria-label={ui.controls}>
            <button type="button" onClick={playOrContinue} disabled={timer === "running" || timer === "saving"} title={timer === "paused" ? ui.resume : ui.start} aria-label={timer === "paused" ? ui.resume : ui.start}><ControlIcon lucide name="play" /></button>
            <button type="button" onClick={pause} disabled={timer !== "running"} title={ui.pause} aria-label={ui.pause}><ControlIcon lucide name="pause" /></button>
            <button type="button" onClick={() => void stop()} disabled={timer === "idle" || timer === "saving"} title={ui.stop} aria-label={ui.stop}><ControlIcon lucide name="stop" /></button>
          </div>
          <p>{ui.hint}</p>
        </> : <p>{ui.choose}</p>}
      </div>
    </div>
  </section>;
}
