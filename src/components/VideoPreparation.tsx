import {SlideControls,defaultSlide} from "./SlideControls";
import {ClipCutter,ClipLinkIcon} from "./ClipCutter";
import {useEditingTake} from "../features/recording/useEditingTake";
import {SilenceSliders} from "./SilenceControls";
import {CaptionMargins} from "./CaptionMargins";
import {GreenKey} from "./GreenKey";
import {BrollLock,TapeButton,videoBroll} from "./BrollProperties";
import {duplicateBroll,patchBroll} from "./brollTiming";
import type {FinalMarks} from "./projectTracks";
import { FinalCutEditor } from "./FinalCutEditor";
import { QuestionBoxEditor } from "./QuestionBoxEditor";
import { extractHighlights, normalizeTimelineCuts, normalizeFinalManualCuts, toVideoProject, type VideoProject, type VideoImageOverlay, type VideoTextOverlay, type VideoQuestionBox, type SubtitleSafeArea } from "../services/videoProject";
import { type ReactNode, useId, useEffect, useMemo, useRef, useState } from "react";

function CueOptions({number, children}: {number:number; children:ReactNode}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open,setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const popup = panel.current;
    const close = () => popup?.hidePopover();
    const scroll = (event:Event) => {
      if (event.target !== popup) close();
    };
    document.addEventListener("scroll",scroll,true);
    window.addEventListener("resize",close);
    return () => {
      document.removeEventListener("scroll",scroll,true);
      window.removeEventListener("resize",close);
    };
  },[open]);

  function position() {
    const popup = panel.current;
    if (!popup || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = below < 300 && rect.top > below;
    popup.style.left = Math.max(8,Math.min(rect.right,window.innerWidth-8)-260)+"px";
    popup.style.top = above ? "auto" : rect.bottom+4+"px";
    popup.style.bottom = above ? window.innerHeight-rect.top+4+"px" : "auto";
    popup.style.maxHeight = Math.max(80,(above ? rect.top : below)-12)+"px";
  }

  return <>
    <button type="button" ref={trigger} popoverTarget={id} onClick={position}
      title="Mais opções da legenda" aria-label={"Mais opções da legenda "+number}
      aria-expanded={open} className="secondary-button">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>
      </svg>
    </button>
    <div ref={panel} id={id} popover="auto" className="bej-cue-options" role="group"
      aria-label={"Opções da legenda "+number} onToggle={event=>setOpen(event.newState==="open")}>
      {children}
    </div>
  </>;
}

interface SilenceSettings { minSilence: number; minCut: number; margin: number; }
const NEW_SILENCE_DEFAULTS: SilenceSettings = { minSilence: 0.40, minCut: 0.25, margin: 0.15 };
const HORIZONTAL_SILENCE_DEFAULTS: SilenceSettings = { minSilence: 0.85, minCut: 1.50, margin: 0.40 };
const LEGACY_SILENCE_DEFAULTS: SilenceSettings = { minSilence: 0.55, minCut: 2.00, margin: 0.30 };
interface Production {
  id: string;
  intentionId: string;
  title: string;
  script: string;
  customCuts?: string;
  usagePatternLocked?: boolean;
  usagePattern?: string;
  usagePatternStart?: number;
  usagePatternDuration?: number;
  createdAt: string;
  updatedAt: string;
  revision?: number;
  cuts?: VideoProject["cuts"];
  localVideoFilename?: string;
  visualEffects?:VideoProject["visualEffects"];
  transitionClips?:VideoProject["transitionClips"];
  zoomClips?:VideoProject["zoomClips"];
  imageOverlays?: VideoImageOverlay[];
  textOverlays?: VideoTextOverlay[];
  questionBoxes?: VideoQuestionBox[];
  timelineCuts?: {startSeconds:number;endSeconds:number}[];
  edgeFades?:VideoProject["edgeFades"];
  finalMarks?:FinalMarks;
  finalManualCuts?: {startSeconds:number;endSeconds:number}[];
  silenceSettings?: SilenceSettings;
  skipSilenceCuts?: boolean;
  silenceReview?:VideoProject["silenceReview"];
  correctedSubtitles?: SubtitleCue[];
  subtitleSafeArea?: SubtitleSafeArea;
}
interface CutCandidate { id: number; recognized: string; start: number; end: number; similarity: number; }
interface CutProposal { id: number; phrase: string; candidates: CutCandidate[]; }
interface CutSelection { id: number; candidateId: number; approved: boolean; }
interface SubtitleCue {transitions?:import("../../scripts/bej-transitions.mjs").LinkedTransitions;start:number;end:number;text:string;simultaneousText?:string;position?:"bottom"|"center"|"top";reverseStyle?:boolean;reverseBackgroundColor?:string;uppercase?:boolean;fontSize?:number;}
interface EnvironmentDiagnostic {ok:boolean;checks:{key:string;status:"ok"|"warning"|"error";message:string}[];}
function formatOverlayTime(seconds:number):string {
  const units=Math.round(Math.max(0,seconds)*10000);
  const h=Math.floor(units/36000000),m=Math.floor(units%36000000/600000),s=Math.floor(units%600000/10000),fraction=units%10000;
  return [String(h).padStart(2,"0"),String(m).padStart(2,"0"),String(s).padStart(2,"0")].join(":")+"."+String(fraction).padStart(4,"0");
}
function parseOverlayTime(value:string):number|null {
  const match=/^(\d{2,3}):([0-5]\d):([0-5]\d)\.(\d{4})$/.exec(value.trim());
  return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/10000:null;
}
function OverlayTimeInput({seconds,onCommit,label}:{seconds:number;onCommit:(value:number)=>void;label:string}) {
  const [draft,setDraft]=useState(()=>formatOverlayTime(seconds));
  const [invalid,setInvalid]=useState(false);
  useEffect(()=>{setDraft(formatOverlayTime(seconds));setInvalid(false);},[seconds]);
  const commit=()=>{if(draft===formatOverlayTime(seconds)){setInvalid(false);return;}const value=parseOverlayTime(draft);if(value===null){setInvalid(true);return;}setInvalid(false);setDraft(formatOverlayTime(value));onCommit(value);};
  return <input aria-label={label} aria-invalid={invalid} title="HH:MM:SS.ffff" style={{display:"block",width:"10.5rem",borderColor:invalid?"#ef4444":undefined}} value={draft} onChange={e=>setDraft(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>;
}
function overlayFontSize(text:string,requested:number,horizontal:boolean):number {
  const lines=text.split("\n"),longest=Math.max(1,...lines.map(line=>[...line].reduce((n,ch)=>n+(ch===" "?0.35:/[ilI.,'!]/.test(ch)?0.32:/[MW@]/.test(ch)?0.9:0.62),0)));
  const width=horizontal?1920:1080,height=horizontal?1080:1920;
  return Math.max(10,Math.min(requested,Math.floor((width*.78-32)/(longest*.99)),Math.floor((height*.66-32)/(lines.length*1.35))));
}
function formatMinutesSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 1000));
  const minutes = Math.floor(total / 60000);
  const wholeSeconds = Math.floor((total % 60000) / 1000);
  const fraction = String(total % 1000).padStart(3,"0").replace(/0+$/,"");
  return String(minutes).padStart(2, "0") + ":" + String(wholeSeconds).padStart(2, "0") + (fraction ? "." + fraction : "");
}
function parseMinutesSeconds(value: string): number | null {
  const match = /^(\d+):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const result = Number(match[1]) * 60 + Number(match[2]) + Number("0." + (match[3] ?? "0"));
  return Number.isFinite(result) ? result : null;
}
function parseTimelineTime(value: string): number | null {
  const input = value.trim();
  const hours = /^(\d{1,3}):([0-5]\d):([0-5]\d(?:\.\d{1,3})?)$/.exec(input);
  if (hours) return Number(hours[1]) * 3600 + Number(hours[2]) * 60 + Number(hours[3]);
  return parseMinutesSeconds(input);
}
function parseTimelineRange(value: string): {startSeconds:number;endSeconds:number}|null {
  const match = /^\s*(\d{1,3}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?)\s*[-–—]\s*(\d{1,3}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?)\s*$/.exec(value);
  if (!match) return null;
  const startSeconds = parseTimelineTime(match[1]), endSeconds = parseTimelineTime(match[2]);
  return startSeconds !== null && endSeconds !== null && endSeconds > startSeconds ? {startSeconds,endSeconds} : null;
}
function formatTimelineTime(seconds:number):string {
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
  const sec=Number.isInteger(s)?String(s).padStart(2,"0"):s.toFixed(3).padStart(6,"0").replace(/0$/,"");
  return [String(h).padStart(2,"0"),String(m).padStart(2,"0"),sec].join(":");
}
function OverlayStartTime({seconds,onCommit,onInvalid,disabled}:{disabled?:boolean;seconds:number;onCommit:(seconds:number)=>void;onInvalid:()=>void}) {
  const [draft,setDraft]=useState(()=>formatTimelineTime(seconds));
  useEffect(()=>setDraft(formatTimelineTime(seconds)),[seconds]);
  function commit(){
    if(draft===formatTimelineTime(seconds))return;
    const parsed=parseTimelineTime(draft);
    if(parsed===null){onInvalid();return;}
    setDraft(formatTimelineTime(parsed));
    onCommit(parsed);
  }
  return <input disabled={disabled} type="text" inputMode="numeric" aria-label="Início do B-roll em horas minutos e segundos" placeholder="00:00:15" value={draft} onChange={event=>{
    const next=event.target.value;
    setDraft(next);
    // Commit only on blur/Enter. Updating the parent on each keystroke
    // previously reset the draft while users were typing a valid timestamp.
  }} onBlur={commit} onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();}} style={{display:"block",width:"8rem"}}/>;
}
function validSilenceSettings(settings: SilenceSettings): boolean {
  return Number.isFinite(settings.minSilence) && settings.minSilence >= 0.2 && settings.minSilence <= 1.5 &&
    Number.isFinite(settings.minCut) && settings.minCut >= 0.1 && settings.minCut <= 3 &&
    Number.isFinite(settings.margin) && settings.margin >= 0.05 && settings.margin <= 0.6;
}
const STORAGE_KEY = "bej-video-productions-v1";


function productionSize(value:unknown) {
  return (JSON.stringify(value).length*2/1024).toLocaleString("pt-BR",{maximumFractionDigits:2})+" KiB";
}

function downloadProduction(value:unknown, filename:string){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;
  link.download=filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function writeProduction(previous:Production|undefined, replacement:Production|null){
  const id=replacement?.id??previous?.id;
  const current:Production[]=JSON.parse(localStorage.getItem(STORAGE_KEY)??"[]");
  if(!Array.isArray(current)||!id)throw Error("Não foi possível ler as produções locais.");
  const matches=current.filter(item=>item?.id===id);
  if(matches.length>1||JSON.stringify(matches[0])!==JSON.stringify(previous)){
    throw Error("A produção mudou em outra aba ou possui um ID repetido. Exporte suas alterações e reabra o Studio.");
  }
  const next=current.filter(item=>item?.id!==id);
  if(replacement)next.unshift(replacement);
  try{
    localStorage.setItem(STORAGE_KEY,JSON.stringify(next));
  }catch(error){
    if(error instanceof DOMException&&error.name==="QuotaExceededError"){
      throw Error("Espaço insuficiente no navegador. Use Gerenciar produções para baixar e excluir versões antigas e tente novamente.");
    }
    throw error;
  }
  return readProductions();
}

function readProductions(): Production[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is Production =>
      typeof entry === "object" && entry !== null &&
      typeof entry.id === "string" && typeof entry.intentionId === "string" &&
      typeof entry.title === "string" && typeof entry.script === "string" &&
      typeof entry.createdAt === "string" && typeof entry.updatedAt === "string");
  } catch { return []; }
}

export function buildVideoEditingPrompt(production: Pick<Production, "title" | "script">): string {
  return [
    "BEJ VIDEO STUDIO — INSTRUÇÕES PARA EDIÇÃO",
    "Produção: " + production.title,
    "",
    "ROTEIRO FINAL (fonte de referência, não reescrever):",
    production.script,
    "",
    "OBJETIVO: entregar um YouTube Short vertical 9:16 em MP4 (H.264/AAC).",
    "IMPORTANTE: este texto NÃO é o vídeo. Solicite também o arquivo original MOV/MP4.",
    "ETAPA 1 — PRÉVIA CONSERVADORA DE SILÊNCIOS (sem transcrição):",
    "No repositório BEJ, execute: python3 scripts/bej-video-silences.py video-original.mp4 --output previa-bej.mp4",
    "Requer Python 3, FFmpeg e FFprobe instalados no computador. O comando produz MP4 e relatório .cuts.json; não altera o original.",
    "Parâmetros padrão: limiar -35 dB, silêncio mínimo 0,55 s, corte removível mínimo 2 s e margem de 0,30 s em cada lado.",
    "Revise visualmente a prévia antes de publicar. O detector não reconhece erros de fala nem repetições didáticas.",
    "",
    "ETAPA 2 — EDIÇÃO INTELIGENTE (depende de transcrição):",
    "1. Inspecione o vídeo e obtenha uma transcrição com timestamps.",
    "2. Compare a fala ao roteiro final. Detecte pausas longas, tentativas interrompidas e retomadas.",
    "3. Prefira a tomada completa e correta; não elimine repetições didáticas ou pausas expressivas.",
    "4. Apresente um plano de cortes com timestamps e justificativas para revisão humana.",
    "5. Só depois da aprovação, aplique os cortes usando FFmpeg e monte o vídeo com Remotion.",
    "6. Gere legendas sincronizadas e destaque expressões em inglês sem inventar falas.",
    "7. Renderize o MP4 final. Se o ambiente não tiver acesso ao vídeo, FFmpeg ou Remotion, explique o que falta e forneça o projeto/instruções executáveis.",
    "Nunca afirme ter gerado um MP4 sem realmente renderizar e verificar o arquivo."
  ].join("\n");
}

function PhraseIcon(){
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="3" width="20" height="18" rx="3"/><path d="M7 9V7h10v2M12 7v10M9 17h6"/>
  </svg>;
}
function phraseDuration(item:VideoTextOverlay){
  return Number((item.endSeconds-item.startSeconds).toFixed(4));
}
function movePhrase(item:VideoTextOverlay,startSeconds:number,linkedToCue:boolean):VideoTextOverlay {
  const duration=item.endSeconds-item.startSeconds;
  return {...item,linkedToCue,startSeconds,endSeconds:startSeconds+duration};
}
function parsePhraseDuration(raw:string){
  const value=raw.trim().replace(",",".");
  const seconds=Number(value);
  return /^(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/.test(value)&&Number.isFinite(seconds)&&seconds>0?seconds:null;
}
function PhraseDurationInput({seconds,onCommit}:{seconds:number;onCommit:(value:number)=>void}){
  const [draft,setDraft]=useState(String(seconds));
  const [invalid,setInvalid]=useState(false);
  useEffect(()=>{setDraft(String(seconds));setInvalid(false);},[seconds]);
  function commit(){
    const duration=parsePhraseDuration(draft);
    setInvalid(duration===null);
    setDraft(String(duration??seconds));
    if(duration!==null&&duration!==seconds)onCommit(duration);
  }
  return <label>Duração (s)
    <input type="text" inputMode="decimal" aria-label="Duração da frase em segundos" value={draft}
      onChange={event=>{setDraft(event.target.value);setInvalid(false);}} onBlur={commit}
      onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();}}
      style={{display:"block",width:"7rem"}}/>
    {invalid&&<small role="alert">Duração anterior mantida. Use um valor positivo com até 4 casas decimais.</small>}
  </label>;
}
function subtitleMatches(cues:SubtitleCue[],query:string){
  const normalize=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
  if(!terms.length)return null;
  // Match literal terms in order without chaining greedy wildcards.
  const patterns=terms.map(term=>new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"g"));
  const matches=(text:string)=>{
    let offset=0;
    for(const pattern of patterns){
      pattern.lastIndex=offset;
      if(!pattern.test(text))return false;
      offset=pattern.lastIndex;
    }
    return true;
  };
  const lines=cues.map(cue=>normalize(cue.text));
  const single=lines.map(matches);
  const found=new Set<number>();
  lines.forEach((line,index)=>{
    if(single[index])found.add(index);
    if(terms.length>1&&index>0&&!single[index-1]&&!single[index]&&matches(lines[index-1]+" "+line)){
      found.add(index-1);
      found.add(index);
    }
  });
  return found;
}
function BrollIcon(){
  return (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 17 5-5 3 3 5-6 5 6"/>
  </svg>
  );
}

