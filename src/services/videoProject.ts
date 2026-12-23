import {highlightFields,type HighlightFields,type WordHighlight} from "../../scripts/bej-word-timing.mjs";
import {slideFields,type Slide} from "../../scripts/bej-slide.mjs";
import {sceneFields,type Scene} from "../../scripts/bej-scenes.mjs";
import {validateEffects,type VisualEffect} from "../../scripts/bej-effects.mjs";
import {validateTransitionClips,type TransitionClip,validateEdges,type Edges} from "../../scripts/bej-transitions.mjs";
import {validateZooms,validateMotion,type ZoomClip,type Motion} from "../../scripts/bej-motion.mjs";
import {validateFinalMarks,type FinalMarks,validateSilenceReview,type SilenceReview} from "../../scripts/bej-silence-plan.mjs";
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
import {linkedFields,type LinkedTransitions} from "../../scripts/bej-transitions.mjs";
export interface VideoImageOverlay {
  transitions?:LinkedTransitions;
  effects?:Motion;
  filename: string;
  startSeconds: number;
  durationSeconds: number;
  position: "top" | "center" | "bottom";
  widthPercent: number;
  layout?: "overlay" | "split" | "element";
  elementX?: number;
  elementY?: number;
  elementScale?: number;
  elementOpacity?: number;
  slide?: Slide;
  featherPercent?: number;
  scene?: Scene;
  splitPercent?: number;
  splitPosition?: "top" | "bottom" | "left" | "right";
  blurBackground?: boolean;
  blurIntensity?: number;
  chromaKey?: boolean;
  audioMuted?: boolean;
  audioVolume?: number;
  originalVolume?: number;
  timelineEnabled?: boolean;
  timelineLocked?: boolean;
  protectFromSilenceCuts?: boolean;
}
export interface VideoQuestionBox { id:string; preset:"instagram"|"bej"|"minimal"|"highlight"|"titleBand"; title:string; text:string; startSeconds:number; endSeconds:number; xPercent:number; yPercent:number; widthPercent:number; heightPercent:number; fadeMs:number; locked:boolean; backgroundColor:string; titleColor:string; textColor:string; borderColor:string; borderWidth:number; radius:number; opacity:number; titleSize:number; textSize:number; padding:number; align:"left"|"center"|"right"; titleBackgroundColor?:string; titleVerticalAlign?:"top"|"middle"|"bottom"; titleBandHeightPercent?:number; }
export interface VideoTextOverlay {
  transitions?:LinkedTransitions;
  timelineLocked?:boolean;
  linkedToCue?: boolean;
  text: string;
  startSeconds: number;
  endSeconds: number;
  xPercent: number;
  yPercent: number;
  backgroundColor: string;
  textColor: string;
  fontSize: number;
  fadeMs?: number;
}
export function normalizeTextOverlays(value: unknown): VideoTextOverlay[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50) throw new Error("Máximo de 50 frases sobrepostas.");
  return value.map((raw, index) => {
    const item = raw as Partial<VideoTextOverlay> | null;
    if (!item || typeof item.text !== "string" || !item.text.trim() || item.text.length > 180 ||
      /\r/.test(item.text) ||
      !Number.isFinite(item.startSeconds) || item.startSeconds! < 0 ||
      !Number.isFinite(item.endSeconds) || item.endSeconds! <= item.startSeconds! ||
      !Number.isFinite(item.xPercent) || item.xPercent! < 0 || item.xPercent! > 100 ||
      !Number.isFinite(item.yPercent) || item.yPercent! < 0 || item.yPercent! > 100 ||
      !/^#[0-9a-fA-F]{6}$/.test(item.backgroundColor ?? "") ||
      !/^#[0-9a-fA-F]{6}$/.test(item.textColor ?? "") ||
      !Number.isFinite(item.fontSize) || item.fontSize! < 20 || item.fontSize! > 100 ||
      (item.fadeMs !== undefined && (!Number.isFinite(item.fadeMs) || item.fadeMs < 0 || item.fadeMs > 1500)))
      throw new Error("Frase sobreposta inválida na posição " + (index + 1));
    return {...linkedFields(item),...(item.timelineLocked===true?{timelineLocked:true}:{}),...(item.linkedToCue===true?{linkedToCue:true}:{}),text:item.text.trim(),startSeconds:item.startSeconds!,endSeconds:item.endSeconds!,
      xPercent:item.xPercent!,yPercent:item.yPercent!,backgroundColor:item.backgroundColor!,
      textColor:item.textColor!,fontSize:item.fontSize!,...(item.fadeMs !== undefined ? {fadeMs:item.fadeMs} : {})};
  });
}
export function normalizeQuestionBoxes(value:unknown):VideoQuestionBox[] {
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>50)throw Error("Máximo de 50 caixinhas.");
 return value.map((item:VideoQuestionBox,index:number)=>{
  if(!item||typeof item.id!=="string"||!["instagram","bej","minimal","highlight","titleBand"].includes(item.preset)||
   typeof item.title!=="string"||item.title.length>160||typeof item.text!=="string"||item.text.length>2000||
   !Number.isFinite(item.startSeconds)||!Number.isFinite(item.endSeconds)||item.startSeconds<0||item.endSeconds<=item.startSeconds||
   [item.xPercent,item.yPercent,item.widthPercent,item.heightPercent,item.fadeMs,item.borderWidth,item.radius,item.opacity,item.titleSize,item.textSize,item.padding,item.titleBandHeightPercent??25].some(n=>!Number.isFinite(n))||
   item.xPercent<0||item.xPercent>100||item.yPercent<0||item.yPercent>100||
   item.widthPercent<10||item.widthPercent>100||item.heightPercent<5||item.heightPercent>100||
   item.fadeMs<0||item.fadeMs>1500||item.opacity<0||item.opacity>100||
   item.titleSize<12||item.titleSize>120||item.textSize<12||item.textSize>160||
   (item.titleBandHeightPercent??25)<10||(item.titleBandHeightPercent??25)>80||item.borderWidth<0||item.borderWidth>20||item.radius<0||item.radius>100||item.padding<0||item.padding>100||
   !["top","middle","bottom"].includes(item.titleVerticalAlign??"top")||![item.backgroundColor,item.titleColor,item.textColor,item.borderColor,item.titleBackgroundColor??item.backgroundColor].every(c=>typeof c==="string"&&/^#[0-9a-fA-F]{6}$/.test(c))||
   !["left","center","right"].includes(item.align)||typeof item.locked!=="boolean")
   throw Error("Caixinha inválida na posição "+(index+1));
  return {...item,titleBackgroundColor:item.titleBackgroundColor??item.backgroundColor,titleVerticalAlign:item.titleVerticalAlign??"top",titleBandHeightPercent:item.titleBandHeightPercent??25,title:item.title.trim(),text:item.text.trim()};
 });
}
export type SubtitleSafeArea = { preset: "legacy" | "universal" | "youtube" | "tiktok" | "instagram" | "custom"; bottomPercent: number; leftPercent?:number; rightPercent?:number; topPercent?:number };
export interface VideoProject {
  schemaVersion: 1;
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
  revision: number;
  /** Filename hint only: video is always stored on the MacBook. */
  localVideoFilename?: string;
  visualEffects?:VisualEffect[];
  transitionClips?:TransitionClip[];
  zoomClips?:ZoomClip[];
  imageOverlays?: VideoImageOverlay[];
  textOverlays?: VideoTextOverlay[];
  questionBoxes?: VideoQuestionBox[];
  timelineCuts?: {startSeconds:number;endSeconds:number}[];
  edgeFades?:Edges;
  finalMarks?:FinalMarks;
  finalManualCuts?: {startSeconds:number;endSeconds:number}[];
  silenceSettings?: {minSilence:number;minCut:number;margin:number};
  skipSilenceCuts?: boolean;
  silenceReview?: SilenceReview;
  correctedSubtitles?: (HighlightFields & {visible?:boolean;wordHighlight?:WordHighlight;timelineLocked?:boolean;isExample?:boolean;transitions?:LinkedTransitions;start:number;end:number;text:string;simultaneousText?:string;position?:"bottom"|"center"|"top";reverseStyle?:boolean;reverseBackgroundColor?:string;uppercase?:boolean;fontSize?:number})[];
  subtitleSafeArea?: SubtitleSafeArea;
  highlights: VideoHighlight[];
  cuts: VideoCut[];
  output: { aspectRatio: "9:16" | "16:9"; format: "mp4" };
}
export function extractHighlights(script: string): VideoHighlight[] {
  const found = new Set<string>();
  for (const match of script.matchAll(/\*([^*\n]+)\*/g)) {
    const text = match[1].trim();
    if (text) found.add(text);
  }
  return [...found].map(text => ({ text, startSeconds: null, endSeconds: null }));
}
export function normalizeTimelineCuts(value: unknown): {startSeconds:number;endSeconds:number}[] {
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>30)throw new Error("Lista de cortes inválida (máximo 30).");
  const unique=new Map<string,{startSeconds:number;endSeconds:number}>();
  for(const item of value){
    const cut=item as {startSeconds?:number;endSeconds?:number}|null;
    if(!cut||!Number.isFinite(cut.startSeconds)||!Number.isFinite(cut.endSeconds)||cut.startSeconds!<0||cut.endSeconds!<=cut.startSeconds!)
      throw new Error("Corte de linha do tempo inválido");
    unique.set(cut.startSeconds+":"+cut.endSeconds,{startSeconds:cut.startSeconds!,endSeconds:cut.endSeconds!});
  }
  const cuts=[...unique.values()].sort((a,b)=>a.startSeconds-b.startSeconds);
  if(cuts.some((cut,i)=>i>0&&cut.startSeconds<cuts[i-1].endSeconds))
    throw new Error("Existem cortes sobrepostos. Ajuste os intervalos antes de salvar.");
  return cuts;
}
export function normalizeFinalManualCuts(value: unknown): {startSeconds:number;endSeconds:number}[] {
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>100)throw new Error("Lista de cortes finais inválida (máximo 100).");
  const cuts=value.map((item,index)=>{
    const cut=item as {startSeconds?:number;endSeconds?:number}|null;
    if(!cut||!Number.isFinite(cut.startSeconds)||!Number.isFinite(cut.endSeconds)||cut.startSeconds!<0||cut.endSeconds!<=cut.startSeconds!)
      throw new Error("Corte final inválido na posição "+(index+1)+".");
    return {startSeconds:cut.startSeconds!,endSeconds:cut.endSeconds!};
  }).sort((a,b)=>a.startSeconds-b.startSeconds);
  const merged:typeof cuts=[];
  for(const cut of cuts){
    const last=merged[merged.length-1];
    if(last&&cut.startSeconds<=last.endSeconds)last.endSeconds=Math.max(last.endSeconds,cut.endSeconds);
    else merged.push({...cut});
  }
  return merged;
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
    usagePatternLocked: p.usagePatternLocked===true,
    usagePattern: typeof p.usagePattern === "string" ? p.usagePattern.slice(0, 300) : "",
    usagePatternStart: typeof p.usagePatternStart === "number" && Number.isFinite(p.usagePatternStart) && p.usagePatternStart >= 0 ? p.usagePatternStart : 0,
    usagePatternDuration: typeof p.usagePatternDuration === "number" && Number.isFinite(p.usagePatternDuration) && p.usagePatternDuration > 0 ? p.usagePatternDuration : 5,
    createdAt: p.createdAt as string, updatedAt: p.updatedAt as string,
    revision: typeof p.revision === "number" && Number.isInteger(p.revision) && p.revision >= 1 ? p.revision : 1,
    localVideoFilename: typeof p.localVideoFilename === "string" ? p.localVideoFilename.split(/[\\/]/).pop() : undefined,
    ...(p.visualEffects!==undefined?{visualEffects:validateEffects(p.visualEffects)}:{}),
    ...(p.transitionClips!==undefined?{transitionClips:validateTransitionClips(p.transitionClips)}:{}),
    ...(p.zoomClips!==undefined?{zoomClips:validateZooms(p.zoomClips)}:{}),
    imageOverlays: Array.isArray(p.imageOverlays) ? p.imageOverlays.map((value: unknown) => {
      if (!value || typeof value !== "object") throw new Error("Imagem inválida");
      const image = value as Partial<VideoImageOverlay>;
      if (typeof image.filename !== "string" || !/^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._ ()-]{0,199}\.(png|jpe?g|mp4|mov|webm)$/iu.test(image.filename) ||
          !Number.isFinite(image.startSeconds) || image.startSeconds! < 0 ||
          !Number.isFinite(image.durationSeconds) || image.durationSeconds! <= 0 || image.durationSeconds! > 600 ||
          !["top", "center", "bottom"].includes(image.position ?? "") ||
          !Number.isFinite(image.widthPercent) || image.widthPercent! < 10 || image.widthPercent! > 100 ||
          (image.layout !== undefined && !["overlay", "split", "element"].includes(image.layout)) ||
          (image.layout === "element" && (!/\.(png|mp4|mov|webm)$/i.test(image.filename) || !Number.isFinite(image.elementX) || image.elementX! < 0 || image.elementX! > 100 || !Number.isFinite(image.elementY) || image.elementY! < 0 || image.elementY! > 100 || !Number.isFinite(image.elementScale) || image.elementScale! < 5 || image.elementScale! > 500 || !Number.isFinite(image.elementOpacity) || image.elementOpacity! < 0 || image.elementOpacity! > 100)) ||
           (image.blurBackground !== undefined && typeof image.blurBackground !== "boolean") ||
          (image.featherPercent !== undefined && (!Number.isInteger(image.featherPercent) || image.featherPercent < 0 || image.featherPercent > 100)) ||
           (image.blurIntensity !== undefined && (!Number.isInteger(image.blurIntensity) || image.blurIntensity < 0 || image.blurIntensity > 100)) ||
          (image.chromaKey !== undefined && (typeof image.chromaKey !== "boolean" || !/\.(mp4|mov|webm)$/i.test(image.filename))) ||
          (image.audioMuted !== undefined && typeof image.audioMuted !== "boolean") ||
          [image.audioVolume,image.originalVolume].some(n=>n!==undefined&&(!Number.isInteger(n)||n<0||n>100)) ||
          (image.timelineEnabled !== undefined && typeof image.timelineEnabled !== "boolean") ||
          (image.timelineLocked !== undefined && typeof image.timelineLocked !== "boolean") ||
          (image.protectFromSilenceCuts !== undefined && typeof image.protectFromSilenceCuts !== "boolean") ||
        (image.layout === "split" && (!Number.isFinite(image.splitPercent) || image.splitPercent! < 20 || image.splitPercent! > 80 || !["top", "bottom", "left", "right"].includes(image.splitPosition ?? ""))))
        throw new Error("Configuração de imagem inválida");
      return { filename: image.filename, startSeconds: image.startSeconds!, durationSeconds: image.durationSeconds!,
        position: image.position!, widthPercent: image.widthPercent!,
        ...slideFields(image),
        ...sceneFields(image),
        ...linkedFields(image),
        ...(image.effects!==undefined?{effects:validateMotion(image.effects)}:{}),
        ...(image.layout ? {layout: image.layout} : {}),
         ...(image.layout === "element" ? {elementX:image.elementX!,elementY:image.elementY!,elementScale:image.elementScale!,elementOpacity:image.elementOpacity!} : {}),
        ...(image.blurBackground !== undefined ? {blurBackground: image.blurBackground} : {}),
         ...(image.featherPercent !== undefined ? {featherPercent: image.featherPercent} : {}),
         ...(image.blurIntensity !== undefined ? {blurIntensity: image.blurIntensity} : {}),
        ...(image.chromaKey!==undefined?{chromaKey:image.chromaKey}:{}),
        ...(image.audioMuted!==undefined?{audioMuted:image.audioMuted}:{}),
        ...(image.audioVolume!==undefined?{audioVolume:image.audioVolume}:{}),
        ...(image.originalVolume!==undefined?{originalVolume:image.originalVolume}:{}),
        ...(image.timelineEnabled !== undefined ? {timelineEnabled:image.timelineEnabled} : {}),
        ...(image.timelineLocked !== undefined ? {timelineLocked:image.timelineEnabled!==false && image.timelineLocked} : {}),
        ...(image.protectFromSilenceCuts !== undefined ? {protectFromSilenceCuts: image.protectFromSilenceCuts} : {}),
        ...(image.layout === "split" ? {splitPercent: image.splitPercent!, splitPosition: image.splitPosition!} : {}) };
    }) : [],
    skipSilenceCuts: p.skipSilenceCuts === true,
    silenceReview: validateSilenceReview(p.silenceReview),
    silenceSettings: (() => {
      if(p.silenceSettings===undefined)return {minSilence:0.55,minCut:2.0,margin:0.30};
      const settings=p.silenceSettings as Record<string,unknown>;
      if(!settings||typeof settings!=="object"||
        typeof settings.minSilence!=="number"||!Number.isFinite(settings.minSilence)||settings.minSilence<0.2||settings.minSilence>1.5||
        typeof settings.minCut!=="number"||!Number.isFinite(settings.minCut)||settings.minCut<0.1||settings.minCut>3||
        typeof settings.margin!=="number"||!Number.isFinite(settings.margin)||settings.margin<0.05||settings.margin>0.6)
        throw new Error("Parâmetros de silêncio inválidos");
      return {minSilence:settings.minSilence,minCut:settings.minCut,margin:settings.margin};
    })(),
    subtitleSafeArea: (() => {
      if (p.subtitleSafeArea === undefined) return undefined; // Existing projects keep original caption position.
      const a = p.subtitleSafeArea as Partial<SubtitleSafeArea>;
      if (!a || !["legacy","universal","youtube","tiktok","instagram","custom"].includes(a.preset ?? "") || !Number.isFinite(a.bottomPercent) || a.bottomPercent! < 10 || a.bottomPercent! > 40) throw new Error("Área segura de legendas inválida");
      const result:SubtitleSafeArea={preset:a.preset!,bottomPercent:a.bottomPercent!};
      for(const key of ["leftPercent","rightPercent","topPercent"] as const){
        const value=a[key];
        if(value===undefined)continue;
        if(!Number.isFinite(value)||value<0||value>(key==="rightPercent"?40:30))throw new Error("Margem de legenda inválida");
        result[key]=value;
      }
      return result;
    })(),
    correctedSubtitles: (() => {
      if(p.correctedSubtitles===undefined)return undefined;
      if(!Array.isArray(p.correctedSubtitles)||p.correctedSubtitles.length>10000)throw new Error("Legendas corrigidas inválidas");
      return p.correctedSubtitles.map((value:unknown)=>{
        const cue=value as {visible?:unknown;wordHighlight?:unknown;timelineLocked?:boolean;isExample?:boolean;start?:number;end?:number;text?:string;simultaneousText?:string;position?:"bottom"|"center"|"top";reverseStyle?:boolean;reverseBackgroundColor?:string;uppercase?:boolean;fontSize?:number}|null;
        if(!cue||typeof cue.start!=="number"||!Number.isFinite(cue.start)||cue.start<0||
          typeof cue.end!=="number"||!Number.isFinite(cue.end)||cue.end<=cue.start||
          typeof cue.text!=="string"||!cue.text.trim()||cue.text.length>500||/[\r\n]/.test(cue.text))
          throw new Error("Legenda corrigida inválida");
        if(cue.visible!==undefined && typeof cue.visible!=="boolean") throw new Error("Visibilidade de legenda inválida");
        if(cue.wordHighlight!==undefined && cue.wordHighlight!=="proportional") throw new Error("Destaque sincronizado inválido");
        if(cue.position!==undefined&&!["bottom","center","top"].includes(cue.position))throw new Error("Posição de legenda inválida");
         if(cue.reverseStyle!==undefined&&typeof cue.reverseStyle!=="boolean")throw new Error("Estilo reverso inválido");
         if(cue.reverseBackgroundColor!==undefined&&!/^#[0-9a-fA-F]{6}$/.test(cue.reverseBackgroundColor))throw new Error("Cor de fundo reverso inválida");
         if(cue.uppercase!==undefined&&typeof cue.uppercase!=="boolean")throw new Error("Maiúsculas inválidas");
         if(cue.fontSize!==undefined&&(!Number.isInteger(cue.fontSize)||cue.fontSize<28||cue.fontSize>88))throw new Error("Tamanho de fonte inválido");
         if(cue.simultaneousText!==undefined&&(typeof cue.simultaneousText!=="string"||cue.simultaneousText.length>500||/[\r\n]/.test(cue.simultaneousText)))throw new Error("Texto simultâneo inválido");
        return {...linkedFields(cue),...highlightFields(cue),...(cue.visible===false?{visible:false}:{}),...(cue.wordHighlight?{wordHighlight:cue.wordHighlight as WordHighlight}:{}),...(cue.timelineLocked===true?{timelineLocked:true}:{}),...(cue.isExample===true?{isExample:true}:{}),start:cue.start,end:cue.end,text:cue.text.trim(),...(cue.simultaneousText?.trim()?{simultaneousText:cue.simultaneousText.trim()}:{}),...(cue.position?{position:cue.position}:{}),...(cue.reverseStyle!==undefined?{reverseStyle:cue.reverseStyle}:{}),...(cue.reverseBackgroundColor?{reverseBackgroundColor:cue.reverseBackgroundColor}:{}),...(cue.uppercase!==undefined?{uppercase:cue.uppercase}:{}),...(cue.fontSize!==undefined?{fontSize:cue.fontSize}:{})};
      });
    })(),
    textOverlays: normalizeTextOverlays(p.textOverlays),
    questionBoxes: normalizeQuestionBoxes(p.questionBoxes),
    timelineCuts: normalizeTimelineCuts(p.timelineCuts),
    edgeFades:validateEdges(p.edgeFades),
    finalMarks: validateFinalMarks(p.finalMarks),
    finalManualCuts: normalizeFinalManualCuts(p.finalManualCuts),
    highlights: extractHighlights(p.script as string),
    cuts,
    output: { aspectRatio: p.output && typeof p.output === "object" && (p.output as {aspectRatio?:string}).aspectRatio === "16:9" ? "16:9" : "9:16", format: "mp4" }
  };
}
