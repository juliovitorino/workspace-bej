import { useEffect, useState } from "react";
import type { MentalIntention } from "../../types/hashmap";
import type { StudentLanguage, SourceLanguage } from "../../config/languages";
import { isAuthorMode } from "../../utils/authorMode";
import { GoogleTranslateIcon } from "../../components/GoogleTranslateIcon";
import { ShareStudyButton, studyShareText } from "../../components/ShareStudyButton";
import { createStudyDeepLink } from "../../utils/studyDeepLink";
import { CHUNK_LIKES_CHANGED, CHUNK_LIKES_KEY, chunkLikeTotal, incrementChunkLike, readChunkLikes } from "../../utils/chunkLikes";
import { deviceId } from "../study/studyDriveSync";
import { FavoriteChunkButton } from "../../components/FavoriteChunkButton";

type Props = {
  item: MentalIntention; id: string; target: string; source: string;
  language: StudentLanguage; sourceLanguage: SourceLanguage;
  onShowDetails: (item: MentalIntention) => void;
  onSpeak: () => void;
  captured?: boolean;
  favorite: boolean;
  onToggleFavorite: () => void;
};

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  const area = document.createElement("textarea");
  area.value = text; area.style.position = "fixed"; area.style.opacity = "0";
  document.body.appendChild(area); area.select();
  try { if (!document.execCommand("copy")) throw new Error("Copy failed"); }
  finally { area.remove(); }
}

export function DailyPhraseCardActions({ item, id, target, source, language, sourceLanguage, onShowDetails, onSpeak, favorite, onToggleFavorite, captured = false }: Props) {
  const [copied, setCopied] = useState<"text" | "id" | null>(null);
  const [error, setError] = useState("");
  const [likes, setLikes] = useState(() => { try { return readChunkLikes(); } catch { return {}; } });
  useEffect(() => {
    const refresh = () => { try { setLikes(readChunkLikes()); } catch { /* Preserve previous value */ } };
    const storage = (event: StorageEvent) => { if (event.key === CHUNK_LIKES_KEY) refresh(); };
    window.addEventListener(CHUNK_LIKES_CHANGED, refresh);
    window.addEventListener("storage", storage);
    return () => { window.removeEventListener(CHUNK_LIKES_CHANGED, refresh); window.removeEventListener("storage", storage); };
  }, []);
  useEffect(() => { setCopied(null); setError(""); }, [id]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function copy(value: string, kind: "text" | "id") {
    try { await copyText(value); setCopied(kind); setError(""); }
    catch { setError("Não foi possível copiar neste navegador."); }
  }
  const likeCount = chunkLikeTotal(likes, language, item.id);
  return <div className="chunk-flashcards-english-actions" aria-label="Ações da frase" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.75rem" }}>
    <button type="button" className="chunk-flashcards-speaker" onClick={onSpeak} aria-label={`Ouvir pronúncia de ${target}`} title="Ouvir pronúncia">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>
    </button>
    {!captured && <button type="button" className="chunk-flashcards-details" onClick={() => onShowDetails(item)} aria-label="Ver detalhes e exemplos" title="Ver detalhes e exemplos"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 7v14"/><path d="M3 18V5.5A2.5 2.5 0 0 1 5.5 3H8a4 4 0 0 1 4 2 4 4 0 0 1 4-2h2.5A2.5 2.5 0 0 1 21 5.5V18h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z"/></svg></button>}
    <button type="button" className="chunk-flashcards-details" onClick={() => void copy(target,"text")} aria-label="Copiar frase" title="Copiar frase">{copied === "text" ? "✓" : <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>}</button>
    {!captured && <ShareStudyButton className="chunk-flashcards-details" content={() => studyShareText([`🌐 ${language}: ${target.trim()}`, `🌐 ${sourceLanguage}: ${source.trim()}`], createStudyDeepLink({ module: "chunk", id: item.id, source: sourceLanguage, target: language }))}/>}
    {isAuthorMode() && <button type="button" className="chunk-flashcards-details" onClick={() => void copy(id,"id")} aria-label="Copiar ID (Modo Autor)" title="Copiar ID (Modo Autor)"><span aria-hidden="true" style={{fontSize:"1.25rem"}}>{copied === "id" ? "✓" : "🔢"}</span></button>}
    <button type="button" className="chunk-flashcards-details" onClick={() => window.open("https://translate.google.com/?sl="+encodeURIComponent(language.slice(0,2))+"&tl="+encodeURIComponent(sourceLanguage.slice(0,2))+"&text="+encodeURIComponent(target)+"&op=translate","_blank","noopener,noreferrer")} aria-label="Abrir frase no Google Tradutor" title="Abrir frase no Google Tradutor"><GoogleTranslateIcon size={26}/></button>
    {!captured && <button type="button" className="chunk-flashcards-details chunk-flashcards-like" onClick={() => { try { setLikes(incrementChunkLike(language,item.id,deviceId())); setError(""); } catch { setError("Não foi possível salvar a curtida."); } }} aria-label={`Curtir este chunk (${likeCount} likes)`} title={`Curtir este chunk (${likeCount} likes)`}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 10v12H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h3Zm0 0 4-8a3 3 0 0 1 3 3v4h5a3 3 0 0 1 2.9 3.8l-2 7A3 3 0 0 1 17 22H7"/></svg><span className="chunk-flashcards-like-count" aria-hidden="true">{likeCount}</span></button>}
    <FavoriteChunkButton active={favorite} onToggle={onToggleFavorite} />
    {error && <span role="alert">{error}</span>}
  </div>;
}