export function VideoPreparation({ intentionId, initialTitle, horizontal = false, intentionPattern, onClose }: {
  intentionId: string;
  initialTitle: string;
  horizontal?: boolean;
  intentionPattern?: string;
  onClose: () => void;
}) {
  const [productions, setProductions] = useState<Production[]>(readProductions);
  const [selectedId, setSelectedId] = useState<string>("");
  const [title, setTitle] = useState(initialTitle);
  const [script, setScript] = useState("");
  const [transcribingOriginal,setTranscribingOriginal] = useState(false);
  const [originalTranscriptCues,setOriginalTranscriptCues] = useState<SubtitleCue[]>([]);
  const [customCuts, setCustomCuts] = useState("");
  const [usagePatternLocked,setUsagePatternLocked]=useState(false);
  const [usagePattern, setUsagePattern] = useState("");
  const [usagePatternStart, setUsagePatternStart] = useState(0);
  const [usagePatternStartText, setUsagePatternStartText] = useState("00:00");
  const [usagePatternDuration, setUsagePatternDuration] = useState(5);
  const [visualEffects,setVisualEffects]=useState<NonNullable<VideoProject["visualEffects"]>>([]);
  const [transitionClips,setTransitionClips]=useState<NonNullable<VideoProject["transitionClips"]>>([]);
  const [zoomClips,setZoomClips]=useState<NonNullable<VideoProject["zoomClips"]>>([]);
  const [imageOverlays, setImageOverlays] = useState<VideoImageOverlay[]>([]);
  // Keep editor state out of the exported project, including repeated uses of one file.
  const [brollRows,setBrollRows]=useState<{id:string;open:boolean}[]>([]);
  function loadBrolls(items:VideoImageOverlay[]){
    setImageOverlays(items);
    setBrollRows(items.map(()=>({id:crypto.randomUUID(),open:false})));
  }
  function toggleBrollRow(index:number){
    setBrollRows(rows=>rows.map((row,i)=>i===index?{...row,open:!row.open}:row));
  }
  function expandBrolls(open:boolean){
    setBrollRows(rows=>rows.map(row=>({...row,open})));
  }
  function removeBroll(index:number){
    setBrollRows(rows=>rows.filter((_,i)=>i!==index));
    setImageOverlays(items=>items.filter((_,i)=>i!==index));
  }
  const brollPicker=useRef<HTMLDialogElement>(null);
  const [copyMedia,setCopyMedia]=useState(true);
  const [associationError,setAssociationError]=useState("");
  function updateEditorImages(items:VideoImageOverlay[]){
    setImageOverlays(items);
    setBrollRows(rows=>rows.length===items.length?rows:items.map((_,i)=>rows[i]??{id:crypto.randomUUID(),open:false}));
  }
  const [brollStart,setBrollStart]=useState<number|null>(null);
  const [textOverlays, setTextOverlays] = useState<VideoTextOverlay[]>([]);
  const [questionBoxes,setQuestionBoxes] = useState<VideoQuestionBox[]>([]);
  const [overlayPreviewMode,setOverlayPreviewMode] = useState<"composition"|"temporal">("composition");
  const [overlayPreviewSeconds,setOverlayPreviewSeconds] = useState(0);
  const [selectedOverlayIndex,setSelectedOverlayIndex] = useState<number|null>(null);
  const [subtitleSafeArea,setSubtitleSafeArea] = useState<SubtitleSafeArea>({preset:"universal",bottomPercent:25});
  const [showSafeAreaGuide,setShowSafeAreaGuide] = useState(true);
  const safeAreaForRender = horizontal ? {} : {subtitleSafeArea};
  const [overlayGridVisible,setOverlayGridVisible] = useState(true);
  const [timelineCuts,setTimelineCuts] = useState<{startSeconds:number;endSeconds:number}[]>([]);
  const [editorOpen,setEditorOpen]=useState<"original"|"final">();
  const [edgeFades,setEdgeFades]=useState<VideoProject["edgeFades"]>();
  const [finalMarks,setFinalMarks]=useState<FinalMarks>();
  const [finalManualCuts,setFinalManualCuts] = useState<{startSeconds:number;endSeconds:number}[]>([]);
  const [finalCutStart,setFinalCutStart] = useState("00:00:00.000");
  const [finalCutEnd,setFinalCutEnd] = useState("00:00:00.000");
  function parseFinalTime(value:string):number|null{
    const match=/^(\d{2,}):([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value.trim());
    if(!match)return null;
    return Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/1000;
  }
  function formatFinalTime(seconds:number):string{
    const ms=Math.round(seconds*1000);
    return String(Math.floor(ms/3600000)).padStart(2,"0")+":"+String(Math.floor(ms%3600000/60000)).padStart(2,"0")+":"+String(Math.floor(ms%60000/1000)).padStart(2,"0")+"."+String(ms%1000).padStart(3,"0");
  }
  function addFinalManualCut(){
    const startSeconds=parseFinalTime(finalCutStart),endSeconds=parseFinalTime(finalCutEnd);
    if(startSeconds===null||endSeconds===null||endSeconds<=startSeconds){setError("Informe início e fim válidos em hh:mm:ss.fff (fim maior que início).");return;}
    try{
      const merged=normalizeFinalManualCuts([...finalManualCuts,{startSeconds,endSeconds}]);
      setFinalManualCuts(merged);setError("");
      setMessage("Corte final adicionado. Será aplicado automaticamente após a renderização. Exporte o JSON para preservar a lista.");
    }catch(e){setError(e instanceof Error?e.message:"Corte final inválido.");}
  }
  const [silenceSettings,setSilenceSettings] = useState<SilenceSettings>({...(horizontal ? HORIZONTAL_SILENCE_DEFAULTS : NEW_SILENCE_DEFAULTS)});
  const [silenceReview,setSilenceReview]=useState<VideoProject["silenceReview"]>();
  const [skipSilenceCuts,setSkipSilenceCuts] = useState(false);
  const [localImages, setLocalImages] = useState<string[]>([]);
  const [imageLibraryError, setImageLibraryError] = useState("");
  const [onlyUsedMedia,setOnlyUsedMedia]=useState(false);
  const mediaUseCounts=useMemo(()=>{
    const counts=new Map<string,number>();
    for(const {filename,timelineEnabled} of imageOverlays)if(timelineEnabled!==false)counts.set(filename,(counts.get(filename)??0)+1);
    return counts;
  },[imageOverlays]);
  const usedMedia=useMemo(()=>localImages.filter(name=>mediaUseCounts.has(name)),[localImages,mediaUseCounts]);
  const visibleMedia=onlyUsedMedia?usedMedia:localImages;
  const [imagesLoading, setImagesLoading] = useState(false);
  const [intentionIdCopied, setIntentionIdCopied] = useState(false);
  const [environment,setEnvironment]=useState<EnvironmentDiagnostic|null>(null);
  const [environmentLoading,setEnvironmentLoading]=useState(false);
  const [environmentError,setEnvironmentError]=useState("");
  const [environmentOpen,setEnvironmentOpen]=useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const editingTake=useEditingTake(intentionId);
  const [generating, setGenerating] = useState(false);
  const [timings,setTimings] = useState<{stages:{label:string;duration:string}[];total:string;renderTotal?:string;analysisTotal?:string|null}|null>(null);
  const [proposals, setProposals] = useState<CutProposal[]>([]);
  const [selections, setSelections] = useState<CutSelection[]>([]);
  const passiveReview=useRef<SubtitleCue[]|null>(null);
  const [subtitleCues,setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [searchOpen,setSearchOpen]=useState(false);
  const [subtitleQuery,setSubtitleQuery]=useState("");
  const searchInput=useRef<HTMLInputElement>(null);
  const reviewList=useRef<HTMLDivElement>(null);
  const [editingMatch,setEditingMatch]=useState<number|null>(null);
  const searchMatches=useMemo(()=>subtitleMatches(subtitleCues,subtitleQuery),[subtitleCues,subtitleQuery]);
  function closeSearch(){
    setSubtitleQuery("");
    setSearchOpen(false);
    setEditingMatch(null);
  }
  useEffect(()=>{
    if(reviewList.current)reviewList.current.scrollTop=0;
  },[subtitleQuery]);
  const [onlyBroll,setOnlyBroll]=useState(false);
  const phrasePicker=useRef<HTMLDialogElement>(null);
  const [phraseStart,setPhraseStart]=useState<number|null>(null);
  const [onlyPhrases,setOnlyPhrases]=useState(false);
  const phraseStarts=useMemo(()=>new Set(textOverlays.filter(item=>item.linkedToCue).map(item=>item.startSeconds)),[textOverlays]);
  const brollStarts=useMemo(()=>new Set(imageOverlays.filter(i=>i.timelineEnabled!==false).map(item=>item.startSeconds)),[imageOverlays]);
  const visibleCues=useMemo(()=>subtitleCues
    .map((cue,index)=>({cue,index}))
    .filter(({cue,index})=>(!searchMatches||searchMatches.has(index)||index===editingMatch)
      &&(!onlyBroll||brollStarts.has(cue.start))&&(!onlyPhrases||phraseStarts.has(cue.start))),
    [subtitleCues,onlyBroll,brollStarts,onlyPhrases,phraseStarts,searchMatches,editingMatch]);
  const phraseCount=onlyPhrases?subtitleCues.filter(cue=>phraseStarts.has(cue.start)).length:0;
  const brollCount=onlyBroll?subtitleCues.filter(cue=>brollStarts.has(cue.start)).length:0;
  const subtitleHistory=useRef<{undo:SubtitleCue[][];redo:SubtitleCue[][]}>({undo:[],redo:[]});
  const [,setSubtitleHistoryVersion]=useState(0);
  function resetSubtitleHistory(){
    setOnlyBroll(false);setOnlyPhrases(false);
    closeSearch();
    subtitleHistory.current={undo:[],redo:[]};
    setSubtitleHistoryVersion(v=>v+1);
  }
  function editSubtitleCues(change:(current:SubtitleCue[])=>SubtitleCue[]){
    const next=change(subtitleCues);
    if(JSON.stringify(next)===JSON.stringify(subtitleCues))return;
    subtitleHistory.current.undo.push(subtitleCues.map(cue=>({...cue})));
    if(subtitleHistory.current.undo.length>100)subtitleHistory.current.undo.shift();
    subtitleHistory.current.redo=[];
    setSubtitleCues(next);
    setSubtitleHistoryVersion(v=>v+1);
  }
  function undoSubtitleEdit(){
    const previous=subtitleHistory.current.undo.pop();
    if(!previous)return;
    subtitleHistory.current.redo.push(subtitleCues.map(cue=>({...cue})));
    setSubtitleCues(previous);
    setSubtitleHistoryVersion(v=>v+1);
  }
  function redoSubtitleEdit(){
    const next=subtitleHistory.current.redo.pop();
    if(!next)return;
    subtitleHistory.current.undo.push(subtitleCues.map(cue=>({...cue})));
    setSubtitleCues(next);
    setSubtitleHistoryVersion(v=>v+1);
  }
  const [subtitlePreview,setSubtitlePreview] = useState("");
  const [editingImportedSubtitles,setEditingImportedSubtitles] = useState(false);
  const [preparingImportedPreview,setPreparingImportedPreview] = useState(false);
  const reviewPlayer = useRef<HTMLVideoElement>(null);
  const playbackFrame = useRef<number | null>(null);
  function stopTrackingCue() {
    if (playbackFrame.current !== null) cancelAnimationFrame(playbackFrame.current);
    playbackFrame.current = null;
  }
  useEffect(() => stopTrackingCue, [subtitlePreview]);
  function playCue(cue: SubtitleCue) {
    const player = reviewPlayer.current;
    if (!player) return;
    stopTrackingCue();
    player.currentTime = cue.start;
    // timeupdate is too infrequent to audition short cuts.
    const checkEnd = () => {
      if (player.currentTime >= cue.end) {
        player.pause();
        player.currentTime = cue.end;
        stopTrackingCue();
      } else if (!player.paused) playbackFrame.current = requestAnimationFrame(checkEnd);
    };
    void player.play().catch(() => setError("Não foi possível reproduzir o trecho."));
    playbackFrame.current = requestAnimationFrame(checkEnd);
  }
  const [copiedCueIndex,setCopiedCueIndex] = useState<number|null>(null);
  const [addedCueIndex,setAddedCueIndex] = useState<number|null>(null);
  const scissorsTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function findCueCut(cue:SubtitleCue) {
    return timelineCuts.find(c=>Math.abs(c.startSeconds-cue.start)<0.005&&Math.abs(c.endSeconds-cue.end)<0.005);
  }
  async function pasteSubtitleText(index:number){
    try{
      const text=(await navigator.clipboard.readText()).trim();
      if(!text){setError("A área de transferência está vazia.");return;}
      if(/[\r\n]/.test(text)){setError("Cole apenas uma linha de legenda por vez.");return;}
      if(text.length>500){setError("A legenda deve ter no máximo 500 caracteres.");return;}
      const existing=subtitleCues[index]?.text?.trim()??"";
      const combined=existing ? existing+" "+text : text;
      if(combined.length>500){setError("A legenda concatenada deve ter no máximo 500 caracteres.");return;}
      editSubtitleCues(current=>current.map((cue,i)=>i===index?{...cue,text:combined}:cue));
      setError("");setMessage("Texto acrescentado à legenda "+(index+1)+".");
    }catch{setError("Não foi possível acessar a área de transferência. Verifique a permissão do navegador.");}
  }
  function toggleSubtitleCut(cue:SubtitleCue,index:number) {
    const cut=findCueCut(cue);
    if(cut){
      setTimelineCuts(current=>current.filter(item=>item!==cut));
      setError("");
      setMessage("Corte removido da fila: "+formatFinalTime(cue.start)+"-"+formatFinalTime(cue.end));
      return;
    }
    if(timelineCuts.length>=30){setError("Máximo de 30 cortes.");return;}
    if(timelineCuts.some(c=>cue.start<c.endSeconds&&cue.end>c.startSeconds)){setError("O intervalo se sobrepõe a outro corte.");return;}
    if(!Number.isFinite(cue.start)||!Number.isFinite(cue.end)||cue.start<0||cue.end<=cue.start){setError("Intervalo inválido.");return;}
    setTimelineCuts(current=>[...current,{startSeconds:cue.start,endSeconds:cue.end}]);
    setError("");setMessage("Corte adicionado à fila: "+formatFinalTime(cue.start)+"-"+formatFinalTime(cue.end));
    if(scissorsTimer.current!==null)clearTimeout(scissorsTimer.current);
    setAddedCueIndex(index);
    scissorsTimer.current=setTimeout(()=>{setAddedCueIndex(null);scissorsTimer.current=null;},2500);
  }
  const copyTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(copyTimer.current!==null)clearTimeout(copyTimer.current);if(scissorsTimer.current!==null)clearTimeout(scissorsTimer.current);},[]);
  const [copiedTextCueIndex,setCopiedTextCueIndex] = useState<number|null>(null);
  const copyTextTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  async function copyCueText(cue: SubtitleCue,index:number) {
    try {
      await navigator.clipboard.writeText(cue.text);
      if(copyTextTimer.current!==null)clearTimeout(copyTextTimer.current);
      setCopiedTextCueIndex(index);
      copyTextTimer.current=setTimeout(()=>{setCopiedTextCueIndex(null);copyTextTimer.current=null;},2500);
    } catch {setError("Não foi possível copiar o texto da legenda. Verifique a permissão da área de transferência.");}
  }
  useEffect(()=>()=>{if(copyTextTimer.current!==null)clearTimeout(copyTextTimer.current);},[]);
  async function copyCueRange(cue: SubtitleCue,index:number) {
    const interval=formatFinalTime(cue.start)+"-"+formatFinalTime(cue.end);
    try {
      await navigator.clipboard.writeText(interval);
      if(copyTimer.current!==null)clearTimeout(copyTimer.current);
      setCopiedCueIndex(index);
      copyTimer.current=setTimeout(()=>{setCopiedCueIndex(null);copyTimer.current=null;},2500);
    } catch {setError("Não foi possível copiar o intervalo. Verifique a permissão da área de transferência.");}
  }
  function pasteCutRange(event: React.ClipboardEvent<HTMLInputElement>,index:number) {
    const interval=parseTimelineRange(event.clipboardData.getData("text"));
    if(!interval)return;
    event.preventDefault();
    setTimelineCuts(current=>current.map((cut,i)=>i===index?interval:cut));
    setError("");
  }
  const [importedSubtitleReview,setImportedSubtitleReview] = useState<SubtitleCue[]|null>(null);
  const [savedSubtitlesAvailable,setSavedSubtitlesAvailable] = useState(false);
  const subtitleEditorRef=useRef<HTMLElement|null>(null);
  async function editImportedSubtitles(cues: SubtitleCue[]) {
    setSavedSubtitlesAvailable(true);
    setEditingImportedSubtitles(true);
    resetSubtitleHistory();setSubtitleCues(cues.map(cue=>({...cue})));
    setError("");
    setMessage("Legendas importadas abertas para edição. Revise, salve e exporte o JSON atualizado.");
    try {
      const response=await fetch("http://127.0.0.1:4789/subtitle-review?intentionId="+encodeURIComponent(intentionId));
      const result=await response.json();
      if(response.ok&&result?.ok&&Array.isArray(result.cues)&&result.cues.length===cues.length&&
        result.cues.every((cue:SubtitleCue,i:number)=>Math.abs(cue.start-cues[i].start)<0.15&&Math.abs(cue.end-cues[i].end)<0.15)){
        setSubtitlePreview("http://127.0.0.1:4789"+result.previewUrl);
      } else setSubtitlePreview("");
    } catch {setSubtitlePreview("");}
    requestAnimationFrame(()=>subtitleEditorRef.current?.scrollIntoView({behavior:"smooth",block:"start"}));
  }

  async function reopenReviewedSubtitles(){
    const stored=importedSubtitleReview ?? productions.find(item=>item.id===selectedId)?.correctedSubtitles;
    if(stored?.length){await editImportedSubtitles(stored);return;}
    try{
      const response=await fetch("http://127.0.0.1:4789/subtitle-corrections?intentionId="+encodeURIComponent(intentionId));
      const result=await response.json();
      if(!response.ok||!Array.isArray(result.cues)||!result.cues.length)throw Error("Nenhuma legenda revisada encontrada.");
      await editImportedSubtitles(result.cues);
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível recuperar as legendas.");}
  }
  useEffect(()=>{
    let active=true;
    fetch("http://127.0.0.1:4789/subtitle-corrections?intentionId="+encodeURIComponent(intentionId))
      .then(response=>response.ok?response.json():null)
      .then(result=>{if(active)setSavedSubtitlesAvailable(Boolean(result?.cues?.length));}).catch(()=>{});
    return ()=>{active=false;};
  },[intentionId]);
  async function prepareImportedPreview(){
    if(!subtitleCues.length)return;
    setPreparingImportedPreview(true);setError("");setMessage("Preparando prévia do vídeo para conferir as legendas importadas, sem Whisper...");
    try{
      const response=await fetch("http://127.0.0.1:4789/prepare-imported-preview",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({intentionId,script,cues:subtitleCues,customCuts,silenceSettings,silenceReview,skipSilenceCuts})
      });
      const result:{ok?:boolean;previewUrl?:string;error?:string}=await response.json();
      if(!response.ok||!result.ok||!result.previewUrl)throw new Error(result.error||"Não foi possível preparar a prévia.");
      setSubtitlePreview("http://127.0.0.1:4789"+result.previewUrl+"?v="+Date.now());
      setMessage("Prévia disponível. Confira os trechos pelo player ou pelos botões ▶ das legendas.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Falha ao preparar a prévia.");setMessage("");}
    finally{setPreparingImportedPreview(false);}
  }

  async function checkEnvironment(){
    setEnvironmentLoading(true);setEnvironmentError("");
    try{
      const response=await fetch("http://127.0.0.1:4789/environment-check?intentionId="+encodeURIComponent(intentionId));
      const result:EnvironmentDiagnostic&{error?:string}=await response.json();
      if(!response.ok||!Array.isArray(result.checks))throw new Error(result.error||"Diagnóstico indisponível.");
      setEnvironment(result);
    }catch(e){setEnvironment(null);setEnvironmentError(e instanceof Error?e.message:"Inicie npm run studio para validar o ambiente.");}
    finally{setEnvironmentLoading(false);}
  }
  useEffect(()=>{void checkEnvironment();},[intentionId]);

  const relevant = productions.filter(entry => entry.intentionId === intentionId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if(editorOpen)return;
      if(event.key==="Escape"&&searchInput.current&&event.target===searchInput.current){
        event.preventDefault();event.stopImmediatePropagation();closeSearch();return;
      }
      if (event.key === "Escape" && !document.querySelector("dialog.bej-clip[open]") && !brollPicker.current?.open && !phrasePicker.current?.open) { event.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [onClose,editorOpen]);

  // A passive review is not an edit. Prefer the selected project, then
  // recheck the disk when opening the editor, even after switching versions.
  const savedCues=relevant.find(item=>item.id===selectedId)?.correctedSubtitles;
  const activeReview=editingImportedSubtitles||subtitleHistory.current.undo.length>0||subtitleHistory.current.redo.length>0;
  const projectCues=importedSubtitleReview??(savedCues?.length?savedCues:undefined);
  const visualCues=activeReview?subtitleCues:projectCues??subtitleCues;
  const recoverCaptions=!activeReview&&!projectCues&&(!subtitleCues.length||subtitleCues===passiveReview.current);

  const [linkedMedia,setLinkedMedia]=useState(new Set<string>());
  async function refreshImages() {
    setImagesLoading(true);
    setImageLibraryError("");
    try {
      const response = await fetch("http://127.0.0.1:4789/images?intentionId=" + encodeURIComponent(intentionId));
      const data: { ok?: boolean; images?: { name: string; linked?: boolean }[]; error?: string } = await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.images)) throw new Error(data.error || "Falha ao listar imagens.");
      setLinkedMedia(new Set(data.images.filter(image=>image.linked).map(image=>image.name)));
      setLocalImages(data.images.map(image => image.name));
    } catch {
      setLocalImages([]);
      setImageLibraryError("Biblioteca local indisponível. No PC, execute npm run studio e npm run dev.");
    } finally { setImagesLoading(false); }
  }

  function updateOverlay(index: number, patch: Partial<VideoImageOverlay>) {
    setImageOverlays(current => current.map((item, i) => i === index ? patchBroll(item,patch) : item));
  }
  function addOverlay(name: string, element = false) {
    const row={id:crypto.randomUUID(),open:true};
    setBrollRows(rows=>[...rows,row]);
    setImageOverlays(current => [...current, { filename: name, startSeconds: 0, durationSeconds: 5, position: "center", widthPercent: 70, layout: element ? "element" : "split", elementX: 50, elementY: 50, elementScale: 100, elementOpacity: 100, splitPercent: 40, splitPosition: horizontal ? "left" : "top", protectFromSilenceCuts:true }]);
  }
  useEffect(() => { void refreshImages(); }, []);
  useEffect(() => {
    let active=true;
    fetch("http://127.0.0.1:4789/subtitle-review?intentionId="+encodeURIComponent(intentionId))
      .then(async response=>response.ok?response.json():null)
      .then(result=>{if(active&&result?.ok&&Array.isArray(result.cues)){
        passiveReview.current=result.cues;
        setSubtitleCues(current=>current.length?current:result.cues);
        setSubtitlePreview("http://127.0.0.1:4789"+result.previewUrl);
        if(result.incompatible)setMessage("Há correções locais salvas, mas seus timestamps não coincidem com esta prévia. Elas foram preservadas no disco e não substituíram as legendas atuais.");
        else if(result.recovered)setMessage("Correções locais recuperadas automaticamente. Confira as legendas antes de renderizar.");
      }}).catch(()=>{});
    return ()=>{active=false;};
  },[intentionId]);

  function validateImages(): boolean {
    try {
      toVideoProject({ id: "validation", intentionId, title, script, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), imageOverlays, textOverlays });
      return true;
    } catch {
      setError("Confira os tempos, dimensões, posição e opacidade dos elementos e B-rolls.");
      return false;
    }
  }

  async function copyIntentionId() {
    try {
      await navigator.clipboard.writeText(intentionId);
      setIntentionIdCopied(true);
      window.setTimeout(() => setIntentionIdCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar o ID. Verifique a permissão da área de transferência.");
    }
  }

  const sizes=useMemo(()=>({
    total:productionSize(productions),
    rows:productions.map(item=>({item,size:productionSize(item)}))
  }),[productions]);
  const draftIdentity=useRef<{id:string;createdAt:string}|null>(null);
  function identity(entry:Production|undefined){
    if(entry)return {id:entry.id,createdAt:entry.createdAt};
    return draftIdentity.current??={id:crypto.randomUUID(),createdAt:new Date().toISOString()};
  }

  function removeProduction(item:Production){
    if(item.id===selectedId||generating)return;
    if(!window.confirm("Excluir esta versão do navegador?\n"+item.title+"\n"+item.id+"\n"+new Date(item.updatedAt).toLocaleString("pt-BR")+"\nO vídeo e os arquivos em disco serão mantidos."))return;
    try{
      setProductions(writeProduction(item,null));
      setError("");
      setMessage("Versão removida do navegador.");
    }catch(error){setError(error instanceof Error?error.message:"Falha ao excluir a produção.");}
  }

  function save() {
    let validCuts: typeof timelineCuts;
    try{validCuts=normalizeTimelineCuts(timelineCuts);normalizeFinalManualCuts(finalManualCuts);}catch(e){setError(e instanceof Error?e.message:"Cortes inválidos.");return;}
    if (!validateImages()) return;
    if (!validSilenceSettings(silenceSettings)) {setError("Confira os parâmetros de silêncio.");return;}
    if (usagePattern.trim() && parseMinutesSeconds(usagePatternStartText) === null) { setError("Informe o início no formato mm:ss, por exemplo 01:25."); return; }
    if (!title.trim() || !script.trim()) {
      setError("Informe o título e cole o roteiro final.");
      return;
    }
    const now = new Date().toISOString();
    const existing = productions.find(entry => entry.id === selectedId);
    const entry: Production = {
      ...identity(existing),
      intentionId,
      title: title.trim(),
      script,
      customCuts,
      usagePatternLocked,usagePattern,
      usagePatternStart,
      usagePatternDuration,
      visualEffects,transitionClips,zoomClips,imageOverlays,
      textOverlays,questionBoxes,
      ...safeAreaForRender,
      timelineCuts: validCuts,
      edgeFades,finalMarks,finalManualCuts:normalizeFinalManualCuts(finalManualCuts),
      silenceSettings,
      skipSilenceCuts,silenceReview,
      correctedSubtitles: editingImportedSubtitles?subtitleCues:importedSubtitleReview ?? existing?.correctedSubtitles,
      updatedAt: now,
      revision: (existing?.revision ?? 0) + 1,
      cuts: existing?.cuts ?? [],
      localVideoFilename: existing?.localVideoFilename
    };
    try {
      setProductions(writeProduction(existing,entry));
      setSelectedId(entry.id);
      setTimelineCuts(validCuts);
      setError("");
      setMessage("Produção salva neste dispositivo.");
    } catch (error) {
      setError(error instanceof Error?error.message:"Não foi possível salvar.");
    }
  }

  function choose(id: string) {
    const entry = productions.find(value => value.id === id);
    if (!entry) return;
    setSelectedId(entry.id);
    resetSubtitleHistory();setSubtitleCues([]);setSubtitlePreview("");setEditingImportedSubtitles(false);
    setImportedSubtitleReview(entry.correctedSubtitles?.length ? entry.correctedSubtitles.map(cue=>({...cue})) : null);
    setTitle(entry.title);
    setScript(entry.script);
    setCustomCuts(entry.customCuts ?? "");
    setUsagePatternLocked(!!entry.usagePatternLocked);
    setUsagePattern(entry.usagePattern ?? "");
    setUsagePatternStart(entry.usagePatternStart ?? 0);
    setUsagePatternStartText(formatMinutesSeconds(entry.usagePatternStart ?? 0));
    setUsagePatternDuration(entry.usagePatternDuration ?? 5);
    setVisualEffects(entry.visualEffects??[]);setTransitionClips(entry.transitionClips??[]);setZoomClips(entry.zoomClips??[]);loadBrolls(entry.imageOverlays ?? []);
    setTextOverlays(entry.textOverlays ?? []);setQuestionBoxes(entry.questionBoxes??[]);
    setSubtitleSafeArea(entry.subtitleSafeArea ?? {preset:"legacy",bottomPercent:13});
    setTimelineCuts(entry.timelineCuts ?? []);
    setEdgeFades(entry.edgeFades);setFinalMarks(entry.finalMarks);setFinalManualCuts(entry.finalManualCuts ?? []);
    setSilenceSettings(entry.silenceSettings ?? {...LEGACY_SILENCE_DEFAULTS});
    setSilenceReview(entry.silenceReview);
    setSkipSilenceCuts(entry.skipSilenceCuts === true);
    setProposals([]); setSelections([]);
    setError("");
    setMessage("");
  }

  async function transcribeOriginal(){
    if(!horizontal)return;
    if(script.trim()&&!window.confirm("Substituir o roteiro atual pela transcrição do vídeo original?"))return;
    setTranscribingOriginal(true);setError("");setMessage("Whisper está transcrevendo a gravação original. Aguarde...");
    try{
      const response=await fetch("http://127.0.0.1:4789/transcribe-original",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({intentionId})
      });
      const result:{ok?:boolean;script?:string;cues?:SubtitleCue[];error?:string}=await response.json();
      if(!response.ok||!result.ok||!result.script||!result.cues?.length)throw Error(result.error||"Não foi possível transcrever o vídeo.");
      setScript(result.script);setOriginalTranscriptCues(result.cues);
      setMessage("Transcrição concluída: "+result.cues.length+" trechos com tempos preservados. Revise o roteiro e salve a produção antes de renderizar.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Falha ao transcrever o vídeo.");setMessage("");}
    finally{setTranscribingOriginal(false);}
  }

  async function reviewCuts() {
    if (!script.trim() || !customCuts.trim()) { setError("Informe o roteiro e os cortes."); return; }
    setGenerating(true); setError(""); setProposals([]); setSelections([]); setMessage("Analisando falas com Whisper...");
    try {
      const response = await fetch("http://127.0.0.1:4789/review-cuts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intentionId, script, customCuts })
      });
      const result: { ok?: boolean; error?: string; proposals?: CutProposal[] } = await response.json();
      if (!response.ok || !result.ok || !result.proposals) throw new Error(result.error || "Falha na análise.");
      setProposals(result.proposals);
      setMessage("Confira cada trecho e marque sua aprovação.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível analisar os cortes.");
      setMessage("");
    } finally { setGenerating(false); }
  }

  async function clearRenderCache() {
    if (!window.confirm("Apagar o cache e os intermediários 01 e 02 desta produção? O vídeo original, as revisões, os B-rolls e os vídeos finais serão mantidos.")) return;
    setGenerating(true);setTimings(null);setMessage("");setError("");
    try {
      const response = await fetch("http://127.0.0.1:4789/clear-render-cache", {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({intentionId})
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw Error(result.error || "Não foi possível limpar o cache.");
      setMessage("Cache de renderização limpo. Revisões e vídeos finais preservados.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao limpar o cache.");
    } finally { setGenerating(false); }
  }

  async function requestReviewedRender(imported:boolean,payload:object){
    const url="http://127.0.0.1:4789"+(imported?"/render-imported-subtitles":"/render-subtitles");
    const send=(body:object)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const response=await send(payload);
    if(imported&&response.status===409){
      const conflict=await response.clone().json();
      if(conflict.confirmCueTiming){
        if(!window.confirm(conflict.error+" Renderizar com as legendas e tempos atuais?"))throw Error("Renderização cancelada. A revisão foi mantida.");
        return send({...payload,confirmCueTiming:true});
      }
    }
    return response;
  }

  async function generateVideo(reviewSubtitles = false, forceRender = false) {
    if (!reviewSubtitles && subtitleCues.length) return renderReviewedSubtitles(forceRender);
    const importedCues = !reviewSubtitles ? importedSubtitleReview ?? productions.find(item=>item.id===selectedId)?.correctedSubtitles : undefined;
    if(importedCues?.length){
      if(importedCues.some(cue=>!cue.text.trim())){setError("Há legendas importadas vazias. Revise o JSON antes de gerar.");return;}
      setGenerating(true);setTimings(null);setError("");setMessage("Renderizando diretamente com as legendas revisadas do JSON, sem Whisper...");
      try{
        const response=await requestReviewedRender(true,{forceRender,intentionId,script,cues:importedCues,customCuts,usagePattern,usagePatternStart,usagePatternDuration,visualEffects,transitionClips,zoomClips,imageOverlays,textOverlays,questionBoxes,...safeAreaForRender,timelineCuts,finalManualCuts,edgeFades,finalMarks,silenceSettings,silenceReview,skipSilenceCuts});
        const result:{youtube?:{file?:string}} & {ok?:boolean;file?:string;note?:string;error?:string;summary?:string;timings?:{stages:{label:string;duration:string}[];total:string;renderTotal?:string;analysisTotal?:string|null}}=await response.json();
        if(!response.ok||!result.ok)throw new Error(result.error||"Falha na renderização com legendas importadas.");
        if(result.youtube?.file)editingTake.recordEdit();
        setTimings(result.timings??null);
        setMessage("Vídeo gerado: "+result.file+". "+(result.summary??result.note??""));
      }catch(cause){setError(cause instanceof Error?cause.message:"Falha na renderização com legendas importadas.");setMessage("");}
      finally{setGenerating(false);}
      return;
    }
    if (!script.trim()) { setError("Cole o roteiro da Pílula."); return; }
    
    if (usagePattern.trim() && (parseMinutesSeconds(usagePatternStartText) === null || !Number.isFinite(usagePatternStart) || usagePatternStart < 0 || !Number.isFinite(usagePatternDuration) || usagePatternDuration <= 0)) { setError("Informe início e duração válidos para o padrão de uso."); return; }
    if (!validateImages()) return;
    if(!validSilenceSettings(silenceSettings)){setError("Parâmetros de silêncio inválidos.");return;}
    if(timelineCuts.some(c=>!Number.isFinite(c.startSeconds)||!Number.isFinite(c.endSeconds)||c.startSeconds<0||c.endSeconds<=c.startSeconds)){setError("Confira início e fim dos cortes na linha do tempo.");return;}
    const ordered=[...timelineCuts].sort((a,b)=>a.startSeconds-b.startSeconds);
    if(ordered.some((c,i)=>i>0&&c.startSeconds<ordered[i-1].endSeconds)){setError("Os cortes não podem se sobrepor.");return;}
    setGenerating(true); setTimings(null); setError(""); setMessage(reviewSubtitles ? "Preparando cortes e transcrição para revisão..." : "Gerando vídeo no computador local...");
    try {
      const response = await fetch("http://127.0.0.1:4789/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceRender, intentionId, script, customCuts:selections.length?customCuts:"", selections, usagePattern, usagePatternStart, usagePatternDuration, visualEffects,transitionClips,zoomClips,imageOverlays, textOverlays,questionBoxes, ...safeAreaForRender, timelineCuts, finalManualCuts, edgeFades, finalMarks, silenceSettings, reviewSubtitles,silenceReview,skipSilenceCuts })
      });
      const result:{youtube?:{file?:string}} &  { ok?: boolean; review?: boolean; cues?: SubtitleCue[]; previewUrl?: string; error?: string; file?: string; note?: string; summary?:string;timings?: {stages:{label:string;duration:string}[];total:string;renderTotal?:string;analysisTotal?:string|null} } = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Falha na renderização.");
      if(!reviewSubtitles&&!result.review&&result.youtube?.file)editingTake.recordEdit();
      if(result.review&&result.cues&&result.previewUrl){
        const saved=productions.find(item=>item.id===selectedId)?.correctedSubtitles;
        const compatible=!!saved&&saved.length===result.cues.length&&saved.every((cue,i)=>Math.abs(cue.start-result.cues![i].start)<0.15&&Math.abs(cue.end-result.cues![i].end)<0.15);
        setEditingImportedSubtitles(false);
        resetSubtitleHistory();setSubtitleCues(compatible?saved!:result.cues);
        setSubtitlePreview("http://127.0.0.1:4789"+result.previewUrl);
        setMessage(compatible?"Transcrição pronta. Correções importadas recuperadas; confira e renderize.":"Transcrição pronta. Corrija as legendas e clique em Renderizar com correções."+(saved?" As legendas salvas não coincidem com os timestamps atuais e não foram aplicadas automaticamente.":""));
      }else{
        resetSubtitleHistory();setSubtitleCues([]);setSubtitlePreview("");
        setTimings(result.timings ?? null);
        setMessage("Vídeo gerado: " + result.file + ". " + (result.summary ?? result.note ?? ""));
      }
    } catch (cause) {
      setError(cause instanceof TypeError
        ? "Serviço local indisponível. Execute npm run studio na raiz do BEJ e abra o BEJ em localhost:5173."
        : cause instanceof Error ? cause.message : "Não foi possível gerar o vídeo.");
      setMessage("");
    } finally { setGenerating(false); }
  }

  function persistCorrectedSubtitles(cues: SubtitleCue[]) {
    const entry=productions.find(item=>item.id===selectedId);
    if(!entry)return;
    const updated={...entry,correctedSubtitles:cues.map(cue=>({...cue})),updatedAt:new Date().toISOString(),revision:(entry.revision??1)+1};
    setProductions(writeProduction(entry,updated));
  }

  async function saveSubtitleDraft(){
    if(!subtitleCues.length||subtitleCues.some(cue=>!cue.text.trim()))return;
    setGenerating(true);setError("");
    try{
      if(editingImportedSubtitles){
        persistCorrectedSubtitles(subtitleCues);
        setImportedSubtitleReview(subtitleCues.map(cue=>({...cue})));
        setMessage(selectedId?"Legendas importadas salvas no navegador. Exporte o JSON atualizado para backup.":"Legendas atualizadas. Salve a produção ou exporte o JSON para guardar as alterações.");
        return;
      }
      const response=await fetch("http://127.0.0.1:4789/save-subtitles",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({intentionId,cues:subtitleCues,timelineCuts})
      });
      const result:{ok?:boolean;error?:string}=await response.json();
      if(!response.ok||!result.ok)throw new Error(result.error||"Falha ao salvar legendas.");
      persistCorrectedSubtitles(subtitleCues);
      setImportedSubtitleReview(subtitleCues.map(cue=>({...cue})));
      setSavedSubtitlesAvailable(true);
      setMessage("Correções salvas no Studio. Exporte o JSON para fazer backup.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível salvar as legendas.");}
    finally{setGenerating(false);}
  }

  async function renderReviewedSubtitles(forceRender = false){
    if(!subtitleCues.length)return;
    setGenerating(true);setTimings(null);setError("");setMessage("Renderizando com as legendas revisadas (sem repetir Whisper)...");
    try{
      const response=await requestReviewedRender(editingImportedSubtitles,{forceRender,intentionId,script,cues:subtitleCues,customCuts,usagePattern,usagePatternStart,usagePatternDuration,visualEffects,transitionClips,zoomClips,imageOverlays,textOverlays,questionBoxes,...safeAreaForRender,timelineCuts,finalManualCuts,edgeFades,finalMarks,silenceSettings,silenceReview,skipSilenceCuts});
      const result:{youtube?:{file?:string}} & {ok?:boolean;file?:string;error?:string;corrections?:string;summary?:string;timings?:{stages:{label:string;duration:string}[];total:string;renderTotal?:string;analysisTotal?:string|null}}=await response.json();
      if(!response.ok||!result.ok)throw new Error(result.error||"Falha na renderização.");
      if(result.youtube?.file)editingTake.recordEdit();
      try{persistCorrectedSubtitles(subtitleCues);}catch(error){
        setError(error instanceof Error?error.message:"Não foi possível atualizar as legendas no navegador.");
      }
      resetSubtitleHistory();setSubtitleCues([]);setSubtitlePreview("");setEditingImportedSubtitles(false);
      setImportedSubtitleReview(subtitleCues.map(cue=>({...cue})));
      setTimings(result.timings ?? null);
      setMessage("Vídeo gerado: "+result.file+(result.corrections?". Correções salvas em "+result.corrections+".":". Legendas importadas reutilizadas sem Whisper.")+" "+(result.summary??""));
    }catch(cause){setError(cause instanceof Error?cause.message:"Falha ao renderizar legendas revisadas.");}
    finally{setGenerating(false);}
  }

  function printExactScript() {
    if (!script.trim()) { setError("Cole o roteiro antes de imprimir."); return; }
    const printWindow = window.open("", "_blank");
    if (!printWindow) { setError("O navegador bloqueou a janela de impressão. Permita pop-ups para este site."); return; }
    const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Roteiro exato — ${escapeHtml(title)}</title><style>@page{size:A4;margin:20mm}body{font-family:Arial,sans-serif;color:#111}h1{font-size:16pt;margin:0 0 16pt}pre{font-family:inherit;font-size:12pt;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}</style></head><body><h1>${escapeHtml(title)}</h1><pre>${escapeHtml(script)}</pre></body></html>`);
    printWindow.document.close();
    // afterprint fires both when printing completes and when the dialog is cancelled.
    // Close only the temporary print tab; never close the BEJ application tab.
    printWindow.addEventListener("afterprint", () => printWindow.close(), { once: true });
    printWindow.focus();
    printWindow.print();
    setError("");
  }

  async function pasteScript() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) { setError("A área de transferência está vazia."); return; }
      setScript(value);
      setProposals([]); setSelections([]);
      setMessage("Roteiro colado. Salve a produção para conservar as alterações.");
      setError("");
    } catch { setError("Não foi possível acessar a área de transferência. Use Ctrl+V ou Cmd+V."); }
  }

  async function copyPrompt() {
    if (!script.trim()) { setError("Cole o roteiro antes de gerar o prompt."); return; }
    try {
      await navigator.clipboard.writeText(buildVideoEditingPrompt({ title, script }));
      setMessage("Prompt copiado. Anexe também o vídeo original no ambiente de edição.");
      setError("");
    } catch { setError("Não foi possível copiar o prompt."); }
  }

  function exportJson() {
    let validCuts: typeof timelineCuts;
    try{validCuts=normalizeTimelineCuts(timelineCuts);}catch(e){setError(e instanceof Error?e.message:"Cortes inválidos.");return false;}
    if (!validateImages()) return false;
    if (!title.trim() || !script.trim()) { setError("Informe o título e o roteiro antes de exportar."); return false; }
    if (usagePattern.trim() && parseMinutesSeconds(usagePatternStartText) === null) { setError("Corrija o início do padrão de uso antes de exportar."); return false; }
    const entry = productions.find(value => value.id === selectedId);
    const correctedSubtitles=editorOpen==="original"&&!editingImportedSubtitles&&importedSubtitleReview
      ?importedSubtitleReview:subtitleCues.length?subtitleCues:importedSubtitleReview??entry?.correctedSubtitles;
    const data={
      ...entry,...identity(entry),intentionId,title:title.trim(),script,customCuts,usagePattern,usagePatternStart,
      usagePatternLocked,usagePatternDuration,visualEffects,transitionClips,zoomClips,imageOverlays,textOverlays,questionBoxes,subtitleSafeArea:horizontal?undefined:subtitleSafeArea,
      timelineCuts:validCuts,finalManualCuts,edgeFades,finalMarks,silenceSettings,silenceReview,skipSilenceCuts,correctedSubtitles
    };
    if(!entry||Object.entries(data).some(([key,value])=>JSON.stringify(value)!==JSON.stringify(entry[key as keyof Production]))){
      data.updatedAt=new Date().toISOString();
      data.revision=(entry?.revision??0)+1;
    }
    try {
    const portable = toVideoProject({ ...data, ...safeAreaForRender, timelineCuts: validCuts, finalManualCuts, correctedSubtitles, schemaVersion: 1, output: { aspectRatio: horizontal ? "16:9" : "9:16", format: "mp4" } });
    downloadProduction(portable,intentionId+".json");
    setError("");
    setTimelineCuts(validCuts);
    setMessage("Configuração JSON exportada. Guarde o arquivo na pasta da intenção.");
    return true;
    } catch (cause) {
      setError(cause instanceof Error ? "Falha ao exportar JSON: " + cause.message : "Falha ao exportar JSON.");
      return false;
    }
  }

  async function importProject(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error("Projeto JSON excede 1 MB.");
      const incoming = toVideoProject(JSON.parse(await file.text()));
      if (incoming.intentionId !== intentionId) throw new Error("Projeto pertence a outra intenção.");
      const existing = productions.find(item => item.id === incoming.id);
      if(existing&&existing.intentionId!==intentionId)throw Error("Este ID pertence a outra intenção.");
      if (existing && (existing.revision ?? 1) > incoming.revision) {
        if (!window.confirm("A versão local tem uma revisão mais recente que o JSON importado. Se continuar, a versão local será substituída e as alterações que não estiverem no JSON poderão ser perdidas. Recomendamos cancelar e exportar um backup primeiro. Deseja substituir mesmo assim?")) return;
      } else if (existing && existing.updatedAt !== incoming.updatedAt &&
          !window.confirm("Já existe uma versão desta produção neste dispositivo. Substituir pelo JSON importado? Exporte um backup da versão local antes, se necessário.")) return;
      setProductions(writeProduction(existing,incoming));
      setSelectedId(incoming.id);
      setTitle(incoming.title);
      setScript(incoming.script);
      setCustomCuts(incoming.customCuts ?? "");
      setUsagePatternLocked(!!incoming.usagePatternLocked);
      setUsagePattern(incoming.usagePattern ?? "");
      setUsagePatternStart(incoming.usagePatternStart ?? 0);
      setUsagePatternStartText(formatMinutesSeconds(incoming.usagePatternStart ?? 0));
      setUsagePatternDuration(incoming.usagePatternDuration ?? 5);
      setVisualEffects(incoming.visualEffects??[]);setTransitionClips(incoming.transitionClips??[]);setZoomClips(incoming.zoomClips??[]);loadBrolls(incoming.imageOverlays ?? []);
      setTextOverlays(incoming.textOverlays ?? []);setQuestionBoxes(incoming.questionBoxes??[]);
    setSubtitleSafeArea(incoming.subtitleSafeArea ?? {preset:"legacy",bottomPercent:13});
      setTimelineCuts(incoming.timelineCuts ?? []);
      setEdgeFades(incoming.edgeFades);setFinalMarks(incoming.finalMarks);setFinalManualCuts(incoming.finalManualCuts ?? []);
      resetSubtitleHistory();setSubtitleCues([]);setSubtitlePreview("");setEditingImportedSubtitles(false);
      setImportedSubtitleReview(incoming.correctedSubtitles?.length ? incoming.correctedSubtitles.map(cue=>({...cue})) : null);
    setSilenceSettings(incoming.silenceSettings ?? {...LEGACY_SILENCE_DEFAULTS});
    setSilenceReview(incoming.silenceReview);
    setSkipSilenceCuts(incoming.skipSilenceCuts === true);
      setProposals([]); setSelections([]);
      setMessage("Configuração importada. Cortes duplicados foram consolidados automaticamente, quando existentes. Confira as imagens locais e, se houver cortes personalizados, analise e aprove novamente antes de gerar o vídeo.");
      setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao importar projeto."); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose} style={{ zIndex: 1100 }}>
      <article className="detail-panel" role="dialog" aria-modal="true" aria-label="Preparar vídeo" onMouseDown={event => event.stopPropagation()} style={{ maxWidth: "760px" }}>
        <button type="button" className="close-button" onClick={onClose} aria-label="Fechar">×</button>
        <h2>🎬 {horizontal ? "BEJ Video Studio — 16:9" : "Preparar vídeo"}</h2>
        <ClipCutter project={intentionId} onSaved={()=>{
          setOnlyUsedMedia(false);
          void refreshImages();
        }}/>
                <style>{`
          .bej-studio-fold {border:1px solid #64748b;border-radius:8px;margin:0.85rem 0;overflow:hidden}
          .bej-studio-fold > summary {display:flex;align-items:center;justify-content:space-between;gap:0.75rem;padding:0.85rem 1rem;cursor:pointer;font-weight:700;list-style:none}
          .bej-studio-fold > summary::-webkit-details-marker {display:none}
          .bej-studio-fold > summary .bej-chevron {width:20px;height:20px;flex-shrink:0;transition:transform .15s ease}
          .bej-studio-fold[open] > summary .bej-chevron {transform:rotate(180deg)}
          .bej-studio-fold > section {margin:0!important;border:0!important;border-top:1px solid #64748b!important;border-radius:0!important}
          .bej-studio-phrase {border-top:1px solid #777;margin-top:1rem}
          .bej-studio-phrase > summary {display:flex;justify-content:space-between;align-items:center;gap:0.5rem;padding:0.75rem 0;cursor:pointer;list-style:none}
          .bej-studio-phrase > summary::-webkit-details-marker {display:none}
          .bej-studio-phrase > summary .bej-chevron {width:18px;height:18px;transition:transform .15s ease}
          .bej-studio-phrase[open] > summary .bej-chevron {transform:rotate(180deg)}
        `}</style>
<details className="bej-studio-fold"><summary><span>🛡️ Diagnóstico do ambiente</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Diagnóstico do ambiente" style={{border:"1px solid #888",borderRadius:"8px",padding:"0.75rem",marginBottom:"1rem"}}>
          <div style={{display:"flex",alignItems:"center",gap:"0.5rem",flexWrap:"wrap"}}>
            <button type="button" className="secondary-button" aria-expanded={environmentOpen} onClick={()=>setEnvironmentOpen(v=>!v)}>🛡️ Diagnóstico do ambiente {environment?.ok?"✅":environment?"⚠️":""} {environmentOpen?"▴":"▾"}</button>
            <button type="button" className="secondary-button" disabled={environmentLoading} onClick={()=>void checkEnvironment()}>{environmentLoading?"⏳ Verificando...":"🔄 Revalidar ambiente"}</button>
          </div>
          {environmentOpen&&<>
            {environmentError&&<p role="alert">{environmentError}</p>}
            {environment?.checks.map(item=><p key={item.key} style={{margin:"0.4rem 0",overflowWrap:"anywhere"}}>{item.status==="ok"?"✅":item.status==="warning"?"⚠️":"❌"} {item.message}</p>)}
            {environment&&!environment.ok&&<p role="alert"><strong>Corrija os itens ❌ antes de processar o vídeo.</strong></p>}
            {environment?.ok&&<p>Ambiente pronto. Alertas ⚠️ permitem continuar, mas merecem atenção.</p>}
          </>}
        </section></details>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
          <span style={{ fontWeight: 600 }}>{horizontal ? "ID da produção:" : "ID da intenção:"}</span>
          <code style={{ overflowWrap: "anywhere", minWidth: 0, flex: "1 1 160px" }}>{intentionId}</code>
          <button type="button" className="secondary-button" aria-label={intentionIdCopied ? "ID copiado" : "Copiar ID da intenção"} title={intentionIdCopied ? "Copiado!" : "Copiar ID da intenção"} onClick={() => void copyIntentionId()} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "40px", height: "40px", padding: "8px", flexShrink: 0 }}>
            {intentionIdCopied ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></svg>
            )}
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
          <button type="button" className="secondary-button" disabled={generating||transcribingOriginal}
            onClick={()=>setEditorOpen("original")}>Abrir editor visual (experimental)</button>
          {editorOpen==="original"&&<FinalCutEditor original recoverCaptions={recoverCaptions} transcript={originalTranscriptCues} onSettings={setSilenceSettings} onSkipSilences={setSkipSilenceCuts} onEdges={setEdgeFades} onMarks={setFinalMarks} intentionId={intentionId} onSilences={setSilenceReview} onArea={setSubtitleSafeArea} onImages={(images,clips,transitions,effects)=>{setVisualEffects(effects);updateEditorImages(images);setZoomClips(clips);setTransitionClips(transitions);}} onJson={exportJson}
            onReview={patch=>{
              if(patch.usagePattern!==undefined)setUsagePattern(patch.usagePattern);
              if(patch.usagePatternLocked!==undefined)setUsagePatternLocked(patch.usagePatternLocked);
              if(patch.usagePatternStart!==undefined){
                setUsagePatternStart(patch.usagePatternStart);
                setUsagePatternStartText(formatMinutesSeconds(patch.usagePatternStart));
              }
              if(patch.usagePatternDuration!==undefined)setUsagePatternDuration(patch.usagePatternDuration);
              if(patch.correctedSubtitles){
                if(!editingImportedSubtitles)resetSubtitleHistory();
                setEditingImportedSubtitles(true);
                setSubtitleCues(patch.correctedSubtitles);
                setImportedSubtitleReview(patch.correctedSubtitles);
              }
              if(patch.timelineCuts)setTimelineCuts(patch.timelineCuts);
              if(patch.textOverlays)setTextOverlays(patch.textOverlays);
              if(patch.questionBoxes)setQuestionBoxes(patch.questionBoxes);
              if(patch.imageOverlays)updateEditorImages(patch.imageOverlays);
            }}
            project={{title,script,subtitleSafeArea,visualEffects,transitionClips,zoomClips,imageOverlays,textOverlays,questionBoxes,usagePatternLocked,usagePattern,usagePatternStart,usagePatternDuration,
              correctedSubtitles:recoverCaptions?[]:visualCues,
              edgeFades,finalMarks,timelineCuts,finalManualCuts,customCuts,silenceSettings,silenceReview,skipSilenceCuts,
              cuts:relevant.find(item=>item.id===selectedId)?.cuts,
              approved:proposals.flatMap(proposal=>{
                const choice=selections.find(item=>item.id===proposal.id&&item.approved);
                const candidate=proposal.candidates.find(item=>item.id===choice?.candidateId);
                return candidate?[{...candidate,phrase:proposal.phrase}]:[];
              })}}
            onClose={()=>setEditorOpen(undefined)}/>}
          <strong>Configuração do vídeo</strong>
          <button type="button" className="secondary-button" title="Exportar configuração JSON" aria-label="Exportar configuração JSON" disabled={generating} onClick={exportJson} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "40px", height: "40px", padding: "8px" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4m-4 4 4-4 4 4" /><path d="M5 17v3h14v-3" /></svg>
          </button>
          <button type="button" className="secondary-button" title="Importar configuração JSON" aria-label="Importar configuração JSON" disabled={generating} onClick={() => document.getElementById("bej-video-import-file")?.click()} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "40px", height: "40px", padding: "8px" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4" /><path d="M5 17v3h14v-3" /></svg>
          </button>
          <input id="bej-video-import-file" type="file" accept=".json,application/json" aria-label="Selecionar arquivo de configuração JSON" style={{ display: "none" }} onChange={event => { void importProject(event.target.files?.[0]); event.target.value = ""; }} />
          <span style={{ fontSize: "0.85rem" }}>Exportar / importar JSON</span>
        </div>
        <details className="bej-studio-fold">
          <summary><span>Gerenciar produções · {productions.length} · {sizes.total}</span></summary>
          <section style={{padding:"0.8rem"}}>
            <p>Produções de todas as intenções neste navegador. Tamanhos estimados dos dados locais, sem os arquivos de mídia.</p>
            <div style={{maxHeight:"22rem",overflowY:"auto"}}>
              {sizes.rows.map(({item,size})=><div key={item.id} style={{padding:"0.7rem 0",borderTop:"1px solid #64748b",overflowWrap:"anywhere"}}>
                <strong>{item.title}</strong> {item.id===selectedId&&" · Em edição"}<br/>
                <small>{new Date(item.updatedAt).toLocaleString("pt-BR")} · Rev. {item.revision??1} · {item.correctedSubtitles?.length??0} legendas · {size}</small><br/>
                <small>ID {item.id}</small>
                <div style={{display:"flex",gap:"0.5rem",marginTop:"0.4rem"}}>
                  <button type="button" className="secondary-button" onClick={()=>downloadProduction({...item,schemaVersion:1,output:{aspectRatio:item.intentionId.startsWith("video-")?"16:9":"9:16",format:"mp4"}},item.intentionId+"-"+item.id+".json")}>Baixar JSON salvo</button>
                  <button type="button" className="secondary-button" disabled={generating||item.id===selectedId} onClick={()=>removeProduction(item)}>Excluir versão</button>
                </div>
              </div>)}
            </div>
          </section>
        </details>
        <details className="bej-studio-fold"><summary><span>📋 Produção, roteiro e padrão de uso</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Produção, roteiro e padrão de uso" style={{padding:"1rem"}}>
        <p>{horizontal ? "Cole o roteiro do vídeo horizontal ou gere um roteiro a partir da gravação com Whisper." : "Cole a Pílula de Inglês e gere o vídeo usando a gravação na pasta da intenção."}</p>
        <label htmlFor="bej-video-existing">{horizontal ? "Produções deste vídeo" : "Produções desta intenção"}</label>
        <select id="bej-video-existing" value={selectedId} onChange={event => {
          if (!event.target.value) { draftIdentity.current=null; resetSubtitleHistory();setSubtitleCues([]);setSubtitlePreview("");setEditingImportedSubtitles(false);setImportedSubtitleReview(null);setSelectedId(""); setTitle(initialTitle); setScript(""); setSilenceSettings({...(horizontal ? HORIZONTAL_SILENCE_DEFAULTS : NEW_SILENCE_DEFAULTS)}); setSkipSilenceCuts(false);setSilenceReview(undefined); setCustomCuts(""); setUsagePatternLocked(false); setUsagePattern(""); setUsagePatternStart(0); setUsagePatternStartText("00:00"); setUsagePatternDuration(5); setVisualEffects([]);setTransitionClips([]);setZoomClips([]);loadBrolls([]); setTextOverlays([]);setQuestionBoxes([]); setSubtitleSafeArea({preset:"universal",bottomPercent:25}); setTimelineCuts([]); setEdgeFades(undefined);setFinalMarks(undefined);setFinalManualCuts([]);setProposals([]); setSelections([]); setMessage(""); }
          else choose(event.target.value);
        }} style={{ display: "block", width: "100%", marginBottom: "1rem" }}>
          <option value="">Nova produção</option>
          {relevant.map(entry => <option key={entry.id} value={entry.id}>{entry.title} — {new Date(entry.updatedAt).toLocaleString("pt-BR")}</option>)}
        </select>
        <label htmlFor="bej-video-title">Nome da produção</label>
        <input id="bej-video-title" value={title} onChange={event => setTitle(event.target.value)} style={{ display: "block", width: "100%", marginBottom: "1rem" }}/>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <label htmlFor="bej-video-script">{horizontal ? "Roteiro do vídeo (manual ou transcrito)" : "Roteiro exato do teleprompter"}</label>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <button type="button" className="secondary-button" title="Imprimir roteiro exato" aria-label="Imprimir roteiro exato" onClick={printExactScript} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "40px", height: "40px", padding: "8px" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9V3h12v6" /><rect x="6" y="14" width="12" height="7" rx="1" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M18 12h.01" /></svg>
            </button>
            <button type="button" className="secondary-button" onClick={() => void pasteScript()}>📋 Colar</button>
          </div>
        </div>
        {horizontal&&<div style={{marginBottom:"0.75rem"}}><button type="button" className="secondary-button" disabled={transcribingOriginal||generating} onClick={()=>void transcribeOriginal()}>{transcribingOriginal?"⏳ Transcrevendo com Whisper...":"🎙️ Transcrever vídeo original com Whisper"}</button><p style={{fontSize:"0.85rem"}}>Opcional: use quando gravar sem teleprompter. O roteiro poderá ser editado; a transcrição original com timestamps fica preservada na pasta work/.</p>{originalTranscriptCues.length>0&&<p>Trechos reconhecidos: {originalTranscriptCues.length}.</p>}</div>}
        <textarea id="bej-video-script" value={script} onChange={event => { setScript(event.target.value); setProposals([]); setSelections([]); setMessage(""); }} rows={13} placeholder="Cole aqui o texto copiado da Pílula YouTube. Você poderá substituí-lo depois da gravação." style={{ display: "block", width: "100%", marginBottom: "1rem" }}/>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
          <label htmlFor="bej-video-pattern">🧩 Padrão de uso (opcional)</label>
          <button type="button" className="secondary-button" disabled={!intentionPattern?.trim() || generating} title={intentionPattern?.trim() ? "Importar padrão desta intenção" : "Esta intenção não possui padrão cadastrado"} onClick={() => setUsagePattern(intentionPattern?.trim() ?? "")}>📥 Importar padrão</button>
        </div>
        <textarea id="bej-video-pattern" rows={2} maxLength={300} value={usagePattern} onChange={event => setUsagePattern(event.target.value)} placeholder="back in the day / back then + clause" style={{ display: "block", width: "100%", marginBottom: "0.5rem" }}/>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginBottom: "1rem" }}>
          <label>Início (minuto:segundo do vídeo editado) <input type="text" inputMode="numeric" placeholder="01:25" disabled={usagePatternLocked} value={usagePatternStartText} onChange={event => { const value = event.target.value; setUsagePatternStartText(value); const parsed = parseMinutesSeconds(value); if (parsed !== null) setUsagePatternStart(parsed); }} style={{ display: "block", width: "9rem" }}/></label>
          <label>Duração (segundos) <input type="number" min={0.01} max={120} step={0.001} disabled={usagePatternLocked} value={usagePatternDuration} onChange={event => setUsagePatternDuration(Number(event.target.value))} style={{ display: "block", width: "9rem" }}/></label>
        </div>
        <p>O padrão usa os tempos da gravação original e acompanha os cortes do vídeo. Não altera as legendas inferiores.</p>
        </section></details>
{!horizontal && <details className="bej-studio-fold"><summary><span>📱 Área segura das legendas</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Área segura das legendas 9:16" style={{border:"1px solid #888",borderRadius:"8px",padding:"1rem",margin:"1rem 0"}}>
<h3>📱 Área segura das legendas · Shorts / TikTok / Reels</h3>
<p>Reserve espaço para os controles das plataformas. As guias são apenas visuais e não aparecem no MP4. Projetos antigos preservam a posição original.</p>
<div style={{display:"flex",gap:"1rem",flexWrap:"wrap",alignItems:"center"}}>
<label>Preset <select value={subtitleSafeArea.preset} onChange={event=>{const preset=event.target.value as SubtitleSafeArea["preset"];const margins={legacy:13,universal:25,youtube:25,tiktok:30,instagram:20,custom:subtitleSafeArea.bottomPercent};setSubtitleSafeArea({preset,bottomPercent:margins[preset]});}} style={{display:"block"}}>
<option value="universal">Universal (recomendado)</option><option value="youtube">YouTube Shorts</option><option value="tiktok">TikTok</option><option value="instagram">Instagram Reels</option><option value="legacy">Original (sem ajuste)</option><option value="custom">Personalizado</option></select></label>
<CaptionMargins area={subtitleSafeArea} change={setSubtitleSafeArea}/>
<label><input type="checkbox" checked={showSafeAreaGuide} onChange={event=>setShowSafeAreaGuide(event.target.checked)}/> Mostrar guias</label></div>
<div role="img" aria-label="Simulação da área segura vertical 9:16" style={{width:"162px",height:"288px",position:"relative",background:"#182B3C",borderRadius:"9px",overflow:"hidden",marginTop:"0.75rem",border:"2px solid #8899aa"}}>
<div style={{position:"absolute",inset:0,display:"grid",placeItems:"center",color:"#cbd5e1",fontSize:"12px"}}>Vídeo 9:16</div>
{showSafeAreaGuide&&subtitleSafeArea.preset!=="legacy"&&<div style={{position:"absolute",top:(subtitleSafeArea.topPercent??10)+"%",left:(subtitleSafeArea.leftPercent??5)+"%",right:(subtitleSafeArea.rightPercent??20)+"%",bottom:subtitleSafeArea.bottomPercent+"%",border:"1px dashed #67ffdc",boxShadow:"0 0 0 400px #e1464659"}}/>}
<div style={{position:"absolute",bottom:(subtitleSafeArea.bottomPercent+2)+"%",left:(subtitleSafeArea.leftPercent??5)+"%",right:(subtitleSafeArea.rightPercent??20)+"%",textAlign:"center",color:"white",fontWeight:700,fontSize:"11px",textShadow:"0 1px 3px black"}}>Legenda de exemplo</div></div>
<small>Medidas aproximadas e ajustáveis. A margem afeta legendas renderizadas, não cortes nem áudio.</small></section></details>}
        <QuestionBoxEditor items={questionBoxes} onChange={setQuestionBoxes} horizontal={horizontal}/>
        <details className="bej-studio-fold"><summary><span>📝 Frases sobrepostas</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Frases sobrepostas" style={{margin:"1rem 0",padding:"1rem",border:"1px solid #888",borderRadius:"8px"}}>
          <h3>📝 Frases sobrepostas · {horizontal ? "16:9" : "9:16"}</h3>
          <p>Todas as frases usam o tempo da gravação original. Os cortes também removem as partes das frases nesses intervalos. Alterar o início manualmente desfaz a associação.</p>
          <button type="button" className="secondary-button" disabled={textOverlays.length>=50} onClick={()=>setTextOverlays(v=>[...v,{text:"ON TOP OF THAT...",startSeconds:0,endSeconds:3.5,xPercent:50,yPercent:50,backgroundColor:"#C90019",textColor:"#FFFFFF",fontSize:60,fadeMs:0}])}>+ Adicionar frase</button>
          {textOverlays.length>0&&<div style={{marginTop:"1rem",padding:"0.75rem",border:"1px solid #64748b",borderRadius:"8px"}}>
            <strong>Prévia geral · {textOverlays.length} frase(s)</strong>
            <div style={{display:"flex",gap:"0.5rem",alignItems:"center",flexWrap:"wrap",marginTop:"0.75rem"}}>
              <button type="button" className="secondary-button" aria-pressed={overlayPreviewMode==="composition"} onClick={()=>setOverlayPreviewMode("composition")}>Composição</button>
              <button type="button" className="secondary-button" aria-pressed={overlayPreviewMode==="temporal"} onClick={()=>setOverlayPreviewMode("temporal")}>Temporal</button>
              {overlayPreviewMode==="temporal"&&<label style={{display:"flex",alignItems:"center",gap:"0.5rem",flexWrap:"wrap"}}>Tempo
                <input type="range" min={0} max={Math.max(1,...textOverlays.map(item=>item.endSeconds))} step={0.1} value={Math.min(overlayPreviewSeconds,Math.max(1,...textOverlays.map(item=>item.endSeconds)))} onChange={event=>setOverlayPreviewSeconds(Number(event.target.value))}/>
                <span>{formatOverlayTime(overlayPreviewSeconds)}</span>
              </label>}
            </div>
            <div style={{position:"relative",marginTop:"0.75rem",background:"#172338",borderRadius:"8px",width:"100%",maxWidth:horizontal?"420px":"240px",aspectRatio:horizontal?"16/9":"9/16",padding:"10%"}}>
              <div style={{position:"relative",width:"100%",height:"100%",border:"1px dashed #88aaff",overflow:"hidden"}}>
                {textOverlays.map((item,index)=>{
                  if(overlayPreviewMode==="temporal"&&(overlayPreviewSeconds<item.startSeconds||overlayPreviewSeconds>=item.endSeconds))return null;
                  const font=overlayFontSize(item.text,item.fontSize,horizontal);
                  return <div key={index} title={"Frase "+(index+1)+" · "+formatOverlayTime(item.startSeconds)+" – "+formatOverlayTime(item.endSeconds)}
                    onClick={()=>setSelectedOverlayIndex(index)}
                    style={{position:"absolute",left:item.xPercent+"%",top:item.yPercent+"%",transform:"translate(-50%,-50%)",background:item.backgroundColor,color:item.textColor,fontWeight:800,fontSize:(font/(horizontal?1920:1080)*(horizontal?336:192))+"px",padding:"3px",borderRadius:"4px",textAlign:"center",whiteSpace:"pre",lineHeight:1.35,maxWidth:"100%",outline:selectedOverlayIndex===index?"2px solid #facc15":undefined,cursor:"pointer",zIndex:selectedOverlayIndex===index?2:1}}>
                    {item.text}
                  </div>;
                })}
              </div>
            </div>
            <small>{overlayPreviewMode==="composition"?"Todas as frases visíveis para conferir posicionamento. Clique em uma frase para destacá-la.":"Somente as frases ativas no instante selecionado."} Prévia esquemática dentro da área protegida.</small>
          </div>}
          {textOverlays.map((item,index)=>{
            const update=(patch:Partial<VideoTextOverlay>)=>setTextOverlays(v=>v.map((x,i)=>i===index?{...x,...patch}:x));
            return <details key={index} className="bej-studio-phrase"><summary><span><strong>Frase {index+1}</strong></span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div style={{paddingBottom:"0.75rem"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"0.5rem",flexWrap:"wrap"}}>
                <strong onClick={()=>setSelectedOverlayIndex(index)} style={{cursor:"pointer",color:selectedOverlayIndex===index?"#facc15":undefined}}>Frase {index+1}</strong>
                <div style={{display:"flex",gap:"0.5rem"}}>
                  <button type="button" className="secondary-button" disabled={textOverlays.length>=50} onClick={()=>setTextOverlays(v=>[...v.slice(0,index+1),{...item},...v.slice(index+1)])}>Duplicar</button>
                  <button type="button" className="secondary-button" onClick={()=>setTextOverlays(v=>v.filter((_,i)=>i!==index))}>Remover</button>
                </div>
              </div>
              <label style={{display:"block",marginTop:"0.5rem"}}>Texto
                <textarea id={"bej-text-overlay-"+index} rows={Math.max(1,item.text.split("\n").length)} style={{width:"100%",display:"block",resize:"vertical"}} maxLength={180} value={item.text} onChange={e=>update({text:e.target.value.replace(/\\r/g,"")})}/>
              </label>
              <button type="button" className="secondary-button" title="Inserir quebra de linha na posição do cursor" aria-label="Inserir quebra de linha" onClick={()=>{
                const field=document.getElementById("bej-text-overlay-"+index) as HTMLTextAreaElement|null;
                if(!field)return;
                const start=field.selectionStart,end=field.selectionEnd;
                if(item.text.length-(end-start)>=180)return;
                update({text:item.text.slice(0,start)+"\n"+item.text.slice(end)});
                requestAnimationFrame(()=>{field.focus();field.setSelectionRange(start+1,start+1);});
              }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/></svg></button>
              <div style={{display:"flex",flexWrap:"wrap",gap:"0.75rem",marginTop:"0.5rem"}}>
                <fieldset disabled={item.timelineLocked} style={{display:"contents"}}>
                <label>Início (HH:MM:SS.ffff)<OverlayTimeInput label="Início da frase" seconds={item.startSeconds} onCommit={startSeconds=>{if(startSeconds!==item.startSeconds)update(movePhrase(item,startSeconds,false));}}/></label>
                <PhraseDurationInput seconds={phraseDuration(item)} onCommit={duration=>update({endSeconds:item.startSeconds+duration})}/>
                </fieldset>
                {item.linkedToCue&&<button type="button" className="secondary-button" onClick={()=>update({linkedToCue:false})}>Desvincular da legenda</button>}
                <label>X (%)<input type="number" min={0} max={100} style={{display:"block",width:"5rem"}} value={item.xPercent} onChange={e=>update({xPercent:Number(e.target.value)})}/></label>
                <label>Y (%)<input type="number" min={0} max={100} style={{display:"block",width:"5rem"}} value={item.yPercent} onChange={e=>update({yPercent:Number(e.target.value)})}/></label>
                <label>Tamanho da fonte<input type="number" min={20} max={100} style={{display:"block",width:"6rem"}} value={item.fontSize} onChange={e=>update({fontSize:Number(e.target.value)})}/></label>
                <label>Fundo<input type="color" style={{display:"block"}} value={item.backgroundColor} onChange={e=>update({backgroundColor:e.target.value})}/></label>
                <label>Texto<input type="color" style={{display:"block"}} value={item.textColor} onChange={e=>update({textColor:e.target.value})}/></label>
                <label>Fade (ms)<input type="number" min={0} max={1500} step={50} style={{display:"block",width:"6rem"}} value={item.fadeMs??0} onChange={e=>update({fadeMs:Number(e.target.value)})}/></label>
              </div>
            </div></details>;
          })}
        </section></details>
        <details className="bej-studio-fold"><summary><span>🎬 B-roll — Imagens e vídeos</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Biblioteca local de imagens" style={{ margin: "1rem 0", padding: "1rem", border: "1px solid #888", borderRadius: "8px" }}>
          <h3>🎬 B-roll: imagens e vídeos da pasta videos/{intentionId}/</h3>
          <p>Prepare no Windows ou no MacBook. Apenas nomes e configurações entram no projeto JSON; os arquivos de mídia não são enviados ao GitHub. Use JPG, PNG, MP4, MOV ou WebM. O Split Screen mantém sua narração e permite escolher a proporção e a posição da mídia.</p>
          <p style={{ overflowWrap: "anywhere" }}><code>videos/{intentionId}/</code></p>
          <button type="button" className="secondary-button" disabled={imagesLoading} onClick={() => void refreshImages()}>{imagesLoading ? "⏳ Lendo..." : "🔄 Listar mídias locais"}</button>
          <div style={{display:"flex",alignItems:"center",gap:"0.55rem",flexWrap:"wrap",marginTop:"0.85rem"}}>
            <button type="button" role="switch" aria-checked={onlyUsedMedia} aria-label="Mostrar somente B-rolls em uso"
              onClick={()=>setOnlyUsedMedia(active=>!active)}
              style={{display:"inline-flex",alignItems:"center",gap:"0.55rem",cursor:"pointer",padding:"0.25rem 0",border:0,background:"transparent",color:"inherit",textAlign:"left"}}>
              <span aria-hidden="true" style={{display:"inline-flex",alignItems:"center",flexShrink:0,width:42,height:24,boxSizing:"border-box",padding:3,borderRadius:16,background:onlyUsedMedia?"#15803d":"#64748b"}}>
                <span style={{width:18,height:18,borderRadius:"50%",background:"white",transform:onlyUsedMedia?"translateX(18px)":"none"}}/>
              </span>
              Mostrar somente B-rolls em uso
            </button>
            <small aria-live="polite">{usedMedia.length}/{localImages.length}</small>
          </div>
          {onlyUsedMedia&&!imagesLoading&&!imageLibraryError&&usedMedia.length===0&&
            <p role="status">{localImages.length?"Nenhuma mídia da lista está em uso. Desligue o filtro para escolher uma.":"Use Listar mídias locais para verificar a pasta da produção."}</p>}
          {imageLibraryError && <p role="alert">{imageLibraryError}</p>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginTop: "1rem" }}>
            {visibleMedia.map(name => <div key={name} style={{ width: "140px", border: "1px solid #888", borderRadius: "8px", padding: "0.5rem" }}>
              {/\.(mp4|mov|webm)$/i.test(name) ? <div style={{height:"100px",display:"grid",placeItems:"center",fontSize:"2rem"}} aria-label="Arquivo de vídeo">🎬</div> : <img src={"http://127.0.0.1:4789/images/" + encodeURIComponent(intentionId) + "/" + encodeURIComponent(name)} alt={name} loading="lazy" style={{ width: "100%", height: "100px", objectFit: "contain" }} />}
              <p style={{ overflowWrap: "anywhere", fontSize: "0.8rem" }}>{linkedMedia.has(name)&&<ClipLinkIcon/>} {name}</p>
              {mediaUseCounts.has(name)&&<div style={{marginBottom:"0.5rem"}}><small style={{display:"inline-block",borderRadius:"6px",padding:"0.18rem 0.4rem",background:"#14532d",color:"#dcfce7"}}>✓ Em uso · {mediaUseCounts.get(name)}×</small></div>}
              <button type="button" className="secondary-button" onClick={() => addOverlay(name)}>+ Usar</button>
               {/\.(png|mp4|mov|webm)$/i.test(name) && <button type="button" className="secondary-button" onClick={() => addOverlay(name, true)} style={{marginTop:"0.4rem"}}>+ Pos(X,Y)</button>}
            </div>)}
          </div>
          {imageOverlays.length>0&&<div style={{display:"flex",alignItems:"center",gap:"0.5rem",marginTop:"1rem"}}>
            <strong style={{flex:1}}>B-rolls configurados ({imageOverlays.length})</strong>
            {[true,false].map(open=>{
              const label=open?"Expandir todos os B-rolls":"Recolher todos os B-rolls";
              return <button key={label} type="button" className="secondary-button" title={label} aria-label={label}
                disabled={brollRows.every(row=>row.open===open)} onClick={()=>expandBrolls(open)}
                style={{display:"inline-flex",padding:"0.45rem"}}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{transform:open?"none":"rotate(180deg)"}}>
                  <path d="m6 5 6 6 6-6m-12 8 6 6 6-6"/>
                </svg>
              </button>;
            })}
          </div>}
          {imageOverlays.map((overlay,index)=>{
            const row=brollRows[index];
            return <div key={row.id} style={{borderTop:"1px solid #777",marginTop:"0.5rem"}}>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
              <button type="button" aria-expanded={row.open} aria-controls={"broll-"+row.id} onClick={()=>toggleBrollRow(index)}
                style={{display:"flex",width:"100%",alignItems:"center",justifyContent:"space-between",gap:"0.5rem",padding:"0.75rem 0",background:"transparent",color:"inherit",border:0,textAlign:"left",cursor:"pointer"}}>
                <span style={{minWidth:0,overflowWrap:"anywhere",whiteSpace:"normal"}}>
                  <strong>{index+1}. {linkedMedia.has(overlay.filename)&&<ClipLinkIcon/>} {overlay.filename}</strong>
                  <small style={{display:"block",marginTop:"0.25rem"}}>{overlay.timelineEnabled===false&&"Fora da fita · "}Início {formatTimelineTime(overlay.startSeconds)} · Duração {overlay.durationSeconds} s</small>
                  {!localImages.includes(overlay.filename)&&<small>Verifique se a mídia existe neste computador.</small>}
                </span>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{flexShrink:0,transform:row.open?"rotate(180deg)":"none",transition:"transform .15s ease"}}>
                  <path d="m6 9 6 6 6-6"/>
                </svg>
              </button>
              <TapeButton item={overlay} index={index} toggle={()=>updateOverlay(index,{timelineEnabled:overlay.timelineEnabled===false})}/>
              <BrollLock item={overlay} index={index} toggle={()=>updateOverlay(index,{timelineLocked:!overlay.timelineLocked})}/>
              </div>
              <div id={"broll-"+row.id} hidden={!row.open}>


            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginTop: "0.5rem" }}>
              <label>Início (hh:mm:ss)<OverlayStartTime disabled={overlay.timelineLocked||overlay.timelineEnabled===false} seconds={overlay.startSeconds} onCommit={seconds => { updateOverlay(index, { startSeconds: seconds }); setError(""); }} onInvalid={() => setError("Início do B-roll inválido. Use hh:mm:ss, por exemplo 00:03:15.")}/></label>
              <label>Duração (s)<input type="number" min={0.1} max={600} step={0.1} disabled={overlay.timelineLocked||overlay.timelineEnabled===false} value={overlay.durationSeconds} onChange={event => updateOverlay(index, { durationSeconds: Number(event.target.value) })} style={{ display: "block", width: "6rem" }}/></label>
              {videoBroll(overlay)&&<>
                <label><input type="checkbox" checked={overlay.chromaKey===true} onChange={e=>updateOverlay(index,{chromaKey:e.target.checked})}/> Chroma key · remover verde</label>
                <label><input type="checkbox" checked={overlay.audioMuted!==false} onChange={e=>updateOverlay(index,{audioMuted:e.target.checked})}/> Modo mudo</label>
              </>}
              <label>Modo<select value={overlay.slide ? "slide" : overlay.layout ?? "overlay"} onChange={event => updateOverlay(index, event.target.value==="slide" ? {layout:"overlay",slide:defaultSlide(horizontal)} : { slide:undefined, layout: event.target.value as "overlay" | "split" | "element", elementX: overlay.elementX ?? 50, elementY: overlay.elementY ?? 50, elementScale: overlay.elementScale ?? 100, elementOpacity: overlay.elementOpacity ?? 100, splitPercent: overlay.splitPercent ?? 40, splitPosition: horizontal ? (overlay.splitPosition === "left" || overlay.splitPosition === "right" ? overlay.splitPosition : "left") : (overlay.splitPosition === "top" || overlay.splitPosition === "bottom" ? overlay.splitPosition : "top") })} style={{display:"block"}}><option value="slide">Deslizamento</option><option value="split">Split Screen</option><option value="overlay">B-roll tradicional</option>{/\.(png|mp4|mov|webm)$/i.test(overlay.filename) && <option value="element">Pos(X,Y)</option>}</select></label>
              {<label style={{display:"flex",alignItems:"center",gap:"0.4rem",alignSelf:"end"}}><input type="checkbox" checked={overlay.protectFromSilenceCuts !== false} onChange={event=>updateOverlay(index,{protectFromSilenceCuts:event.target.checked})}/> Preservar durante cortes de silêncio</label>}
               {overlay.slide ? <SlideControls slide={overlay.slide} duration={overlay.durationSeconds} onChange={slide=>updateOverlay(index,{slide})}/> : overlay.layout === "element" ? <>
                 <div style={{width:"100%",maxWidth:horizontal?"640px":"310px"}}>
                   <label style={{display:"flex",gap:"0.4rem",alignItems:"center"}}><input type="checkbox" checked={overlayGridVisible} onChange={event=>setOverlayGridVisible(event.target.checked)}/> Exibir grade 10 × 10</label>
                   <div role="group" aria-label="Prévia de posicionamento do elemento" style={{position:"relative",width:"100%",aspectRatio:horizontal?"16 / 9":"9 / 16",background:"#25313d",border:"1px solid #777",overflow:"hidden",touchAction:"none",cursor:"crosshair"}}
                     onPointerDown={event=>{const rect=event.currentTarget.getBoundingClientRect();updateOverlay(index,{elementX:Math.round(Math.max(0,Math.min(100,(event.clientX-rect.left)/rect.width*100))*10)/10,elementY:Math.round(Math.max(0,Math.min(100,(event.clientY-rect.top)/rect.height*100))*10)/10});event.currentTarget.setPointerCapture(event.pointerId);}}
                     onPointerMove={event=>{if(!event.currentTarget.hasPointerCapture(event.pointerId))return;const rect=event.currentTarget.getBoundingClientRect();updateOverlay(index,{elementX:Math.round(Math.max(0,Math.min(100,(event.clientX-rect.left)/rect.width*100))*10)/10,elementY:Math.round(Math.max(0,Math.min(100,(event.clientY-rect.top)/rect.height*100))*10)/10});}}>
                     {overlayGridVisible && <div aria-hidden="true" style={{position:"absolute",inset:0,pointerEvents:"none",backgroundImage:"linear-gradient(to right,#ffffff35 1px,transparent 1px),linear-gradient(to bottom,#ffffff35 1px,transparent 1px)",backgroundSize:"10% 10%"}}/>}
                     <GreenKey enabled={overlay.chromaKey}>{videoBroll(overlay)?
                       <video muted autoPlay loop playsInline draggable={false} src={"http://127.0.0.1:4789/images/"+encodeURIComponent(intentionId)+"/"+encodeURIComponent(overlay.filename)} aria-label="Posição do elemento" style={{position:"absolute",left:(overlay.elementX??50)+"%",top:(overlay.elementY??50)+"%",transform:"translate(-50%,-50%)",width:((overlay.elementScale??100)*0.2)+"%",height:"auto",opacity:(overlay.elementOpacity??100)/100,pointerEvents:"none",userSelect:"none"}}/>:
                       <img draggable={false} src={"http://127.0.0.1:4789/images/"+encodeURIComponent(intentionId)+"/"+encodeURIComponent(overlay.filename)} alt="Posição do elemento" style={{position:"absolute",left:(overlay.elementX??50)+"%",top:(overlay.elementY??50)+"%",transform:"translate(-50%,-50%)",width:((overlay.elementScale??100)*0.2)+"%",height:"auto",opacity:(overlay.elementOpacity??100)/100,pointerEvents:"none",userSelect:"none"}}/>}</GreenKey>
                   </div>
                   <small>Arraste na prévia para posicionar. A imagem representa a área do vídeo, não um frame real.</small>
                 </div>
                 <label>X (%)<input type="number" min={0} max={100} step={0.1} value={overlay.elementX??50} onChange={event=>updateOverlay(index,{elementX:Number(event.target.value)})} style={{display:"block",width:"6rem"}}/></label>
                 <label>Y (%)<input type="number" min={0} max={100} step={0.1} value={overlay.elementY??50} onChange={event=>updateOverlay(index,{elementY:Number(event.target.value)})} style={{display:"block",width:"6rem"}}/></label>
                 <label>Escala: {overlay.elementScale??100}%<input type="range" min={5} max={500} step={5} value={overlay.elementScale??100} onChange={event=>updateOverlay(index,{elementScale:Number(event.target.value)})} style={{display:"block",width:"11rem"}}/></label>
                 <label>Opacidade: {overlay.elementOpacity??100}%<input type="range" min={0} max={100} step={5} value={overlay.elementOpacity??100} onChange={event=>updateOverlay(index,{elementOpacity:Number(event.target.value)})} style={{display:"block",width:"11rem"}}/></label>
               </> : overlay.layout === "split" ? <>
                <label>Mistura suave · {overlay.featherPercent ?? 10}%<input type="range" min={0} max={100} value={overlay.featherPercent ?? 10} onChange={event => updateOverlay(index, { featherPercent: Number(event.target.value) })} style={{display:"block",width:"9rem"}}/><small>Para duas mídias simultâneas em lados opostos. Ajuste na última da lista.</small></label>
                <label>Mídia (%)<input type="range" min={20} max={80} step={5} value={overlay.splitPercent ?? 40} onChange={event => updateOverlay(index, { splitPercent: Number(event.target.value) })} style={{display:"block",width:"9rem"}}/><strong>{overlay.splitPercent ?? 40}% mídia / {100-(overlay.splitPercent ?? 40)}% apresentador</strong></label>
                <label>Posição da mídia<select value={overlay.splitPosition ?? (horizontal ? "left" : "top")} onChange={event => updateOverlay(index, { splitPosition: event.target.value as "top" | "bottom" | "left" | "right" })} style={{display:"block"}}>{horizontal ? <><option value="left">Esquerda</option><option value="right">Direita</option></> : <><option value="top">Acima</option><option value="bottom">Abaixo</option></>}</select></label>
              </> : <>
              <label>Posição<select value={overlay.position} onChange={event => updateOverlay(index, { position: event.target.value as VideoImageOverlay["position"] })} style={{ display: "block" }}><option value="top">Topo</option><option value="center">Centro</option><option value="bottom">Rodapé</option></select></label>
              <label>Largura (%)<input type="number" min={10} max={100} step={5} value={overlay.widthPercent} onChange={event => updateOverlay(index, { widthPercent: Number(event.target.value) })} style={{ display: "block", width: "6rem" }}/></label>
              {overlay.widthPercent < 100 && <>
                <label style={{display:"flex",alignItems:"center",gap:"0.4rem",alignSelf:"end"}}><input type="checkbox" checked={overlay.blurBackground !== false} onChange={event => updateOverlay(index, { blurBackground: event.target.checked })}/> Desfocar fundo</label>
                {overlay.blurBackground !== false && <label style={{display:"flex",flexDirection:"column",gap:"0.3rem",minWidth:"12rem"}}>Intensidade do desfoque: {overlay.blurIntensity ?? 65}%
                  <input type="range" min={0} max={100} step={5} value={overlay.blurIntensity ?? 65} onChange={event => updateOverlay(index, { blurIntensity: Number(event.target.value) })} aria-label="Intensidade do desfoque do fundo"/>
                </label>}
              </>}
              </>}
            </div>
            <button type="button" className="secondary-button" aria-label={"Remover imagem " + overlay.filename} title="Remover imagem" onClick={() => removeBroll(index)} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "40px", height: "40px", padding: "8px", marginTop: "0.5rem" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 10v7M14 10v7" /></svg>
            </button>
              </div>
            </div>;
          })}
          {imageOverlays.length > 0 && <p>Salve a produção ou exporte o projeto JSON para conservar os posicionamentos e tempos.</p>}
        </section></details>
        <details className="bej-studio-fold"><summary><span>✂️ Cortes de silêncio</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Configuração de cortes de silêncio" style={{marginTop:"1rem",padding:"1rem",border:"1px solid #888",borderRadius:"8px"}}>
          <h3>✂️ Cortes de silêncio — última etapa da edição</h3>
          <p>Ao gerar o vídeo, o Studio reutiliza as etapas sem alterações. O BEJ gera primeiro um MP4 intermediário com B-roll, padrão de uso, legendas revisadas e frases sobrepostas. Depois aplica os cortes personalizados e de tesoura juntos sobre a linha do tempo original, gerando o segundo intermediário. Só então remove os silêncios, preservando a sincronização entre áudio e elementos já incorporados ao vídeo.</p>
          <label style={{display:"flex",gap:"0.5rem",alignItems:"center",marginBottom:"0.9rem"}}><input type="checkbox" checked={skipSilenceCuts} onChange={event=>setSkipSilenceCuts(event.target.checked)} /> Não cortar os silêncios</label>
          {!skipSilenceCuts&&<SilenceSliders settings={silenceSettings} change={setSilenceSettings}/>}
          <button type="button" onClick={()=>setSilenceSettings({...(horizontal ? HORIZONTAL_SILENCE_DEFAULTS : NEW_SILENCE_DEFAULTS)})}>Restaurar padrão recomendado</button>
        </section></details>
        {editingTake.picker}
        {editingTake.warning&&<p role="alert">{editingTake.warning}</p>}
        <p>Entrada: <code>videos/{intentionId}/{intentionId}.mp4</code>. Saída: <code>videos/{intentionId}/pilula-editado.mp4</code>.</p>
        <button type="button" className="primary-button" disabled={generating || !script.trim()} onClick={() => void generateVideo(false)}>
          {generating ? "⏳ Gerando vídeo..." : "🎬 Gerar vídeo"}
        </button>
        <button type="button" className="secondary-button" disabled={generating || (!script.trim() && !subtitleCues.length)}
          title="Refazer todas as etapas, mantendo as legendas revisadas" onClick={()=>void generateVideo(false,true)}>
          Forçar renderização completa
        </button>
        <button type="button" className="secondary-button" disabled={generating} onClick={()=>void clearRenderCache()}>
          Limpar cache de renderização
        </button>
        {script.trim() && (!usagePattern.trim() || (parseMinutesSeconds(usagePatternStartText) !== null && usagePatternDuration > 0)) && imageOverlays.every(item => item.startSeconds >= 0 && item.durationSeconds > 0 && item.widthPercent >= 10 && item.widthPercent <= 100) && <button type="button" disabled={generating || !script.trim()} onClick={()=>void generateVideo(true)} style={{marginLeft:"0.5rem"}}>
          {generating?"⏳ Processando...":"✏️ Transcrever e revisar legendas"}
        </button>}
        {(savedSubtitlesAvailable || Boolean(importedSubtitleReview?.length) || Boolean(productions.find(item=>item.id===selectedId)?.correctedSubtitles?.length)) && <button type="button" className="secondary-button" disabled={generating} onClick={()=>void reopenReviewedSubtitles()} style={{marginLeft:"0.5rem"}}>✏️ Editar legendas ✂️</button>}
        {subtitleCues.length>0&&<details className="bej-studio-fold"><summary><span>✏️ Revisão de legendas</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section ref={subtitleEditorRef} aria-label="Revisão manual das legendas em inglês" style={{marginTop:"1rem",padding:"1rem",border:"1px solid #888",borderRadius:"8px"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"0.75rem",flexWrap:"wrap"}}>
            <h3 style={{margin:0}}>✏️ Revisar legendas em inglês</h3>
            <div style={{display:"flex",alignItems:"center",gap:"0.4rem",flexWrap:"wrap"}} aria-label="Filtro e histórico de edição das legendas">
              <button type="button" className="secondary-button" aria-label="Pesquisar legendas" aria-expanded={searchOpen}
                title={searchOpen?"Fechar pesquisa":"Pesquisar legendas"} onClick={()=>searchOpen?closeSearch():setSearchOpen(true)}
                style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:"38px",height:"38px",padding:"7px",color:searchOpen?"#4ade80":undefined}}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>
                </svg>
              </button>
              <button type="button" className="secondary-button" title={onlyBroll?"Mostrar todas as legendas":"Mostrar somente legendas com B-roll"}
                aria-label="Filtrar legendas com B-roll" aria-pressed={onlyBroll} onClick={()=>setOnlyBroll(active=>!active)}
                style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:"0.3rem",minWidth:"38px",height:"38px",padding:"7px",color:onlyBroll?"#4ade80":undefined}}>
                <BrollIcon/>
                {onlyBroll&&<small aria-live="polite">{brollCount}/{subtitleCues.length}</small>}
              </button>
              <button type="button" className="secondary-button" title={onlyPhrases?"Mostrar todas as legendas":"Mostrar somente legendas com frases sobrepostas"}
                aria-label="Filtrar legendas com frases sobrepostas" aria-pressed={onlyPhrases} onClick={()=>setOnlyPhrases(active=>!active)}
                style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:"0.3rem",minWidth:"38px",height:"38px",padding:"7px",color:onlyPhrases?"#4ade80":undefined}}>
                <PhraseIcon/>
                {onlyPhrases&&<small aria-live="polite">{phraseCount}/{subtitleCues.length}</small>}
              </button>
              <button type="button" className="secondary-button" title="Desfazer alteração" aria-label="Desfazer alteração da legenda" disabled={generating||subtitleHistory.current.undo.length===0} onClick={undoSubtitleEdit} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:"38px",height:"38px",padding:"7px"}}>
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 1 3 6"/></svg>
              </button>
              <button type="button" className="secondary-button" title="Refazer alteração" aria-label="Refazer alteração da legenda" disabled={generating||subtitleHistory.current.redo.length===0} onClick={redoSubtitleEdit} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:"38px",height:"38px",padding:"7px"}}>
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 7v6h-6"/><path d="M21 13a9 9 0 1 0-3 6"/></svg>
              </button>
            </div>
          </div>
          {searchOpen&&<div role="search" aria-label="Pesquisa de legendas" style={{display:"flex",gap:"0.5rem",alignItems:"center",marginTop:"0.75rem"}}>
            <input ref={searchInput} autoFocus type="text" aria-label="Pesquisar no texto das legendas" placeholder="Pesquisar nas legendas…" value={subtitleQuery}
              onChange={event=>setSubtitleQuery(event.target.value)} style={{minWidth:0,flex:1,padding:"0.5rem"}}/>
            <small aria-live="polite">{visibleCues.length}/{subtitleCues.length}</small>
            <button type="button" className="secondary-button" title="Limpar pesquisa" aria-label="Limpar pesquisa"
              onClick={()=>{setSubtitleQuery("");searchInput.current?.focus();}} style={{display:"inline-flex",padding:"0.5rem"}}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>
            </button>
          </div>}
          <p>Edite o texto e personalize a posição (inferior, centro, superior) e as cores de cada legenda. Os tempos originais são preservados. Use o reprodutor para escutar os trechos.</p>
          {editingImportedSubtitles&&!subtitlePreview&&<button type="button" className="secondary-button" disabled={preparingImportedPreview||generating} onClick={()=>void prepareImportedPreview()}>{preparingImportedPreview?"⏳ Preparando prévia...":"▶ Gerar prévia para revisão (sem Whisper)"}</button>}
           {subtitlePreview&&<video controls preload="metadata" src={subtitlePreview} ref={reviewPlayer} onPause={stopTrackingCue} style={{width:"100%",maxHeight:"260px"}} />}
          <dialog ref={phrasePicker} aria-label="Associar frase sobreposta" onClose={()=>setPhraseStart(null)}
            style={{width:"min(420px,90vw)",maxHeight:"75vh",overflowY:"auto",boxSizing:"border-box",border:"1px solid #64748b",borderRadius:"12px",background:"#182438",color:"#f8fafc",padding:"1rem"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"0.5rem"}}>
              <strong>Associar frase sobreposta {phraseStart!==null&&"em "+formatTimelineTime(phraseStart)}</strong>
              <button type="button" className="secondary-button" onClick={()=>phrasePicker.current?.close()}>Cancelar</button>
            </div>
            <p>{textOverlays.length?"Escolha a frase. A duração e o estilo serão mantidos.":"Cadastre uma frase na seção Frases sobrepostas."}</p>
            {phraseStart!==null&&textOverlays.map((item,i)=>{
              const selected=item.linkedToCue&&item.startSeconds===phraseStart;
              const valid=!item.timelineLocked&&item.text.trim()&&item.endSeconds>item.startSeconds;
              return <button key={i} type="button" disabled={generating||!valid}
                onClick={()=>{
                  setTextOverlays(items=>items.map((entry,j)=>j===i?movePhrase(entry,phraseStart,true):entry));
                  phrasePicker.current?.close();
                }}
                style={{display:"block",width:"100%",padding:"0.65rem",marginTop:"0.45rem",borderRadius:"8px",textAlign:"left",color:"inherit",background:"#0f172a",border:selected?"2px solid #4ade80":"1px solid #475569",overflowWrap:"anywhere"}}>
                <strong style={{whiteSpace:"pre-wrap"}}>{i+1}. {item.text||"Frase sem texto"}</strong><br/>
                <small>{item.timelineLocked?"Tempos travados":!valid?"Revise o texto e a duração":selected?"Já começa aqui":formatOverlayTime(item.startSeconds)} · {phraseDuration(item)} s</small>
              </button>;
            })}
          </dialog>
          <dialog ref={brollPicker} aria-label="Associar B-roll" onClose={()=>setBrollStart(null)}
            style={{width:"min(420px,90vw)",maxHeight:"75vh",overflowY:"auto",boxSizing:"border-box",border:"1px solid #64748b",borderRadius:"12px",background:"#182438",color:"#f8fafc",padding:"1rem"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"0.5rem"}}>
              <strong>Associar B-roll {brollStart!==null&&"em "+formatTimelineTime(brollStart)}</strong>
              <button type="button" className="secondary-button" onClick={()=>brollPicker.current?.close()}>Cancelar</button>
            </div>
            <label>Ação para a B-roll
              <select value={copyMedia?"copy":"move"} onChange={e=>{setCopyMedia(e.target.value==="copy");setAssociationError("");}}>
                <option value="copy">Criar nova ocorrência</option>
                <option value="move">Mover existente</option>
              </select>
            </label>
            {associationError&&<p role="alert">{associationError}</p>}
            {!imageOverlays.length?<p>Configure uma mídia na seção B-roll — Imagens e vídeos.</p>:
              !copyMedia&&imageOverlays.every(item=>item.timelineLocked)&&<p>Destrave uma B-roll para movê-la.</p>}
            {brollStart!==null&&imageOverlays.map((item,i)=>{
              if(!copyMedia&&item.timelineLocked)return null;
              const selected=item.timelineEnabled!==false&&item.startSeconds===brollStart;
              return <button key={i} type="button" disabled={generating}
                onClick={()=>{
                  if(copyMedia){
                    try{updateEditorImages(duplicateBroll(imageOverlays,i,brollStart));}
                    catch(e){setAssociationError((e as Error).message);return;}
                  }else updateOverlay(i,{startSeconds:brollStart,timelineEnabled:true});
                  brollPicker.current?.close();
                }}
                style={{display:"flex",alignItems:"center",gap:"0.75rem",width:"100%",padding:"0.6rem",marginTop:"0.45rem",borderRadius:"8px",textAlign:"left",cursor:"pointer",color:"inherit",background:"#0f172a",border:selected?"2px solid #4ade80":"1px solid #475569"}}>
                {/\.(mp4|mov|webm)$/i.test(item.filename)?<span style={{minWidth:"60px"}}>Vídeo</span>:
                  <img alt="" width="60" height="48" style={{objectFit:"contain"}} src={"http://127.0.0.1:4789/images/"+encodeURIComponent(intentionId)+"/"+encodeURIComponent(item.filename)}/>}
                <span style={{overflowWrap:"anywhere",minWidth:0}}>
                  <strong>{i+1}. {item.filename}</strong><br/>
                  <small>{item.timelineEnabled===false?"Fora da fita":selected?"Já começa aqui":formatTimelineTime(item.startSeconds)} · {item.durationSeconds} s</small>
                </span>
              </button>;
            })}
          </dialog>
          <style>{`
            .bej-cue-bar {
              display: flex;
              align-items: center;
              flex-wrap: wrap;
              gap: 2px 6px;
              margin-bottom: 2px;
            }
            .bej-cue-actions {
              flex: 1 1 260px;
              min-width: 0;
              display: grid;
              grid-template-columns: repeat(8,minmax(0,36px));
              gap: 2px;
            }
            .bej-cue-options {
              position: fixed;
              inset: auto;
              margin: 0;
              box-sizing: border-box;
              width: min(260px, 100vw - 16px);
              overflow-y: auto;
              padding: 8px;
              background: #182438;
              color: #f8fafc;
              border: 1px solid #64748b;
              border-radius: 12px;
              box-shadow: 0 8px 28px #0006;
            }
            .bej-cue-options > button {
              display: flex;
              align-items: center;
              width: 100%;
              min-height: 36px;
              gap: 10px;
              font-size: .875rem;
            }
            .bej-cue-options > button:hover, .bej-cue-options > button:focus-visible {
              background: #334155 !important;
            }
            .bej-cue-options > button[aria-pressed="true"]::after {
              content: "✓";
              margin-left: auto;
            }
            .bej-cue-actions > button {
              display: inline-flex;
              align-items: center;
              justify-content: center;
              width: 100% !important;
              min-width: 0;
              height: 34px !important;
              padding: 2px !important;
            }
          `}</style>
          <div ref={reviewList} style={{maxHeight:"420px",overflowY:"auto"}}>
            {visibleCues.length===0&&<p role="status">{searchMatches?"Nenhuma legenda encontrada com a pesquisa e os filtros atuais.":"Nenhuma legenda corresponde aos filtros."}</p>}
            {!searchOpen&&onlyBroll&&onlyPhrases&&visibleCues.length>0&&<p role="status">{visibleCues.length} com B-roll e frase sobreposta.</p>}
            {visibleCues.map(({cue,index})=><div key={index} style={{display:"flex",gap:"0.5rem",alignItems:"center",padding:"0.4rem 0",borderBottom:"1px solid #777",borderRadius:"5px",background:findCueCut(cue)?"rgba(239,68,68,0.16)":undefined}}>
              <div style={{flex:1,minWidth:0}}>
                <div className="bej-cue-bar">
                  <button type="button" title="Copiar intervalo para corte" aria-label={"Copiar intervalo "+formatFinalTime(cue.start)+"-"+formatFinalTime(cue.end)} onClick={()=>void copyCueRange(cue,index)} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.15rem 0",gap:"4px",fontSize:"0.78rem",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",border:"none",background:"transparent",color:"inherit",cursor:"pointer"}}>{formatFinalTime(cue.start)} – {formatFinalTime(cue.end)}{copiedCueIndex===index?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>:<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>}</button>
                  <div className="bej-cue-actions" role="group" aria-label={"Edição da legenda "+(index+1)}>
                    <button type="button" title="Ouvir trecho" aria-label={"Ouvir trecho "+(index+1)} disabled={!subtitlePreview} onClick={()=>playCue(cue)}>▶</button>
                    <button type="button" title={findCueCut(cue)?"Desfazer corte":"Adicionar à fila de cortes"} aria-label={(findCueCut(cue)?"Desfazer corte ":"Adicionar corte ")+formatFinalTime(cue.start)+"-"+formatFinalTime(cue.end)} disabled={generating} onClick={()=>toggleSubtitleCut(cue,index)} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.15rem",border:"none",background:"transparent",color:"inherit",cursor:generating?"default":"pointer",opacity:findCueCut(cue)&&addedCueIndex!==index?0.65:1}}>{findCueCut(cue)?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4 3 10l6 6M3 10h12a6 6 0 0 1 6 6v3"/></svg>:<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 20M14 10l6-6M8.1 15.9 10 14"/></svg>}</button>
                    <button type="button" title="Copiar texto da legenda" aria-label={"Copiar texto da legenda "+(index+1)} onClick={()=>void copyCueText(cue,index)} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.15rem",border:"none",background:"transparent",color:"inherit",cursor:"pointer"}}>{copiedTextCueIndex===index?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>:<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 12h8M8 15h5"/></svg>}</button>
                    <button type="button" className="secondary-button" disabled={generating} title="Colar texto nesta legenda" aria-label={"Colar texto na legenda "+(index+1)} onClick={()=>void pasteSubtitleText(index)} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:"34px",height:"34px",padding:"6px",flexShrink:0}}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4.5V3h6v1.5M9 10h6M9 14h6"/></svg>
                    </button>
                    <button type="button" className="secondary-button" title="Apagar texto da legenda" aria-label={"Apagar texto da legenda "+(index+1)}
                      disabled={generating||!cue.text}
                      onClick={()=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,text:""}:item))}
                      style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:"34px",height:"34px",padding:"6px",flexShrink:0}}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M7 20 2.8 15.8a2 2 0 0 1 0-2.8L13 2.8a2 2 0 0 1 2.8 0l5.4 5.4a2 2 0 0 1 0 2.8L12.2 20H7ZM7 9l8.2 8.2M12 20h10"/>
                      </svg>
                    </button>
                    <button type="button" title="Associar B-roll" aria-label={"Associar B-roll à legenda "+(index+1)}
                      disabled={generating} aria-haspopup="dialog"
                      onClick={()=>{setAssociationError("");setBrollStart(cue.start);brollPicker.current?.showModal();}}
                      style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.25rem",border:"none",background:"transparent",cursor:"pointer",color:brollStarts.has(cue.start)?"#4ade80":"inherit"}}>
                      <BrollIcon/>
                    </button>
                    <button type="button" title="Associar frase sobreposta" aria-label={"Associar frase sobreposta à legenda "+(index+1)}
                      disabled={generating} aria-haspopup="dialog"
                      onClick={()=>{setPhraseStart(cue.start);phrasePicker.current?.showModal();}}
                      style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.25rem",border:"none",background:"transparent",cursor:"pointer",color:phraseStarts.has(cue.start)?"#4ade80":"inherit"}}>
                      <PhraseIcon/>
                    </button>
                    <CueOptions number={index+1}>
                      <button type="button" title={cue.simultaneousText!==undefined?"Ocultar texto simultâneo":"Adicionar texto simultâneo"} aria-label={cue.simultaneousText!==undefined?"Ocultar texto simultâneo da legenda "+(index+1):"Adicionar texto simultâneo à legenda "+(index+1)} aria-pressed={cue.simultaneousText!==undefined} disabled={generating} onClick={()=>editSubtitleCues(current=>current.map((item,i)=>i===index?(item.simultaneousText!==undefined?{...item,simultaneousText:undefined}:{...item,simultaneousText:""}):item))} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.25rem",border:"none",borderRadius:"5px",background:cue.simultaneousText!==undefined?"rgba(234,179,8,0.18)":"transparent",color:"inherit",cursor:"pointer"}}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/><path d="M11.5 14.5h6M14.5 11.5v6"/></svg> Texto simultâneo
                      </button>
                      <button type="button" disabled={generating} title={"Posição: "+(cue.position==="center"?"centro":cue.position==="top"?"superior":"inferior")+" — alternar"} aria-label={"Alternar posição da legenda "+(index+1)} onClick={()=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,position:item.position==="center"?"top":item.position==="top"?"bottom":"center"}:item))} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.25rem",border:"none",background:"transparent",color:"inherit",cursor:"pointer"}}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2" opacity=".45"/><path d={cue.position==="top"?"M7 7h10M10 10h4":cue.position==="center"?"M7 12h10M10 15h4":"M7 17h10M10 14h4"}/></svg> Posição · {cue.position==="center"?"Centro":cue.position==="top"?"Superior":"Inferior"}
                      </button>
                      <button type="button" disabled={generating} title={cue.reverseStyle?"Estilo reverso ativo — voltar ao normal":"Inverter cores da legenda"} aria-label={"Alternar cores da legenda "+(index+1)} aria-pressed={cue.reverseStyle===true} onClick={()=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,reverseStyle:!item.reverseStyle}:item))} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0.25rem",border:"none",borderRadius:"5px",background:cue.reverseStyle?"rgba(234,179,8,.2)":"transparent",color:"inherit",cursor:"pointer"}}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill={cue.reverseStyle?"currentColor":"none"}/></svg> Inverter cores
                      </button>
                      <button type="button" disabled={generating} title={cue.uppercase?"Restaurar letras originais":"Exibir em MAIÚSCULAS"} aria-label={"Alternar maiúsculas da legenda "+(index+1)} aria-pressed={cue.uppercase===true} onClick={()=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,uppercase:!item.uppercase}:item))} style={{border:"none",borderRadius:"5px",padding:"0.25rem",background:cue.uppercase?"rgba(234,179,8,.2)":"transparent",color:"inherit",cursor:"pointer",fontWeight:700}}><span>AA</span> Maiúsculas</button>
                      <span style={{display:"flex",alignItems:"center",gap:"0.45rem",flexWrap:"wrap",borderTop:"1px solid #475569",marginTop:"6px",paddingTop:"8px",fontSize:"0.75rem"}}>
                        {cue.reverseStyle&&<label style={{display:"inline-flex",alignItems:"center",gap:"0.25rem"}} title="Cor do fundo reverso">
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9c0-2-2-3-4-3h-2a2 2 0 0 1-2-2V5a2 2 0 0 0-1-2Z"/><circle cx="7" cy="12" r="1"/><circle cx="11" cy="17" r="1"/><circle cx="8" cy="7" r="1"/></svg>
                          Fundo <input type="color" disabled={generating} value={cue.reverseBackgroundColor??"#000000"} aria-label={"Cor de fundo reverso da legenda "+(index+1)} onChange={event=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,reverseBackgroundColor:event.target.value}:item))} style={{width:"32px",height:"24px",padding:0,cursor:"pointer"}}/>
                        </label>}
                        <label style={{display:"inline-flex",alignItems:"center",gap:"0.25rem"}} title="Tamanho individual da legenda">
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 6h12M9 6v13M5 19h8M16 12h6M19 12v7M17 19h4"/></svg>
                          Fonte <input type="range" min="28" max="88" step="2" disabled={generating} value={cue.fontSize??52} onChange={event=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,fontSize:Number(event.target.value)}:item))} style={{width:"100px"}}/>
                          <strong>{cue.fontSize??52}px</strong>
                          {cue.fontSize!==undefined&&<button type="button" disabled={generating} title="Restaurar fonte padrão" onClick={()=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,fontSize:undefined}:item))} style={{border:0,background:"transparent",color:"inherit",cursor:"pointer"}}>↺</button>}
                        </label>
                      </span>
                    </CueOptions>
                  </div>
                </div>

                <input type="text" maxLength={500} aria-label={"Texto da legenda "+(index+1)} value={cue.text} disabled={generating}
                  onFocus={()=>{if(searchMatches)setEditingMatch(index);}} onBlur={()=>setEditingMatch(null)} onChange={event=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,text:event.target.value}:item))} style={{display:"block",width:"100%"}} />
                {cue.simultaneousText!==undefined&&<div style={{marginTop:"0.4rem"}}>
                  <span style={{display:"block",fontSize:"0.8rem",fontWeight:600,color:"#B8860B"}}>Texto simultâneo (amarelo/dourado)</span>
                  <input type="text" maxLength={500} value={cue.simultaneousText} disabled={generating} onChange={event=>editSubtitleCues(current=>current.map((item,i)=>i===index?{...item,simultaneousText:event.target.value}:item))} placeholder="Português, inglês ou IPA" style={{display:"block",width:"100%"}} />
                </div>}
              </div>
            </div>)}
          </div>
          <button type="button" disabled={generating||subtitleCues.some(cue=>!cue.text.trim())} onClick={()=>void saveSubtitleDraft()}>💾 Salvar correções</button>
          <button type="button" className="secondary-button" disabled={generating} onClick={exportJson}>⬇️ Exportar JSON com correções</button>
          <button type="button" className="primary-button" disabled={generating||subtitleCues.some(cue=>!cue.text.trim())} onClick={()=>void renderReviewedSubtitles()}>
            {generating?"⏳ Renderizando...":"🎬 Renderizar com correções"}
          </button>
          <p>As correções serão salvas na pasta local do vídeo. A renderização reutiliza as legendas sem repetir o Whisper. A tesoura vem antes da remoção opcional de silêncios.</p>
        </section></details>}
        <details className="bej-studio-fold"><summary><span>✂️ Cortes manuais finais</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Cortes manuais finais para YouTube" style={{marginTop:"1.25rem",padding:"1rem",border:"1px solid #888",borderRadius:"8px"}}>
          <h3>✂️ Cortes manuais finais</h3>
          {finalMarks?.intervals.length?<section>
            <strong>Marcas na gravação original ({finalMarks.intervals.length})</strong>
            <p>Estas marcas ficam no JSON em <code>finalMarks</code>. A renderização completa ajusta os tempos após os cortes e silêncios.</p>
            <ol>{finalMarks.intervals.map((m,i)=><li key={i}>{formatFinalTime(m.start)} – {formatFinalTime(m.end)}</li>)}</ol>
            <button type="button" className="secondary-button" onClick={()=>setEditorOpen("original")}>Editar marcas no rolo original</button>
          </section>:null}
          <button type="button" className="secondary-button" disabled={generating} onClick={()=>setEditorOpen("final")}>Abrir editor de cortes finais</button>
          {editorOpen==="final"&&<FinalCutEditor intentionId={intentionId} cuts={finalManualCuts} edgeFades={edgeFades} originalMarks={finalMarks} onChange={setFinalManualCuts}
            onClose={()=>setEditorOpen(undefined)} onJson={exportJson}/>}
          <p>Etapa independente: os intervalos são removidos somente de <code>pilula-editado.mp4</code>, depois de concluída a renderização principal. O arquivo original é preservado.</p>
          <div style={{display:"flex",gap:"0.75rem",flexWrap:"wrap",alignItems:"end"}}>
            <label style={{flex:"1 1 160px"}}>Tempo inicial (hh:mm:ss.fff)
              <input type="text" inputMode="numeric" placeholder="00:00:03.000" value={finalCutStart} onChange={event=>setFinalCutStart(event.target.value)} disabled={generating} style={{display:"block",width:"100%"}}/>
            </label>
            <label style={{flex:"1 1 160px"}}>Tempo final (hh:mm:ss.fff)
              <input type="text" inputMode="numeric" placeholder="00:00:05.500" value={finalCutEnd} onChange={event=>setFinalCutEnd(event.target.value)} disabled={generating} style={{display:"block",width:"100%"}}/>
            </label>
            <button type="button" className="secondary-button" disabled={generating||finalManualCuts.length>=100} onClick={addFinalManualCut}>＋ Adicionar corte</button>
          </div>
          <p>Lista de cortes finais ({finalManualCuts.length}) — intervalos sobrepostos ou consecutivos são consolidados.</p>
          {finalManualCuts.length>0&&<ol style={{paddingLeft:"1.5rem"}}>
            {finalManualCuts.map((cut,index)=><li key={index} style={{marginBottom:"0.35rem"}}>
              <span style={{fontVariantNumeric:"tabular-nums"}}>{formatFinalTime(cut.startSeconds)} → {formatFinalTime(cut.endSeconds)}</span>
              <button type="button" className="secondary-button" title="Remover corte final" aria-label={"Remover corte final "+(index+1)} disabled={generating} onClick={()=>{setFinalManualCuts(current=>current.filter((_,i)=>i!==index));}} style={{marginLeft:"0.75rem",padding:"0.25rem 0.5rem"}}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7"/></svg>
              </button>
            </li>)}
          </ol>}
          <p>Os cortes no vídeo editado ficam em <code>finalManualCuts</code>. O Studio combina essa lista com as marcas do rolo original e gera <code>pilula-liberada-youtube.mp4</code>, preservando <code>pilula-editado.mp4</code>.</p>
        </section></details>
        <p>Para usar no MacBook: execute <code>npm run studio</code> na raiz do repositório e abra o BEJ localmente com <code>npm run dev</code>. Esta versão remove silêncios, transcreve a fala e incorpora legendas e imagens temporizadas ao MP4 vertical. Revise as legendas: o reconhecimento pode errar. O Studio incorpora as legendas, o B-roll e as frases sobrepostas antes dos cortes personalizados, da tesoura e da remoção opcional de silêncios. Revise a cópia final antes de publicar.</p>
        {message && <p role="status">{message}</p>}
        {!generating && timings && <details className="bej-studio-fold"><summary><span>⏱️ Tempos do processamento</span><svg className="bej-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><section aria-label="Relatório de tempos do processamento" style={{marginTop:"1rem",padding:"1rem",border:"1px solid #888",borderRadius:"8px"}}>
          <h3>⏱️ Tempos do processamento</h3>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr><th scope="col" style={{textAlign:"left",padding:"0.5rem"}}>Etapa</th><th scope="col" style={{textAlign:"right",padding:"0.5rem"}}>Tempo (HH:MM:SS)</th></tr></thead>
            <tbody>
              {timings.stages.map((stage,i)=><tr key={i}><td style={{padding:"0.5rem",borderTop:"1px solid #666"}}>{stage.label}</td><td style={{padding:"0.5rem",borderTop:"1px solid #666",textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{stage.duration}</td></tr>)}
              {timings.renderTotal && timings.analysisTotal && <tr><th scope="row" style={{textAlign:"left",padding:"0.5rem",borderTop:"1px solid #666"}}>Tempo da edição/renderização</th><td style={{padding:"0.5rem",borderTop:"1px solid #666",textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{timings.renderTotal}</td></tr>}
              <tr><th scope="row" style={{textAlign:"left",padding:"0.5rem",borderTop:"2px solid #888"}}>Tempo desta execução</th><td style={{padding:"0.5rem",borderTop:"2px solid #888",textAlign:"right",fontWeight:700,fontVariantNumeric:"tabular-nums"}}>{timings.total}</td></tr>
            </tbody>
          </table>
          <p>O total inclui a verificação dos arquivos e o processamento desta execução. ♻️ indica que o Studio verificou e reutilizou um resultado anterior.</p>
        </section></details>}
        {error && <p role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
      </article>

    </div>
  );
}
