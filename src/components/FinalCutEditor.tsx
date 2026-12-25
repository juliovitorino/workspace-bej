import {defaultStyle,type HighlightStyle} from "../../scripts/bej-word-timing.mjs";
import {pendingReview,reviewEdit} from "../../scripts/bej-mask-review.mjs";
import {changePose,editPose,keyCursor} from "../../scripts/bej-keyframe-edit.mjs";
import {BatchCaptions} from "./BatchCaptions";
import {scenePlan} from "../../scripts/bej-scenes.mjs";
import {useEditingTake} from "../features/recording/useEditingTake";
import {SilenceSliders,SilenceTools,type Settings} from "./SilenceControls";
import {TransitionBar,TransitionControls,type Seam} from "./TransitionControls";
import {FreeTransition} from "./FreeTransition";
import {clipOpacity,validateTransitionClips,type TransitionClip,type Edges,type Transition} from "../../scripts/bej-transitions.mjs";
import {validateZooms,type ZoomClip} from "../../scripts/bej-motion.mjs";
import {MotionProperties} from "./MotionProperties";
import {CaptionMargins} from "./CaptionMargins";
import type {SubtitleSafeArea} from "../services/videoProject";
import {VisualRender} from "./VisualRender";
import {CueProperties,type Cue,type ReviewPatch as CuePatch} from "./CueProperties";
type ReviewPatch=CuePatch & Pick<TrackProject,"questionBoxes"|"usagePattern"|"usagePatternStart"|"usagePatternDuration"|"usagePatternLocked">;
import type {SilenceReview,SilenceDecision} from "../../scripts/bej-silence-plan.mjs";
import { Speaker,videoBroll,Field,BrollProperties,BrollLock,TapeButton,LockIcon } from "./BrollProperties";
import {EffectProperties} from "./EffectProperties";
import {defaultRegion,validateEffects,type VisualEffect} from "../../scripts/bej-effects.mjs";
import {PhraseProperties} from "./PhraseProperties";
import {QuestionBoxFields} from "./QuestionBoxEditor";
import type {VideoQuestionBox} from "../services/videoProject";
import { duplicateBroll,copyPhrase,retimePhrase,ms,patchBroll,dragCue,dragTiming,validTiming,type Grip } from "./brollTiming";
import type { VideoImageOverlay } from "../services/videoProject";
import { CompositionPreview } from "./CompositionPreview";
import {LinkedControls,LinkedBar,type EditLink} from "./LinkedTransitions";
import {linkedClips} from "../../scripts/bej-transitions.mjs";
import { ownerItem,buildTracks,simulationPlan, tracks, type TrackProject,type FinalMarks, type SilenceAnalysis,type SilenceReport, type Block } from "./projectTracks";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { normalizeFinalManualCuts } from "../services/videoProject";
import { editorStyles } from "./finalCutStyles";

// Ephemeral adapter for the shared trim, drag and undo controls.
type Image=VideoImageOverlay&{visual?:VisualEffect;free?:TransitionClip};
type Cut = {startSeconds:number; endSeconds:number};
type Edit = {cuts:Cut[]; splits:number[]};
type Media = {captions?:{cues?:Cue[];label?:string;warning?:string};captionStatus?:string;analysis?:SilenceAnalysis;silenceReport?:SilenceReport;reused?:boolean; source:string; duration:number; frames:number[]; peaks:number[]; step:number; thumbs:string[]};
type Props = {onSettings?:(settings:Settings)=>void;onSkipSilences?:(skip:boolean)=>void;edgeFades?:Edges;onEdges?:(edges?:Edges)=>void;onArea?:(a:SubtitleSafeArea)=>void;originalMarks?:FinalMarks; intentionId:string; onClose:()=>void} & (
  | {original:true; recoverCaptions?:boolean; transcript?:Cue[]; onMarks:(value?:FinalMarks)=>void; onSilences:(value?:SilenceReview)=>void; onReview:(patch:ReviewPatch)=>void; project:TrackProject; cuts?:never; onChange?:never; onJson:()=>boolean; onImages:(images:VideoImageOverlay[],clips:ZoomClip[],transitions:TransitionClip[],effects:VisualEffect[])=>void}
  | {original?:false; onMarks?:never; onSilences?:never; onReview?:never; onImages?:never; project?:never; cuts:Cut[]; onChange:(cuts:Cut[])=>void; onJson:()=>boolean}
);
const noCuts:Cut[]=[];
const studio="http://127.0.0.1:4789";
const examplesFilter=-2;
const rulerHeight=24;
const clock=(time:number)=>new Date(Math.round(time*1000)).toISOString().slice(11,23);
const contains=(c:Cut,t:number)=>c.startSeconds<=t && t<c.endSeconds;
const message=(error:unknown)=>error instanceof Error?error.message:"Falha no Studio local.";

async function post<T>(route:string,body:object):Promise<T>{
  const response=await fetch(studio+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok||!data.ok) throw Error(data.error||"Reinicie o servidor local do Studio.");
  return data;
}

export function FinalCutEditor(props:Props){
  const latest=useRef(props);
  latest.current=props;
  const dialog=useRef<HTMLDialogElement>(null);
  const [media,setMedia]=useState<Media>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    // Wait for the committed mount before starting a potentially expensive job.
    let alive=true;
    const timer=setTimeout(()=>{
      post<Media>(props.original?"/prepare-original-editor":"/prepare-final-editor",{intentionId:props.intentionId,
          recoverCaptions:props.original&&props.recoverCaptions})
        .then(data=>{
          if(!alive)return;
          const current=latest.current;
          if(current.original&&current.recoverCaptions&&!current.project.correctedSubtitles?.length){
            const {cues,label,warning}=data.captions??{};
            const recovered=cues??(!warning?current.transcript:undefined);
            if(recovered?.length){
              current.onReview({correctedSubtitles:recovered});
              data.captionStatus=recovered.length+(recovered.length===1?" legenda recuperada":" legendas recuperadas")+" · "+(label??"transcrição original")+". Confira os tempos antes de salvar.";
            }else data.captionStatus=warning;
          }
          setMedia(data);
        })
        .catch(e=>{if(alive)setError(message(e));});
    },0);
    return ()=>{alive=false;clearTimeout(timer);node.close();};
  },[props.intentionId,props.original]);
  return createPortal(<dialog ref={dialog} className="bej-final" aria-label={props.original?"Editor visual da gravação original":"Editor de cortes finais"}
    onCancel={e=>{e.preventDefault();if(!busy)props.onClose();}} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    <style>{editorStyles}</style>
    <header><strong>BEJ　/　{props.original?"Editor visual · Experimental":"Cortes finais"}</strong><span>{props.original?"Gravação original · Legendas e B-roll":"pilula-editado.mp4"}</span>
      <button disabled={busy} onClick={props.onClose}>Voltar ao Studio ×</button></header>
    {media?<Timeline {...props} media={media} busy={busy} setBusy={setBusy}/>:
      <p role="status">{error||"Preparando vídeo, miniaturas e forma de onda… A primeira abertura pode demorar."}</p>}
  </dialog>,document.body);
}

function CaptionEye({hidden}:{hidden:boolean}){
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{flex:"none",pointerEvents:"none"}}>
    <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
    {hidden&&<path d="M3 3L21 21" strokeWidth="3"/>}
  </svg>;
}

function frameAt(frames:number[],t:number){
  let l=0,r=frames.length;
  while(l+1<r){
    const mid=(l+r)>>1;
    if(frames[mid]<=t)l=mid;else r=mid;
  }
  return l;
}

function Wave({peaks,left,width,scale}:{peaks:number[];left:number;width:number;scale:number}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const ctx=canvas.current!.getContext("2d")!;
    ctx.clearRect(0,0,width,58);
    ctx.fillStyle="#5dd9c9";
    for(let x=0;x<width;x++){
      let peak=0;
      const end=Math.min(peaks.length,Math.ceil((x+left+1)*100/scale));
      for(let i=Math.floor((x+left)*100/scale);i<end;i++)peak=Math.max(peak,peaks[i]);
      const h=Math.max(1,Math.sqrt(peak/128)*28);
      ctx.fillRect(x,29-h,1,h*2);
    }
  },[peaks,left,width,scale]);
  return <canvas ref={canvas} width={width} height={58} style={{left}}/>;
}

function Timeline({onSettings,onSkipSilences,edgeFades,onEdges,onArea,media,originalMarks,original,project:baseProject,onMarks,onSilences,onReview,onImages:commitMedia,cuts=noCuts,onChange,intentionId,onJson,busy,setBusy}:Props & {media:Media;busy:boolean;setBusy:(b:boolean)=>void}){
  const {duration,frames,source,thumbs,step,peaks}=media;
  const times=useMemo(()=>[...frames.filter(t=>t>=0&&t<duration),duration],[frames,duration]);
  const video=useRef<HTMLVideoElement>(null);
  const strip=useRef<HTMLDivElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const sidebarKey="bej-visual-editor-sidebar-expanded";
  const [widePanel,setWidePanel]=useState(()=>{
    try{return original&&localStorage.getItem(sidebarKey)==="1";}catch{return false;}
  });
  const panelLabel=widePanel?"Recolher painel de propriedades":"Expandir painel de propriedades";
  const [width,setWidth]=useState(1),[left,setLeft]=useState(0),[zoom,setZoom]=useState(1);
  const [composition,setComposition]=useState(true);
  const [guides,setGuides]=useState(false);
  const [time,setTime]=useState(0),[playing,setPlaying]=useState(false);
  const screen=useRef<HTMLDivElement>(null);
  const expandButton=useRef<HTMLButtonElement>(null);
  const [expanded,setExpanded]=useState(false);
  const [controls,setControls]=useState(true);
  const hideTimer=useRef<number|undefined>(undefined);
  const revealControls=useCallback(()=>{
    setControls(true);
    window.clearTimeout(hideTimer.current);
    if(expanded&&playing)hideTimer.current=window.setTimeout(()=>setControls(false),3000);
  },[expanded,playing]);
  useEffect(()=>{
    revealControls();
    return ()=>window.clearTimeout(hideTimer.current);
  },[revealControls]);
  function collapse(){
    setExpanded(false);
    expandButton.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(!expanded)return;
    function changed(){
      if(document.fullscreenElement!==screen.current)collapse();
    }
    document.addEventListener("fullscreenchange",changed);
    return ()=>document.removeEventListener("fullscreenchange",changed);
  },[expanded]);
  function exitScreen(){
    if(document.fullscreenElement===screen.current)void document.exitFullscreen().catch(collapse);
    else collapse();
  }
  function enterScreen(){
    const node=screen.current!;
    setExpanded(true);
    node.focus({preventScroll:true});
    // Keep a viewport-sized player when native fullscreen is unavailable.
    if(document.fullscreenEnabled)void node.requestFullscreen().catch(()=>{});
    if(video.current?.paused)toggle();
  }
  const [skip,setSkip]=useState(false),[loop,setLoop]=useState(false);
  const [mark,setMark]=useState<number>(),[selection,select]=useState<Cut>();
  const [status,notify]=useState(media.captionStatus??"");
  const [splits,setSplits]=useState<number[]>([]);
  const past=useRef<Edit[]>([]),future=useRef<Edit[]>([]);
  const [drag,setDrag]=useState<{index:number;cut:Cut}>();
  const [snap,setSnap]=useState(false);
  const [draft,setDraft]=useState<Image[]>();
  const [cueDraft,setCueDraft]=useState<Cue>();
  const cueDrag=useRef<{id:number;index:number;x:number;scale:number;time:number;grip:Grip;targets:number[];
    pattern?:boolean;phrase?:number;question?:number;initial:Cue;next?:Cue}|undefined>(undefined);
  const [silenceDraft,setSilenceDraft]=useState<SilenceReview>();
  const silenceDrag=useRef<{id:number;block:Block;x:number;scale:number;time:number;side:"start"|"end";next?:SilenceReview}|undefined>(undefined);
  // Order matches the overlay indices assigned by buildTracks.
  const mediaCount=baseProject?.imageOverlays?.length??0;
  function splitMedia(list:Image[]){
    const other=list.slice(mediaCount);
    const zoomClips=other.filter(v=>!v.free&&!v.visual).map(({startSeconds,durationSeconds,effects,timelineLocked})=>
      ({startSeconds,durationSeconds,timelineLocked,effects:effects??{}}));
    const transitionClips=other.flatMap(({free,startSeconds,durationSeconds,timelineLocked})=>
      free?[{...free,startSeconds,durationSeconds,timelineLocked}]:[]);
    const visualEffects=other.flatMap(({visual,startSeconds,durationSeconds,timelineLocked})=>
      visual?[{...visual,startSeconds,durationSeconds,timelineLocked:!!timelineLocked}]:[]);
    return {imageOverlays:list.slice(0,mediaCount),zoomClips,transitionClips,visualEffects};
  }
  const onImages=commitMedia?(list:Image[])=>{
    const {imageOverlays,zoomClips,transitionClips,visualEffects}=splitMedia(list);
    commitMedia(imageOverlays,zoomClips,transitionClips,visualEffects);
  }:undefined;
  const project=useMemo(()=>{
    if(!baseProject)return;
    if(silenceDraft)return {...baseProject,silenceReview:silenceDraft};
    if(draft)return {...baseProject,...splitMedia(draft)};
    if(cueDraft&&cueDrag.current){
      const phrase=cueDrag.current.phrase;
      const question=cueDrag.current.question;
      if(question!==undefined)return {...baseProject,questionBoxes:baseProject.questionBoxes?.map((v,i)=>i===question?{...v,startSeconds:cueDraft.start,endSeconds:cueDraft.end}:v)};
      if(phrase!==undefined)return {...baseProject,textOverlays:baseProject.textOverlays?.map((v,i)=>
        i===phrase?retimePhrase(v,cueDraft.start,cueDraft.end):v)};
      if(cueDrag.current.pattern)return {...baseProject,usagePatternStart:cueDraft.start,usagePatternDuration:ms(cueDraft.end-cueDraft.start)};
      const index=cueDrag.current.index;
      return {...baseProject,correctedSubtitles:baseProject.correctedSubtitles?.map((v,i)=>i===index?cueDraft:v)};
    }
    return baseProject;
  },[baseProject,draft,cueDraft,silenceDraft]);
  const images:Image[]=[...(project?.imageOverlays??[]),...(project?.zoomClips??[]).map(z=>({
    ...z,filename:"",widthPercent:100,position:"center" as const})),
    ...(project?.transitionClips??[]).map(free=>({free,timelineLocked:free.timelineLocked,startSeconds:free.startSeconds,durationSeconds:free.durationSeconds,
      filename:"",widthPercent:100,position:"center" as const})),
    ...(project?.visualEffects??[]).map(visual=>({visual,timelineLocked:visual.timelineLocked,startSeconds:visual.startSeconds,
      durationSeconds:visual.durationSeconds,filename:"",widthPercent:100,position:"center" as const}))];
  const firstTransition=mediaCount+(project?.zoomClips?.length??0);
  const firstEffect=firstTransition+(project?.transitionClips?.length??0);
  const [drawRegion,setDrawRegion]=useState<number>();
  const [simulateEffects,setSimulateEffects]=useState(true);
  const [simulateTransitions,setSimulateTransitions]=useState(true);
  const attached=useMemo(()=>linkedClips(project??{},duration),[project,duration]);
  const clips=useMemo(()=>[...project?.transitionClips??[],...attached],[project?.transitionClips,attached]);
  const mediaBase=studio+"/images/"+encodeURIComponent(intentionId)+"/";
  const [streams,setStreams]=useState<Record<string,boolean>>({});
  const filenames=JSON.stringify([...new Set(project?.imageOverlays?.filter(videoBroll).map(v=>v.filename))]);
  useEffect(()=>{
    const controller=new AbortController();
    const files:string[]=JSON.parse(filenames);
    void (async()=>{
      for(const file of files){
        const url=mediaBase+encodeURIComponent(file);
        try{
          const response=await fetch(url+"?audio=1",{signal:controller.signal});
          if(response.ok){
            const {audio}=await response.json();
            setStreams(old=>({...old,[url]:audio}));
          }
        }catch{if(controller.signal.aborted)return;}
      }
    })();
    return ()=>controller.abort();
  },[mediaBase,filenames]);
  const transitionGain=composition&&simulateTransitions?clips.reduce((gain,clip)=>
    clip.audio?gain*(1-clipOpacity(clip,time)):gain,1):1;
  const originalGain=composition?(project?.imageOverlays??[]).reduce((gain,item)=>
    !item.scene&&item.timelineEnabled!==false&&item.audioMuted===false&&streams[mediaBase+encodeURIComponent(item.filename)]&&
    time>=item.startSeconds&&time<item.startSeconds+item.durationSeconds?
    Math.min(gain,(item.originalVolume??100)/100):gain,1):1;
  const volume=useRef<number|undefined>(undefined);
  useLayoutEffect(()=>{
    const player=video.current;
    if(!player)return;
    const gain=transitionGain*originalGain;
    if(gain<1){
      volume.current??=player.volume;
      player.volume=volume.current*gain;
    }else if(volume.current!==undefined){
      player.volume=volume.current;volume.current=undefined;
    }
  },[transitionGain,originalGain]);
  type Change={index:number;before:Image[];after:Image[]};
  type Mark=FinalMarks["intervals"][number];
  const marks=baseProject?.finalMarks?.source===source?baseProject.finalMarks.intervals:[];
  const [drawing,setDrawing]=useState<"cue"|"cut">();
  const drawTrack=drawing==="cue"?0:4;
  const focusNewCue=useRef(false);
  const [markDraft,setMarkDraft]=useState<Mark>();
  const markDrag=useRef<{id:number;x:number;time:number;index:number;row:number;initial:Mark;grip:Grip|"draw";next?:Mark}|undefined>(undefined);
  type Action=Change|{edges:true;before?:Edges;after?:Edges}|{marks:true;before:Mark[];after:Mark[];index:number}|{silence:true;before?:SilenceReview;after?:SilenceReview;start:number}|{review:true;before:ReviewPatch;after:ReviewPatch;from?:number;to?:number;group?:symbol};
  const [cueIndex,setCueIndex]=useState<number>();
  const [audition,setAudition]=useState<{start:number;end:number;repeat:boolean;words?:boolean;effect?:boolean;parts?:Block["parts"]}>();
  const history=useRef<{past:Action[];future:Action[]}>({past:[],future:[]});
  const [editing,setEditing]=useState<number>();
  useEffect(()=>{if(drawRegion!==editing)setDrawRegion(undefined);},[editing,drawRegion]);
  type Gesture={index:number;before:Image[];after:Image[];time:number;
    pointer?:{id:number;x:number;grip:Grip;targets:number[];moved:boolean}};
  const gesture=useRef<Gesture|undefined>(undefined);
  const [analysis,setAnalysis]=useState(media.analysis);
  const [report,setReport]=useState(media.silenceReport);
  const [hideSilences,setHideSilences]=useState(false);
  const silencePanel=useRef<HTMLDetailsElement>(null);
  const [analyzing,setAnalyzing]=useState(false);
  const model=useMemo(()=>project?buildTracks(project,duration,source,report,analysis,hideSilences):null,
    [project,duration,source,report,analysis,hideSilences]);
  const [simulateManual,setSimulateManual]=useState(false);
  const [simulateSilences,setSimulateSilences]=useState(false);
  const [simulateFinals,setSimulateFinals]=useState(false);
  const plan=useMemo(()=>simulationPlan(model,duration,simulateManual,simulateSilences,simulateFinals),
    [model,duration,simulateManual,simulateSilences,simulateFinals]);
  const withFinalMarks=useMemo(()=>marks.length&&model?.stats?
    simulationPlan(model,duration,true,true,true).remaining:undefined,[model,duration,marks.length]);
  const simulated=plan.ranges.length>0;
  const hasManual=model?.items.some(item=>item.track===4&&item.finalIndex===undefined);
  const hasSilence=!!model?.stats?.candidates.length;
  const [questionStyle,setQuestionStyle]=useState<Partial<VideoQuestionBox>|null>(null);
  const [captionBrush,setCaptionBrush]=useState<HighlightStyle>();
  const [paintQuestions,setPaintQuestions]=useState<"once"|"multiple"|null>(null);
  useEffect(()=>{
    if(!paintQuestions&&!captionBrush)return;
    const cancel=(e:KeyboardEvent)=>{if(e.key==="Escape"){setPaintQuestions(null);setCaptionBrush(undefined);}};
    window.addEventListener("keydown",cancel);
    return ()=>window.removeEventListener("keydown",cancel);
  },[paintQuestions,captionBrush]);
  const [picked,setPicked]=useState<number>();
  const [target,setTarget]=useState<Block>();
  const [markIndex,setMarkIndex]=useState<number>();
  const [batch,setBatch]=useState<Set<number>>(new Set());
  const [box,setBox]=useState<{left:number;top:number;width:number;height:number}>();
  const marquee=useRef<{id:number;x:number;y:number;previous:Set<number>}|null>(null);
  const [crosshair,setCrosshair]=useState(false);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>setCrosshair(e.shiftKey);
    const reset=()=>setCrosshair(false);
    window.addEventListener("keydown",key);window.addEventListener("keyup",key);window.addEventListener("blur",reset);
    return ()=>{window.removeEventListener("keydown",key);window.removeEventListener("keyup",key);window.removeEventListener("blur",reset);};
  },[]);
  function clearBatch(){
    const drag=marquee.current;
    marquee.current=null;setBox(undefined);setBatch(new Set());
    if(drag&&strip.current?.hasPointerCapture(drag.id))strip.current.releasePointerCapture(drag.id);
  }
  function setSelected(id?:number){
    if(id!==undefined&&batch.size)clearBatch();
    const block=id===undefined?undefined:model?.items[id];
    setTarget(block?.track===3||block?.linked||block?.phrase!==undefined||block?.question!==undefined?block:undefined);
    setPicked(id);setMarkIndex(id===undefined?undefined:model?.items[id]?.finalIndex);
  }
  const anchored=target?model?.items.findIndex(b=>{
    const a=target.linked?.owner??target,c=b.linked?.owner??b;
    return b.linked?.side===target.linked?.side&&a.track===c.track&&a.cue===c.cue&&a.overlay===c.overlay&&a.phrase===c.phrase&&a.question===c.question;
  }):picked;
  const selected=cueIndex!==undefined?model?.items.findIndex(item=>item.cue===cueIndex):editing===undefined?(markIndex===undefined?anchored:model?.items.findIndex(b=>b.finalIndex===markIndex)):model?.items.findIndex(item=>item.overlay===editing);
  const [filter,setFilter]=useState(-1);
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(80);
  const list=useRef<HTMLElement>(null);
  const stack=useRef<HTMLDivElement>(null);
  const active=selected===undefined?undefined:model?.items[selected];
  const editingImage=editing===undefined?undefined:images[editing];
  const properties=useRef<HTMLElement>(null);
  const [projectTab,setProjectTab]=useState(false);
  const showProject=(!active&&!batch.size)||projectTab;
  useLayoutEffect(()=>setProjectTab(false),[editing,picked,cueIndex,markIndex,target]);
  useLayoutEffect(()=>{
    if(properties.current)properties.current.scrollTop=0;
  },[editing,picked,cueIndex,markIndex,showProject]);
  const matches=useMemo(()=>model?.items.map((item,id)=>({item,id})).filter(({item})=>
    (filter===examplesFilter?item.isExample:filter===-1||filter===item.track)&&item.label.toLowerCase().includes(query.trim().toLowerCase()))??[],
    [model,filter,query]);
  const scale=width*zoom/duration;
  const [renderOpen,setRenderOpen]=useState(false);
  const [checkError,setCheckError]=useState("");
  async function openRender(){
    if(!project||analyzing||renderOpen)return;
    sceneVideo.current?.pause();video.current?.pause();setAudition(undefined);
    setCheckError("");setRenderOpen(true);
    if(project.skipSilenceCuts||model?.stats||!project.silenceSettings)return;
    setAnalyzing(true);
    try{
      const result=await post<{analysis:SilenceAnalysis}>("/analyze-silences",{
        intentionId,source,minSilence:project.silenceSettings.minSilence});
      setAnalysis(result.analysis);
    }catch(e){setCheckError(message(e));}
    finally{setAnalyzing(false);}
  }
  async function clearSilences(){
    if(analyzing||!onSilences||!window.confirm("Limpar a análise, as decisões e as transições de silêncio desta produção? Os outros elementos e cortes serão mantidos. Se a supressão estiver ativa, gerar o vídeo fará uma nova análise."))return;
    video.current?.pause();setAudition(undefined);setAnalyzing(true);setBusy(true);
    try{
      await post("/clear-silences",{intentionId,source});
      setAnalysis(undefined);setReport(undefined);onSilences(undefined);setSilenceDraft(undefined);
      setSimulateSilences(false);
      if(active?.track===5)setSelected(undefined);
      if(filter===5)setFilter(-1);
      for(const key of ["past","future"] as const)
        history.current[key]=history.current[key].filter(action=>!("silence" in action));
      notify("Fita de silêncios limpa. Exporte o JSON para guardar a alteração.");
    }catch(e){notify(message(e));}
    finally{setAnalyzing(false);setBusy(false);}
  }
  function showSilencePanel(){
    setProjectTab(true);
    if(silencePanel.current)silencePanel.current.open=true;
    if(properties.current)properties.current.scrollTop=0;
  }
  async function analyzeSilences(force=false){
    if(analyzing||!project?.silenceSettings)return;
    video.current?.pause();setAudition(undefined);setAnalyzing(true);notify("Analisando o áudio da gravação original…");
    try{
      const result=await post<{analysis:SilenceAnalysis;reused:boolean}>("/analyze-silences",{
        intentionId,source,force,minSilence:project.silenceSettings.minSilence});
      setHideSilences(false);setAnalysis(result.analysis);setSelected(undefined);setEditing(undefined);setCueIndex(undefined);
      setFilter(5);setQuery("");setLimit(80);
      requestAnimationFrame(()=>{
        if(stack.current)stack.current.scrollTop=stack.current.scrollHeight;
        if(properties.current)properties.current.scrollTop=0;
        if(list.current)list.current.scrollTop=0;
      });
      notify((result.reused?"Análise reutilizada":force?"Silêncios reanalisados":"Análise concluída")+" · "+result.analysis.intervals.length+" pausas detectadas.");
    }catch(e){notify(message(e));}
    finally{setAnalyzing(false);}
  }
  function pick(item:Block,id:number,fromStrip=false){
    // Always select the clicked item, even when the format painter is active.
    // Otherwise the destination sidebar remains stuck on the source question box.
    setProjectTab(false);setSelected(id);setEditing(item.overlay);setCueIndex(item.cue);
    if(captionBrush){
      setCaptionBrush(undefined);
      const cues=project?.correctedSubtitles;
      if(item.cue!==undefined&&cues){
        if(cues[item.cue].timelineLocked){notify("Destrave a legenda para aplicar o estilo.");return;}
        review({correctedSubtitles:cues.map((c,i)=>i===item.cue?{...c,wordHighlight:"proportional",highlightStyle:captionBrush}:c)},item.cue);
        return;
      }
    }
    if(paintQuestions){
      if(item.question!==undefined&&questionStyle){
        if(questions[item.question]?.locked){
          notify("Caixinha selecionada. Destrave-a para aplicar o estilo.");
        }else{
          pasteQuestionStyle(item.question);
          if(paintQuestions==="once")setPaintQuestions(null);
        }
      }else notify("Selecione uma caixinha para aplicar o pincel. Esc cancela.");
      return;
    }
    if(item.offTape)return;
    seek(item.start);
    if(fromStrip){
      setFilter(-1);setQuery("");setLimit(Math.max(80,id+1));
      requestAnimationFrame(()=>list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:"nearest"}));
    }else if(stack.current&&scroll.current&&model){
      // Keep the start visible even when the block is wider than the viewport.
      const node=scroll.current;
      const span=(Math.min(duration,item.end)-item.start)*scale;
      const inset=Math.max(node.clientWidth*.05,(node.clientWidth-span)/2);
      node.scrollLeft=Math.max(0,item.start*scale-inset);
      setLeft(node.scrollLeft);
      const y=model.offsets[item.track]+(item.track>=8?extraLane:0)+item.row*29;
      if(y<stack.current.scrollTop+rulerHeight||y+29>stack.current.scrollTop+stack.current.clientHeight)
        stack.current.scrollTop=y-stack.current.clientHeight/2;
    }
  }
  function saveImages(change:Change){
    if(!onImages||JSON.stringify(change.before)===JSON.stringify(change.after))return;
    const item=change.after[change.index];
    if(item?.visual&&change.before.length===change.after.length){
      const visual=reviewEdit(change.before[change.index]?.visual,{
        ...item.visual,startSeconds:item.startSeconds,durationSeconds:item.durationSeconds
      });
      change={...change,after:change.after.map((entry,i)=>i===change.index?{...entry,visual}:entry)};
    }
    try{
      const next=splitMedia(change.after);
      validateZooms(next.zoomClips);
      validateTransitionClips(next.transitionClips);
      validateEffects(next.visualEffects,duration);
    }catch(e){notify(message(e));return;}
    history.current.past.push(change);
    if(history.current.past.length>100)history.current.past.shift();
    history.current.future=[];
    onImages(change.after);
    notify((change.index>=firstTransition?"Efeito":change.index>=mediaCount?"Zoom":"B-roll")+" atualizado no Studio. Exporte o JSON para guardar as alterações.");
  }
  function review(after:ReviewPatch,to?:number,group?:symbol){
    if(!project||!onReview)return;
    const before:ReviewPatch={};
    if(after.usagePattern!==undefined)before.usagePattern=project.usagePattern??"";
    if(after.usagePatternLocked!==undefined)before.usagePatternLocked=!!project.usagePatternLocked;
    if(after.usagePatternStart!==undefined){
      before.usagePatternStart=baseProject?.usagePatternStart??0;
      before.usagePatternDuration=baseProject?.usagePatternDuration??5;
    }
    if(after.correctedSubtitles)before.correctedSubtitles=baseProject?.correctedSubtitles??[];
    if(after.imageOverlays)before.imageOverlays=project.imageOverlays??[];
    if(after.textOverlays)before.textOverlays=baseProject?.textOverlays??[];
    if(after.questionBoxes)before.questionBoxes=baseProject?.questionBoxes??[];
    if(after.timelineCuts)before.timelineCuts=project.timelineCuts;
    const {past}=history.current;
    const last=past[past.length-1];
    if(group&&last&&"review" in last&&last.group===group)last.after=after;
    else past.push({review:true,before,after,from:cueIndex,to,group});
    if(past.length>100)past.shift();
    history.current.future=[];
    onReview(after);setSelected(undefined);setEditing(undefined);setCueIndex(to);
    const c=to===undefined?undefined:after.correctedSubtitles?.[to];
    const activating=c?.wordHighlight && to!==undefined && !project.correctedSubtitles?.[to]?.wordHighlight;
    if(activating)setComposition(true);
    if(c&&(activating||cueIndex===undefined||c.start!==project.correctedSubtitles?.[cueIndex]?.start||time<c.start||time>=c.end||audition))seek(c.start);
    notify("Revisão atualizada no Studio. Exporte o JSON para guardar as alterações.");
  }
  function duplicateMedia(index:number,atPlayhead:boolean){
    const items=project?.imageOverlays;
    if(!items?.[index]||draft||gesture.current)return;
    const start=atPlayhead?time:ms(items[index].startSeconds+items[index].durationSeconds);
    try{
      const imageOverlays=duplicateBroll(items,index,start,duration);
      review({imageOverlays});
      setEditing(items.length);
      setFilter(-1);setQuery("");setLimit(Math.max(80,(model?.items.length??0)+1));
      seek(start);
      notify("Nova ocorrência em "+clock(start)+". A mídia original foi mantida.");
      requestAnimationFrame(()=>list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:"nearest"}));
    }catch(e){notify(message(e));}
  }
  function insertCue(range:Mark){
    const current=baseProject?.correctedSubtitles??[];
    if(current.length>=10000)return notify("Limite de 10.000 legendas.");
    const cue:Cue={...range,text:""};
    const correctedSubtitles=[...current,cue].sort((a,b)=>a.start-b.start);
    const index=correctedSubtitles.indexOf(cue);
    focusNewCue.current=true;
    review({correctedSubtitles},index);
    seek(cue.start);
    setFilter(0);setQuery("");setLimit(Math.max(80,index+1));
    notify("Digite o texto da nova legenda. Exporte o JSON para guardá-la.");
  }
  useLayoutEffect(()=>{
    if(!focusNewCue.current||active?.cue===undefined||!model)return;
    focusNewCue.current=false;
    const field=properties.current?.querySelector<HTMLTextAreaElement>(".fc-cue textarea");
    field?.focus({preventScroll:true});
    field?.scrollIntoView({block:"nearest"});
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:"nearest"});
    const y=model.offsets[0]+active.row*29;
    const node=stack.current;
    if(node&&(y<node.scrollTop+rulerHeight||y+29>node.scrollTop+node.clientHeight))node.scrollTop=y-node.clientHeight/2;
  },[active,model]);
  function removeCue(index:number){
    const correctedSubtitles=baseProject?.correctedSubtitles?.filter((_,i)=>i!==index)??[];
    video.current?.pause();setAudition(undefined);
    review({correctedSubtitles});
    notify("Legenda excluída. O vídeo e os demais elementos foram mantidos.");
  }
  const [blankPattern,setBlankPattern]=useState<string>();
  const patternGroup=useRef<symbol>(Symbol());
  function selectPattern(){
    setEditing(undefined);setCueIndex(undefined);
    setSelected(model?.items.findIndex(b=>b.track===3));
    setProjectTab(false);
  }
  function patternTime(start:number,end:number){
    if(project?.usagePatternLocked)return;
    const length=ms(end-start);
    if(!Number.isFinite(length)||start<0||end>duration+.0005||length<.01||length>120){
      notify("Use um intervalo dentro da gravação, de 0,01 a 120 segundos.");return;
    }
    review({usagePatternStart:ms(start),usagePatternDuration:length});
    selectPattern();
  }
  function patternLock(){
    const locked=!!project?.usagePatternLocked;
    const label=(locked?"Destravar":"Travar")+" tempos do padrão";
    return <button className="fc-lock" title={label} aria-label={label} aria-pressed={locked}
      onClick={()=>{review({usagePatternLocked:!locked});selectPattern();}}>
      <LockIcon locked={locked}/>
    </button>;
  }
  const phrases=project?.textOverlays??[];
  const questions=project?.questionBoxes??[];
  const questionStyleKeys=["preset","xPercent","yPercent","widthPercent","heightPercent","fadeMs","backgroundColor","titleColor","textColor","borderColor","borderWidth","radius","opacity","titleSize","textSize","padding","align","titleBackgroundColor","titleVerticalAlign","titleBandHeightPercent"] as const;
  function copyQuestionStyle(index:number,paint:"once"|"multiple"|null=null){
    const source=questions[index];if(!source)return;
    const style:Partial<VideoQuestionBox>={};
    for(const key of questionStyleKeys)Object.assign(style,{[key]:source[key]});
    setQuestionStyle(style);setPaintQuestions(paint);
    notify(paint?"Pincel ativo: selecione a caixinha de destino. Esc cancela.":"Estilo da caixinha copiado.");
  }
  function pasteQuestionStyle(index:number){
    const dest=questions[index];
    if(!questionStyle||!dest)return;
    if(dest.locked){notify("Destrave a caixinha antes de aplicar o estilo.");return;}
    changeQuestion(index,questionStyle);
    notify("Estilo aplicado; título, texto, tempos e bloqueio preservados.");
  }

  function changeQuestion(index:number,patch:Partial<(typeof questions)[number]>){
    review({questionBoxes:questions.map((v,i)=>i===index?{...v,...patch}:v)});
    const selectedQuestion=model?.items.findIndex(b=>b.question===index);
    if(selectedQuestion!==undefined&&selectedQuestion>=0)setSelected(selectedQuestion);
  }
  const occurrence=useMemo(()=>{
    const groups=new Map<string,number[]>();
    for(const b of model?.items??[])if(b.phrase!==undefined){
      const group=groups.get(b.label)??[];
      group.push(b.phrase);groups.set(b.label,group);
    }
    const numbers=new Map<number,string>();
    for(const group of groups.values())if(group.length>1)
      group.forEach((id,i)=>numbers.set(id,(i+1)+"/"+group.length));
    return numbers;
  },[model]);
  function selectPhrase(index:number){
    const block=model?.items.find(b=>b.phrase===index);
    setSelected(undefined);setEditing(undefined);setCueIndex(undefined);setProjectTab(false);
    setTarget(block??{track:2,phrase:index,start:0,end:0,row:0,label:"",detail:""});
  }
  function changePhrase(index:number,next:typeof phrases[number],group?:symbol){
    review({textOverlays:phrases.map((v,i)=>index===i?next:v)},undefined,group);
    selectPhrase(index);
  }
  function duplicatePhrase(index:number){
    if(phrases.length>=50)return notify("Máximo de 50 frases.");
    const next=copyPhrase(phrases[index],time,duration);
    if(!next)return notify("A cópia ultrapassaria o fim da gravação. Antecipe a agulha.");
    review({textOverlays:[...phrases,next]});
    selectPhrase(phrases.length);
    setLimit(Math.max(limit,(model?.items.length??0)+3));
    seek(time);
  }
  function isLocked(b:Block){
    if(b.cue!==undefined)return !!project?.correctedSubtitles?.[b.cue]?.timelineLocked;
    if(b.phrase!==undefined)return !!phrases[b.phrase]?.timelineLocked;
    if(b.question!==undefined)return !!questions[b.question]?.locked;
    if(b.track===3)return !!project?.usagePatternLocked;
    return b.overlay!==undefined&&!!images[b.overlay]?.timelineLocked;
  }
  function captionVisibility(b:Block){
    const index=b.cue;
    const cues=project?.correctedSubtitles;
    if(index===undefined||!cues?.[index])return null;
    const cue=cues[index],hidden=cue.visible===false;
    const label=hidden?"Exibir legenda":"Ocultar legenda";
    return <button type="button" className="fc-lock" title={cue.timelineLocked?"Destrave a legenda para alterar a visibilidade":label}
      aria-label={label} disabled={cue.timelineLocked} style={{color:hidden?"#ffda81":undefined}}
      onClick={()=>review({correctedSubtitles:cues.map((c,i)=>i===index?{...c,visible:hidden?undefined:false}:c)},index)}>
      <CaptionEye hidden={hidden}/>
    </button>;
  }
  function timeLock(b:Block){
    if(b.cue===undefined&&b.phrase===undefined&&b.question===undefined&&b.track!==6&&b.track!==8&&!(b.track===7&&b.overlay!==undefined))return null;
    const locked=isLocked(b);
    const label=(locked?"Destravar":"Travar")+" tempos · "+b.label;
    return <button type="button" className="fc-lock" title={label} aria-label={label} aria-pressed={locked}
      style={{flex:"none",color:locked?"#ffda81":undefined}} onClick={()=>{
        if(b.cue!==undefined){
          review({correctedSubtitles:project?.correctedSubtitles?.map((v,i)=>i===b.cue?{...v,timelineLocked:!locked}:v)},b.cue);
        }else if(b.phrase!==undefined)changePhrase(b.phrase,{...phrases[b.phrase],timelineLocked:!locked});
        else if(b.question!==undefined)changeQuestion(b.question,{locked:!locked});
        else if(b.overlay!==undefined)toggleLock(b.overlay);
      }}><LockIcon locked={locked}/></button>;
  }
  function moveCue(id:number,x:number){
    const g=cueDrag.current;
    if(!g||id!==g.id||(!g.next&&Math.abs(x-g.x)<3))return;
    const next=dragCue(g.initial,g.grip,(x-g.x)/g.scale,duration,g.targets,7/g.scale);
    if(g.pattern&&g.grip==="start")next.start=Math.max(next.start,ms(next.end-120));
    if(g.pattern&&g.grip==="end")next.end=Math.min(next.end,ms(next.start+120));
    if(next.start<0||next.end>duration||next.start>=next.end)return;
    g.next=next;
    setCueDraft(next);
    seek(g.grip==="end"?Math.max(next.start,next.end-.003):next.start);
  }
  function finishCue(cancel:boolean){
    const g=cueDrag.current;
    if(!g)return;
    cueDrag.current=undefined;
    setCueDraft(undefined);
    if(cancel){
      if(strip.current?.hasPointerCapture(g.id))strip.current.releasePointerCapture(g.id);
      seek(g.time);notify("Ajuste de tempo cancelado.");return;
    }
    const next=g.next;
    if(!next){
      const id=model?.items.findIndex(v=>g.phrase!==undefined?v.phrase===g.phrase:g.pattern?v.track===3:v.cue===g.index)??-1;
      if(model&&id>=0)pick(model.items[id],id,true);
      return;
    }
    if(next.start===g.initial.start&&next.end===g.initial.end)return;
    if(g.question!==undefined){changeQuestion(g.question,{startSeconds:next.start,endSeconds:next.end});return;}
    if(g.phrase!==undefined){
      const item=baseProject?.textOverlays?.[g.phrase];
      if(item)changePhrase(g.phrase,retimePhrase(item,next.start,next.end));
      return;
    }
    if(g.pattern){patternTime(next.start,next.end);return;}
    // Sort only at commit so crossing another cue does not transfer the gesture.
    const cues=baseProject!.correctedSubtitles!.map((v,i)=>i===g.index?next:v).sort((a,b)=>a.start-b.start);
    review({correctedSubtitles:cues},cues.indexOf(next));
    if(cues.some(v=>v!==next&&v.start<next.end&&v.end>next.start))
      notify("Sobreposição de legendas. Confira os intervalos ou ajuste a posição.");
  }
  const pending=model?.stats?.pending??[];
  const canTrim=!pending.length&&!project?.skipSilenceCuts;
  function limits(b:Block){
    if(b.decision?.action==="remove")return {from:b.decision.from,to:b.decision.to};
    const margin=project?.silenceSettings?.margin??0;
    return b.end-b.start>2*margin+0.001?{from:b.start+margin,to:b.end-margin}:{from:b.start,to:b.end};
  }
  function revised(b:Block,decision?:SilenceDecision){
    const decisions=(baseProject?.silenceReview?.decisions??[]).filter(d=>d.start!==b.start);
    if(decision)decisions.push(decision);
    decisions.sort((a,b)=>a.start-b.start);
    return decisions.length?{source,decisions}:undefined;
  }
  function saveSilence(start:number,after?:SilenceReview){
    const before=baseProject?.silenceReview;
    if(!onSilences||JSON.stringify(before)===JSON.stringify(after))return;
    video.current?.pause();setAudition(undefined);
    history.current.past.push({silence:true,start,before,after});
    if(history.current.past.length>100)history.current.past.shift();
    history.current.future=[];
    onSilences(after);
    notify("Silêncio atualizado. Exporte o JSON para guardar a revisão.");
  }
  function trim(b:Block,from:number,to:number){
    const {start,end}=b;
    // Inputs show milliseconds while the detector retains microseconds.
    if(from<start&&start-from<=.0005)from=start;
    if(to>end&&to-end<=.0005)to=end;
    if(!(from>=start&&to<=end&&to-from>=0.000999999))return notify("Use um intervalo dentro da pausa com pelo menos 1 ms.");
    saveSilence(start,revised(b,{start,end,action:"remove",from,to,transition:b.decision?.transition}));
  }
  function moveSilence(id:number,x:number){
    const g=silenceDrag.current;
    if(!g||g.id!==id)return;
    const {start,end}=g.block;
    let {from,to}=limits(g.block);
    const delta=(x-g.x)/g.scale;
    const ms=(t:number)=>Math.round(t*1000)/1000;
    if(g.side==="start")from=Math.max(start,Math.min(to-.001,ms(from+delta)));
    else to=Math.min(end,Math.max(from+.001,ms(to+delta)));
    g.next=revised(g.block,{start,end,action:"remove",from,to,transition:g.block.decision?.transition});
    setSilenceDraft(g.next);seek(g.side==="start"?from:to);
  }
  function finishSilence(cancel:boolean){
    const g=silenceDrag.current;
    if(!g)return;
    silenceDrag.current=undefined;setSilenceDraft(undefined);
    if(strip.current?.hasPointerCapture(g.id))strip.current.releasePointerCapture(g.id);
    if(cancel)seek(g.time);
    else if(g.next)saveSilence(g.block.start,g.next);
  }
  function listenPause(b:Block,cut:boolean){
    const v=video.current!;
    const start=Math.max(0,b.start-1),end=Math.min(duration,b.end+1);
    setLoop(false);setAudition({start,end,repeat:false,parts:cut?b.parts:[]});
    v.currentTime=start;setTime(start);
    void v.play().catch(()=>{setAudition(undefined);notify("Não foi possível tocar a pausa.");});
  }
  function showMarks(intervals:Mark[],index:number){
    onMarks?.(intervals.length?{source,intervals}:undefined);
    setSelected(undefined);setCueIndex(undefined);setEditing(undefined);
    if(intervals[index]){setMarkIndex(index);seek(intervals[index].start);}
    else{video.current?.pause();setAudition(undefined);}
  }
  function editMark(index:number,next?:Mark){
    if(next&&index>=100){notify("Máximo de 100 marcas de corte final.");return;}
    if(next&&next.end>duration&&next.end-duration<=.0005)next={...next,end:duration};
    if(next&&!(next.start>=0&&next.end<=duration&&next.end-next.start>=.000999999)){
      notify("Confira os limites do corte na gravação original.");return;
    }
    const after=marks.slice();
    if(next)after[index]={...marks[index],...next};
    else after.splice(index,1);
    if(JSON.stringify(after)===JSON.stringify(marks))return;
    const {past}=history.current;
    past.push({marks:true,index,before:marks,after});
    if(past.length>100)past.shift();
    history.current.future=[];
    showMarks(after,next?index:-1);
    notify(next?"Corte final marcado. Exporte o JSON para guardar as alterações.":"Marca removida.");
  }
  function beginMark(e:React.PointerEvent,block?:Block){
    if(!e.isPrimary||e.button!==0||markDrag.current)return;
    e.stopPropagation();
    const x=e.clientX,t=position(x);
    if(block)setDrawing(undefined);
    const index=block?.finalIndex??marks.length;
    const grip=(e.target as HTMLElement).dataset.grip as Grip|undefined;
    markDrag.current={id:e.pointerId,x,index,time,row:block?.row??0,initial:marks[index]??{start:t,end:t},
      grip:block?grip??"move":"draw"};
    strip.current!.setPointerCapture(e.pointerId);
    seek(block?.start??t);
  }
  function moveMark(id:number,x:number){
    const g=markDrag.current;
    if(!g||id!==g.id||(!g.next&&Math.abs(x-g.x)<2))return;
    const t=position(x);
    const {start}=g.initial;
    const next=g.grip==="draw"?{start:Math.min(start,t),end:Math.max(start,t)}:
      dragCue(g.initial,g.grip,(x-g.x)/scale,duration,[],0);
    g.next=next;setMarkDraft(next);
    seek(g.grip==="draw"?t:g.grip==="end"?next.end:next.start);
  }
  function finishMark(cancel:boolean){
    const g=markDrag.current;
    setDrawing(undefined);setMarkDraft(undefined);markDrag.current=undefined;
    if(!g)return;
    if(strip.current?.hasPointerCapture(g.id))strip.current.releasePointerCapture(g.id);
    if(cancel){seek(g.time);return;}
    if(g.next&&g.next.end>g.next.start){
      if(g.grip==="draw"&&drawing==="cue")insertCue(g.next);
      else editMark(g.index,g.next);
    }
    else if(g.grip!=="draw"){
      const id=model?.items.findIndex(b=>b.finalIndex===g.index)??-1;
      if(model&&id>=0)pick(model.items[id],id,true);
    }else notify("Arraste entre dois quadros diferentes.");
  }
  function restoreEdit(redo:boolean){
    if(!onImages||gesture.current)return;
    const {past,future}=history.current;
    const change=(redo?future:past).pop();
    if(!change)return;
    if(batch.size&&(!("review" in change)||change.before.correctedSubtitles?.length!==change.after.correctedSubtitles?.length))clearBatch();
    (redo?past:future).push(change);
    if("edges" in change){onEdges?.(redo?change.after:change.before);return;}
    if("marks" in change){
      const intervals=redo?change.after:change.before;
      const previous=redo?change.before:change.after;
      showMarks(intervals,intervals.length<previous.length?-1:change.index);
      notify(redo?"Alteração refeita.":"Alteração desfeita.");return;
    }
    if("silence" in change){
      onSilences?.(redo?change.after:change.before);
      setEditing(undefined);setCueIndex(undefined);
      setSelected(model?.items.findIndex(b=>b.pause&&b.start===change.start));
      seek(change.start);notify(redo?"Alteração refeita.":"Alteração desfeita.");
      return;
    }
    if("review" in change){
      const patch=redo?change.after:change.before;
      const target=redo?change.to:change.from;
      onReview?.(patch);setSelected(undefined);setEditing(undefined);setCueIndex(target);
      if(patch.usagePattern!==undefined||patch.usagePatternStart!==undefined||patch.usagePatternLocked!==undefined)selectPattern();
      const c=target===undefined?undefined:(patch.correctedSubtitles??project?.correctedSubtitles)?.[target];
      if(c)seek(c.start);
      notify(redo?"Alteração refeita.":"Alteração desfeita.");
      return;
    }
    const list=redo?change.after:change.before;
    if(change.before.length!==change.after.length){
      onImages(list);setSelected(undefined);setEditing(undefined);setCueIndex(undefined);return;
    }
    if(change.before[change.index].timelineEnabled!==change.after[change.index].timelineEnabled||
       change.before[change.index].timelineLocked!==change.after[change.index].timelineLocked){
      onImages(list);notify(redo?"Alteração refeita.":"Alteração desfeita.");return;
    }
    setCueIndex(undefined);
    onImages(list);setEditing(change.index);
    const restored=list[change.index];
    if(restored.timelineEnabled!==false){
      const stay=restored.visual?.region&&keyCursor(restored.visual,time).inside;
      seek(stay?time:restored.startSeconds);
    }
    notify(redo?"Alteração refeita.":"Alteração desfeita.");
  }
  function jumpToKey(t:number){
    setDrawRegion(undefined);
    setComposition(true);
    setSimulateEffects(true);
    seek(Math.min(duration,t));
  }
  function addEffect(copy?:VisualEffect,mask=false){
    if((project?.visualEffects?.length??0)>=100)return notify("Máximo de 100 efeitos visuais.");
    const startSeconds=ms(time);
    const durationSeconds=copy?.durationSeconds??Math.min(5,Math.floor((duration-startSeconds)*1000)/1000);
    if(durationSeconds<.05||startSeconds+durationSeconds>duration+.001)
      return notify("Posicione a agulha onde haja espaço para o efeito.");
    if(mask){video.current?.pause();setDrawRegion(images.length);}
    const visual:VisualEffect={kind:mask?"pixelate":"monochrome",scope:mask?"frame":"recording",...(mask?{region:{...defaultRegion}}:{}),intensity:100,fadeInSeconds:0,fadeOutSeconds:0,
      protectFromSilenceCuts:true,...copy,startSeconds,durationSeconds,timelineLocked:false};
    if(copy?.review)visual.review={confirmed:false,gaps:[{start:0,end:durationSeconds}]};
    const index=images.length;
    saveImages({index,before:images,after:[...images,{filename:"",position:"center",widthPercent:100,startSeconds,durationSeconds,visual}]});
    setDrawing(undefined);setSelected(undefined);setCueIndex(undefined);setEditing(index);
    setComposition(true);setSimulateEffects(true);setFilter(-1);setQuery("");setLimit(Math.max(80,(model?.items.length??0)+1));
    seek(startSeconds);
    requestAnimationFrame(()=>{if(stack.current)stack.current.scrollTop=stack.current.scrollHeight;});
  }
  function insertTransition(){
    const startSeconds=Math.round(time*1000)/1000;
    const durationSeconds=Math.min(.8,Math.floor((duration-startSeconds)*1000)/1000);
    if(durationSeconds<.05)return notify("Posicione a agulha pelo menos 0,05 s antes do fim.");
    if((project?.transitionClips?.length??0)>=100)return notify("Máximo de 100 transições livres.");
    const free:TransitionClip={startSeconds,durationSeconds,kind:"dip",intensity:100,color:"#000000",audio:false};
    const index=firstEffect;
    const after=images.slice();
    after.splice(index,0,{filename:"",position:"center",widthPercent:100,startSeconds,durationSeconds,free});
    saveImages({index,before:images,after});
    setDrawing(undefined);setSelected(undefined);setCueIndex(undefined);setEditing(index);
    setComposition(true);setSimulateTransitions(true);setFilter(-1);setQuery("");setLimit(Math.max(80,(model?.items.length??0)+1));seek(startSeconds);
    requestAnimationFrame(()=>{if(stack.current)stack.current.scrollTop=stack.current.scrollHeight;});
    notify("Transição inserida na agulha. Arraste o bloco ou ajuste as bordas.");
  }
  function removeTransition(index:number){
    if(images[index]?.visual?.region&&images[index].timelineLocked)
      return notify("Destrave a região para excluir o efeito.");
    saveImages({index,before:images,after:images.filter((_,i)=>i!==index)});
    setSelected(undefined);setEditing(undefined);setCueIndex(undefined);
  }
  function addZoom(){
    const startSeconds=Math.round(time*1000)/1000;
    const clips=project?.zoomClips??[];
    if(clips.length>=100)return notify("Máximo de 100 blocos de zoom.");
    if(clips.some(z=>z.startSeconds<=startSeconds&&startSeconds<z.startSeconds+z.durationSeconds))
      return notify("A agulha já está em um zoom. Selecione o bloco para editar.");
    const end=Math.min(duration,startSeconds+3,...clips.filter(z=>z.startSeconds>startSeconds).map(z=>z.startSeconds));
    if(end-startSeconds<.1)return notify("Posicione a agulha onde haja espaço para o zoom.");
    const index=firstTransition;
    const after=images.slice();
    after.splice(index,0,{filename:"",position:"center",widthPercent:100,
      startSeconds,durationSeconds:Math.round((end-startSeconds)*1000)/1000,effects:{startScale:125}});
    saveImages({index,before:images,after});
    setCueIndex(undefined);setEditing(index);setComposition(true);seek(startSeconds);
    notify("Zoom inserido. Arraste o bloco ou ajuste as bordas.");
  }
  const owner=active?.linked?.owner??active;
  const element=project&&owner?ownerItem(project,owner):undefined;
  const editLink:EditLink=(block,side,effect)=>{
    if(!project)return;
    const item=ownerItem(project,block);
    if(!item)return;
    const links={...("transitions" in item?item.transitions:undefined)};
    if(effect)links[side]=effect;else delete links[side];
    const transitions=Object.keys(links).length?links:undefined;
    const linked=active?.linked&&active.linked.owner===block&&effect;
    if(block.cue!==undefined){
      review({correctedSubtitles:project.correctedSubtitles?.map((v,i)=>i===block.cue?{...v,transitions}:v)},linked?undefined:block.cue);
    }else if(block.phrase!==undefined){
      review({textOverlays:project.textOverlays?.map((v,i)=>i===block.phrase?{...v,transitions}:v)});
      setTarget(block);
    }else{
      review({imageOverlays:project.imageOverlays?.map((v,i)=>i===block.overlay?{...v,transitions}:v)});
      if(!linked)setEditing(block.overlay);
    }
    if(linked)setTarget(active);
  };
  function playEffect(item:Pick<Image,"startSeconds"|"durationSeconds"|"free">){
    if(item.free)setSimulateTransitions(true);
    const v=video.current!;
    const start=Math.max(0,item.startSeconds-.4),end=Math.min(duration,item.startSeconds+item.durationSeconds+.4);
    setComposition(true);setLoop(false);setAudition({start,end,repeat:false,effect:true});
    v.currentTime=start;setTime(start);
    void v.play().catch(()=>{setAudition(undefined);notify("Falha ao reproduzir efeito.");});
  }
  function toggleTape(index:number){
    if(gesture.current||images[index].timelineLocked)return;
    const timelineEnabled=images[index].timelineEnabled===false;
    if(timelineEnabled&&!validTiming(images[index],duration))return notify("Tempo salvo fora da gravação. Associe a uma legenda.");
    const after=images.map((v,i)=>i===index?patchBroll(v,{timelineEnabled}):v);
    saveImages({index,before:images,after});
    notify("B-roll "+(index+1)+(timelineEnabled?" recolocado na fita.":" retirado da fita. Disponível em Associar B-roll."));
  }
  function toggleLock(index:number){
    if(gesture.current||images[index].timelineEnabled===false)return;
    const locked=!images[index].timelineLocked;
    const after=images.map((v,i)=>i===index?{...v,timelineLocked:locked}:v);
    saveImages({index,before:images,after});
    notify((images[index].visual?"Efeito":images[index].free?"Transição":index>=mediaCount?"Zoom":"B-roll "+(index+1))+(locked?" · Tempos travados.":" · Tempos destravados."));
  }
  function beginImage(index:number,pointer?:Gesture["pointer"]){
    video.current?.pause();
    setCueIndex(undefined);setAudition(undefined);
    gesture.current={index,before:images,after:images,time,pointer};
    setEditing(index);
  }
  function changeImage(index:number,item:Image){
    const g=gesture.current;
    const before=g?.before??images;
    const after=before.map((v,i)=>i===index?patchBroll(v,item):v);
    if(g){g.after=after;setDraft(after);}
    else saveImages({index,before,after});
    if(item.timelineEnabled===false)return;
    const end=item.startSeconds+item.durationSeconds;
    if(g?.pointer?.grip==="end")seek(Math.max(item.startSeconds,end-.003));
    else {
      const outside=item.visual?.region?!keyCursor(item.visual,time).inside:time<item.startSeconds||time>=end;
      if(g?.pointer||outside||item.startSeconds!==before[index].startSeconds)seek(item.startSeconds);
    }
  }
  function finishImage(cancel:boolean){
    const g=gesture.current;
    if(!g)return;
    gesture.current=undefined;setDraft(undefined);
    if(cancel){
      if(g.pointer&&strip.current?.hasPointerCapture(g.pointer.id))strip.current.releasePointerCapture(g.pointer.id);
      seek(g.time);notify("Ajuste cancelado.");
    }
    else saveImages({index:g.index,before:g.before,after:g.after});
  }
  function moveImage(pointerId:number,x:number){
    const g=gesture.current,p=g?.pointer;
    if(!g||!p||p.id!==pointerId)return;
    if(!p.moved&&Math.abs(x-p.x)<3)return;
    p.moved=true;
    const next=dragTiming(g.before[g.index],p.grip,(x-p.x)/scale,duration,p.targets,7/scale);
    if(validTiming(next,duration))changeImage(g.index,next);
  }
  function picture(file:string){
    if(/\.(mp4|mov|webm)$/i.test(file))return <b>▶ </b>;
    return <img key={file} loading="lazy" alt={file} src={studio+"/images/"+encodeURIComponent(intentionId)+"/"+encodeURIComponent(file)}
      onError={e=>{e.currentTarget.hidden=true;e.currentTarget.parentElement?.setAttribute("data-missing","true");}}/>;
  }
  const index=frameAt(times,time);
  const remaining=duration-cuts.reduce((sum,c)=>sum+c.endSeconds-c.startSeconds,0);
  const edges=Array.from(new Set([0,...splits,...cuts.flatMap(c=>[c.startSeconds,c.endSeconds]),duration]))
    .filter(t=>t<=duration&&!cuts.some(c=>c.startSeconds<t&&t<c.endSeconds)).sort((a,b)=>a-b);
  const removed=selection&&cuts.find(c=>contains(c,selection.startSeconds)&&selection.endSeconds<=c.endSeconds);
  const snapshot={cuts,splits};

  useLayoutEffect(()=>{
    const node=scroll.current!;
    const observer=new ResizeObserver(()=>setWidth(Math.max(1,node.clientWidth)));
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    scroll.current!.scrollLeft=time*scale-width/2;
  },[zoom,width]);
  function listen(repeat:boolean,range?:Block,words=false){
    const cue=range??(cueIndex===undefined?undefined:project?.correctedSubtitles?.[cueIndex]);
    if(!cue)return;
    const v=video.current!;
    if(words){
      setComposition(true);
      setInsert(undefined);
    }else if(playing&&audition?.repeat===repeat){v.pause();setAudition(undefined);return;}
    setLoop(false);
    const end=Math.min(duration,cue.end);
    setAudition({start:cue.start,end,repeat,words});
    v.currentTime=cue.start;
    setTime(cue.start);
    void v.play().catch(()=>{setAudition(undefined);notify("Não foi possível tocar a fala.");});
  }
  // Only the inserted player advances while the recording clock is stopped.
  const sceneVideo=useRef<HTMLVideoElement>(null);
  const [insert,setInsert]=useState<VideoImageOverlay>();
  const lastPosition=useRef(0);
  const playedThrough=useRef(-1);
  const sceneQueue=useMemo(()=>scenePlan(project?.imageOverlays),[project?.imageOverlays]);
  function finishScene(){
    sceneVideo.current?.pause();
    setInsert(undefined);
    void video.current?.play().catch(()=>notify("Pressione reproduzir para continuar a explicação."));
  }
  useEffect(()=>{
    const clip=sceneVideo.current;
    if(!clip||!insert?.scene)return;
    const {seconds,speed=1,plays=1}=insert.scene;
    let remaining=plays;
    clip.playbackRate=speed;
    clip.preservesPitch=true;
    clip.volume=(insert.audioVolume??100)/100;
    let raf=0;
    function tickScene(){
      if(!clip)return;
      if(clip.ended||(!clip.paused&&!clip.seeking&&clip.currentTime>=seconds)){
        if(--remaining===0){finishScene();return;}
        clip.currentTime=0;
        if(clip.paused)void clip.play().catch(()=>notify("Toque em reproduzir para continuar a cena."));
      }
      raf=requestAnimationFrame(tickScene);
    }
    raf=requestAnimationFrame(tickScene);
    void clip.play().catch(e=>{if(e.name!=="AbortError")notify("Toque em reproduzir para iniciar a cena.");});
    return ()=>{cancelAnimationFrame(raf);clip.pause();};
  },[insert]);
  function seek(t:number){
    setInsert(undefined);
    lastPosition.current=t;playedThrough.current=-1;
    setAudition(undefined);
    const v=video.current!;
    v.pause();
    const i=frameAt(times,t);
    v.currentTime=t===duration?t:t+Math.min(0.002,(times[i+1]-t)/2);
    setTime(t);
    const node=scroll.current!;
    if(cueDrag.current||silenceDrag.current||markDrag.current)return;
    if(t*scale<node.scrollLeft||t*scale>=node.scrollLeft+width)node.scrollLeft=t*scale-width/2;
  }
  async function copyOriginalTime(){
    const position=clock(time);
    try{
      await navigator.clipboard.writeText(position);
      notify("Posição original copiada · "+position);
    }catch{
      notify("Não foi possível copiar. Confira a permissão da área de transferência.");
    }
  }
  function advance(n:number){seek(times[Math.max(0,Math.min(times.length-1,index+n))]);}
  function toggle(){
    if(insert&&sceneVideo.current){
      const clip=sceneVideo.current;
      if(clip.paused)void clip.play().catch(()=>notify("Não foi possível tocar a cena."));
      else clip.pause();
      return;
    }
    const v=video.current!;
    if(!v.paused){v.pause();setAudition(undefined);return;}
    if(loop&&selection&&!contains(selection,time))seek(selection.startSeconds);
    else if(simulated){
      if(plan.remaining<.001){notify("A simulação removeria todo o vídeo. Desative uma das opções.");return;}
      const target=plan.at(time>=duration?0:time).next;
      if(target>=duration&&!loop){seek(duration);return;}
      if(target!==time)seek(target>=duration?plan.at(0).next:target);
    }else if(time>=duration)seek(0);
    void v.play().catch(()=>notify("Não foi possível reproduzir a prévia. Confira o servidor local."));
  }
  useEffect(()=>{
    if(!playing||insert)return;
    const v=video.current!,node=scroll.current!;
    let raf=0;
    function tick(){
      if(v.paused)return;
      const jump=audition?.parts?.find(r=>r.start<=v.currentTime&&v.currentTime<r.end);
      if(jump)v.currentTime=jump.end;
      if(audition&&v.currentTime>=audition.end){
        if(audition.repeat)v.currentTime=audition.start;
        else{v.pause();v.currentTime=audition.end;setAudition(undefined);return;}
      }
      const current=v.currentTime;
      let t=current;
      // Isolated cue playback deliberately includes its original audio.
      if(simulated&&!audition){
        if(plan.remaining<.001){v.pause();notify("A simulação removeria todo o vídeo.");return;}
        t=plan.at(current).next;
        if(t>=duration){
          if(!loop){v.pause();v.currentTime=duration;setTime(duration);return;}
          t=plan.at(0).next;
        }
      }
      if(loop&&selection&&t>=selection.endSeconds)t=selection.startSeconds;
      const cut=skip&&cuts.find(c=>contains(c,t));
      if(cut)t=cut.endSeconds;
      if(t<lastPosition.current-.001){lastPosition.current=t;playedThrough.current=-1;}
      const point=composition&&!audition&&sceneQueue.find(p=>p.at>playedThrough.current&&p.at>=lastPosition.current&&p.at<=t);
      if(point&&project?.imageOverlays){
        lastPosition.current=point.at;playedThrough.current=point.at;
        v.pause();v.currentTime=point.at;setTime(point.at);
        setInsert(project.imageOverlays[point.index]);
        return;
      }
      lastPosition.current=t;
      if(t!==current)v.currentTime=t;
      setTime(times[frameAt(times,t)]);
      if(t*scale>node.scrollLeft+width||t*scale<node.scrollLeft)node.scrollLeft=t*scale-width/4;
      raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[playing,skip,loop,selection,cuts,times,scale,width,audition,plan,simulated,composition,sceneQueue,insert]);

  function apply(edit:Edit){
    if(!onChange)return;
    setSplits(edit.splits);onChange(edit.cuts);select(undefined);setMark(undefined);notify("");
  }
  function commit(next:Cut[],points=splits){
    try{
      const normalized=normalizeFinalManualCuts(next);
      if(normalized.some(c=>c.endSeconds>duration)||!frames.some(t=>!normalized.some(c=>contains(c,t))))
        throw Error("Mantenha pelo menos um quadro e confira os limites dos cortes.");
      past.current.push(snapshot);future.current=[];
      apply({cuts:normalized,splits:points.filter(t=>!normalized.some(c=>c.startSeconds<=t&&t<=c.endSeconds))});
    }catch(e){notify(message(e));}
  }
  function undo(redo=false){
    const previous=(redo?future:past).current.pop();
    if(previous){(redo?past:future).current.push(snapshot);apply(previous);}
  }
  function split(){
    seek(time);
    if(!edges.includes(time)&&!cuts.some(c=>contains(c,time)))commit(cuts,[...splits,time]);
  }
  function remove(){
    if(!selection)return;
    if(removed)commit(cuts.filter(c=>c!==removed));
    else commit([...cuts,selection]);
  }
  function markIn(){seek(time);setMark(time);select(undefined);}
  function markOut(){
    seek(time);
    if(mark===undefined||time<=mark){notify("Marque a entrada com I antes da saída.");return;}
    select({startSeconds:mark,endSeconds:time});setMark(undefined);notify("");
  }
  const editingTake=useEditingTake(intentionId);
  async function render(){
    if(original)return;
    video.current!.pause();setBusy(true);notify("Gerando MP4 em resolução original…");
    try{
      const result=await post<{file:string;duration:number}>("/render-final-cuts",{intentionId,editorSource:source,edgeFades,finalMarks:originalMarks,finalManualCuts:cuts});
      if(result.file)editingTake.recordEdit();
      notify("Gerado · "+clock(result.duration)+" · "+result.file);
    }catch(e){notify(message(e));}finally{setBusy(false);}
  }
  useEffect(()=>{
    function playbackKey(e:KeyboardEvent){
      if(renderOpen||busy||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||
         (e.key!==" "&&e.code!=="Space"))return;
      const target=e.target;
      if(!(target instanceof HTMLElement)||target.closest("dialog")!==strip.current?.closest("dialog"))return;
      if(target.isContentEditable||target instanceof HTMLTextAreaElement||
         (target instanceof HTMLInputElement&&!["range","checkbox","radio","color","button"].includes(target.type)))return;
      e.preventDefault();
      e.stopPropagation();
      if(e.repeat)return;
      if(expanded)revealControls();
      toggle();
    }
    function key(e:KeyboardEvent){
      if(renderOpen)return;
      if(expanded){
        revealControls();
        if(e.key==="Escape"){e.preventDefault();e.stopPropagation();exitScreen();}
        else if(e.key==="Tab"){
          const buttons=screen.current!.querySelectorAll("button");
          const index=Array.from(buttons).findIndex(b=>b===document.activeElement);
          e.preventDefault();
          buttons[index===0?1:index===1?0:e.shiftKey?1:0]?.focus();
        }
        else if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
          e.preventDefault();advance((e.key==="ArrowLeft"?-1:1)*(e.shiftKey?10:1));
        }
        return;
      }
      if(e.key==="Escape"&&(batch.size||marquee.current)){
        e.preventDefault();e.stopPropagation();clearBatch();return;
      }
      if(marquee.current){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z")e.preventDefault();return;}
      if(drawing||markDrag.current){
        if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finishMark(true);notify("Marcação cancelada.");}
        return;
      }
      if(silenceDrag.current){
        if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finishSilence(true);}
        return;
      }
      if(cueDrag.current){
        if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finishCue(true);}
        return;
      }
      if(e.target instanceof HTMLTextAreaElement){
        if(e.key==="Escape"){e.preventDefault();e.target.blur();}
        return;
      }
      if(gesture.current){
        if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finishImage(true);}
        return;
      }
      if(original&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"&&
        (!(e.target instanceof HTMLInputElement)||e.target.type!=="text")){
        e.preventDefault();e.stopPropagation();restoreEdit(e.shiftKey);return;
      }
      if(busy||drag||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;
      if(original&&showProject&&e.key==="Delete")return;
      if((active?.track===7||active?.track===8)&&active.overlay!==undefined&&e.key==="Delete"){
        e.preventDefault();e.stopPropagation();if(!e.repeat)removeTransition(active.overlay);return;
      }
      if(active?.cue!==undefined&&e.key==="Delete"){
        e.preventDefault();e.stopPropagation();if(!e.repeat)removeCue(active.cue);return;
      }
      if(active?.finalIndex!==undefined&&e.key==="Delete"){
        e.preventDefault();e.stopPropagation();if(!e.repeat)editMark(active.finalIndex);return;
      }
      if(original&&(e.ctrlKey||e.metaKey||e.altKey||!["ArrowLeft","ArrowRight"].includes(e.key)))return;
      const k=e.key.toLowerCase();
      if(e.ctrlKey||e.metaKey){if(k!=="z")return;undo(e.shiftKey);}
      else if(k==="arrowleft"||k==="arrowright")advance((k==="arrowleft"?-1:1)*(e.shiftKey?10:1));
      else if(k==="s")split();
      else if(k==="i")markIn();
      else if(k==="o")markOut();
      else if(k==="delete"||k==="backspace")remove();
      else return;
      e.preventDefault();e.stopPropagation();
    }
    window.addEventListener("keydown",playbackKey,true);
    window.addEventListener("keydown",key);
    return ()=>{
      window.removeEventListener("keydown",playbackKey,true);
      window.removeEventListener("keydown",key);
    };
  });

  function position(x:number){
    const t=(x-strip.current!.getBoundingClientRect().left)/scale;
    const i=frameAt(times,t);
    return times[i+1]-t<t-times[i]?times[i+1]:times[i];
  }
  function scrub(x:number,choose:boolean){
    const t=position(x);
    seek(t);
    if(choose&&!original){
      const i=Math.min(edges.length-2,frameAt(edges,t));
      select({startSeconds:edges[i],endSeconds:edges[i+1]});
    }
  }
  const fadesPanel=useRef<HTMLDetailsElement>(null);
  const fullCuts=useMemo(()=>simulationPlan(model,duration,true,true,true).ranges,[model,duration]);
  function edgeSeam(edge:keyof Edges):Seam{
    const first=fullCuts[0],last=fullCuts.at(-1);
    const t=edge==="opening"?(first?.start===0?first.end:0):(last?.end===duration?last.start:duration);
    return {start:t,end:t,edge};
  }
  function updateEdge(edge:keyof Edges,value?:Transition){
    const before=project?.edgeFades;
    const after={...before,[edge]:value};
    history.current.past.push({edges:true,before,after});
    if(history.current.past.length>100)history.current.past.shift();
    history.current.future=[];
    onEdges?.(after.opening||after.closing?after:undefined);
  }
  function updateJoin(block:Block,transition?:Transition){
    if(block.finalIndex!==undefined){
      editMark(block.finalIndex,{start:block.start,end:block.end,transition});
    }else if(block.pause){
      const {start,end,decision}=block;
      saveSilence(start,revised(block,decision?.action==="remove"?{...decision,transition}:
        transition?{start,end,action:"auto",transition}:undefined));
    }
  }
  function effectFor(b:Block){
    return b.finalIndex!==undefined?marks[b.finalIndex]?.transition:b.decision?.transition;
  }
  function joined(part:Seam){
    return fullCuts.find(r=>r.start<=part.start&&r.end>=part.end)??part;
  }
  const transitionProps={studio,intentionId,source,pause:()=>video.current?.pause()};
  function joinControls(b:Block){
    const seam=joined(b.parts?.[0]??{start:b.start,end:b.end});
    return <TransitionControls {...transitionProps} seam={seam} value={effectFor(b)} change={v=>updateJoin(b,v)}/>;
  }
  function openEdges(){
    setProjectTab(true);
    if(fadesPanel.current)fadesPanel.current.open=true;
    if(properties.current)properties.current.scrollTop=0;
  }
  const edgeKeys=["opening","closing"] as const;
  const bars:{key:string;seam:Seam;value:Transition;change:(v:Transition)=>void;select:()=>void}[]=[];
  for(const edge of edgeKeys){
    const value=project?.edgeFades?.[edge];
    if(value)bars.push({key:edge,seam:edgeSeam(edge),value,change:v=>updateEdge(edge,v),select:openEdges});
  }
  model?.items.forEach((b,id)=>{
    const value=effectFor(b);
    if(!value)return;
    for(const part of b.parts??[{start:b.start,end:b.end}]){
      const seam=joined(part);
      bars.push({key:id+"-"+part.start,seam,value,change:v=>updateJoin(b,v),select:()=>pick(b,id,true)});
    }
  });
  const extraLane=bars.length&&model?.items.some(b=>b.track===7)?29:0;
  function selectBatch(next:Set<number>){
    setSelected(undefined);setCueIndex(undefined);setEditing(undefined);setProjectTab(false);
    setBatch(next);
  }
  function updateBox(e:React.PointerEvent<HTMLDivElement>){
    const drag=marquee.current;
    if(!model||!drag||drag.id!==e.pointerId)return;
    const rect=e.currentTarget.getBoundingClientRect();
    const x=Math.max(0,Math.min(rect.width,e.clientX-rect.left));
    const y=Math.max(model.offsets[0],Math.min(model.offsets[1],e.clientY-rect.top));
    const left=Math.min(x,drag.x),right=Math.max(x,drag.x);
    const top=Math.min(y,drag.y),bottom=Math.max(y,drag.y);
    setBox({left,top,width:Math.max(2,right-left),height:Math.max(3,bottom-top)});
    const next=new Set<number>();
    for(const b of model.items){
      if(b.track!==0||b.cue===undefined)continue;
      const row=model.offsets[0]+b.row*29;
      if(row<=bottom&&row+29>top&&b.start*scale<=right&&b.end*scale>=left)next.add(b.cue);
    }
    setBatch(next);
  }
  function startSelection(e:React.PointerEvent<HTMLDivElement>){
    if(!model||drawing||e.button!==0||!e.isPrimary||gesture.current||cueDrag.current||markDrag.current||silenceDrag.current)return;
    const rect=e.currentTarget.getBoundingClientRect(),y=e.clientY-rect.top;
    const button=(e.target as HTMLElement).closest<HTMLElement>("[data-cue]");
    if(e.shiftKey&&y>=model.offsets[0]&&y<model.offsets[1]){
      e.preventDefault();e.stopPropagation();
      marquee.current={id:e.pointerId,x:e.clientX-rect.left,y,previous:batch};
      e.currentTarget.setPointerCapture(e.pointerId);
      selectBatch(new Set());updateBox(e);
    }else if(button&&(e.ctrlKey||e.metaKey)){
      e.preventDefault();e.stopPropagation();
      const index=Number(button.dataset.cue);
      const next=new Set(batch);
      if(cueIndex!==undefined)next.add(cueIndex);
      if(next.has(index))next.delete(index);else next.add(index);
      selectBatch(next);
    }else if(batch.size)clearBatch();
  }
  const selectedEffect=active?.track===8&&active.overlay!==undefined?images[active.overlay]?.visual:undefined;
  const stripHeight=model?model.height+extraLane:undefined;
  const tick=[.05,.1,.2,.5,1,2,5,10,15,30,60,120,300,600].find(s=>s*scale>=94)??1200;
  const ticks=Array.from({length:Math.ceil(width/(tick*scale))+1},(_,i)=>{
    const t=(Math.floor(left/(tick*scale))+i)*tick;
    return <small key={i} style={{left:t*scale-(model?left:0)}}>{clock(t).slice(3)}</small>;
  });
  const headLeft=Math.min(time*scale,width*zoom-2);
  const tiles=Array.from({length:Math.ceil(width/84)+1},(_,i)=>Math.floor(left/84)+i);
  const bounds=(cut:Cut)=>({left:cut.startSeconds*scale,width:(cut.endSeconds-cut.startSeconds)*scale});
  const player=<video ref={video} src={studio+(original?"/original-proxy/":"/final-proxy/")+encodeURIComponent(intentionId)+"?v="+source}
        playsInline preload="auto" onClick={original?undefined:toggle} onPlay={()=>{setInsert(undefined);setPlaying(true);}}
        onPause={e=>{
          setPlaying(false);
          // A queued pause event after seek must not round a cue start down to its frame.
          const frame=frameAt(times,e.currentTarget.currentTime);
          setTime(current=>frameAt(times,current)===frame?current:times[frame]);
        }} onError={()=>notify("Falha ao carregar a prévia MP4. Reabra o editor.")}
        onEnded={()=>{if(audition?.repeat){video.current!.currentTime=audition.start;void video.current!.play();return;}setAudition(undefined);
          if(loop&&simulated&&plan.remaining>=.001){
            video.current!.currentTime=plan.at(0).next;
            void video.current!.play().catch(()=>notify("Não foi possível repetir a prévia."));
          }else if(loop){seek(selection?.startSeconds??0);toggle();}else setTime(duration);}}/>;
  return <>
    <div className={original?"fc-view fc-project":"fc-view"} data-sidebar={model&&widePanel?"expanded":undefined}>
      {model&&<aside ref={list} aria-label="Elementos do projeto">
        <strong>Elementos · {matches.length}</strong>
        <input aria-label="Buscar elementos" placeholder="Buscar texto ou arquivo" value={query}
          onChange={e=>{setQuery(e.target.value);setLimit(80);}}/>
        <select aria-label="Filtrar faixa" value={filter} onChange={e=>{setFilter(Number(e.target.value));setLimit(80);}}>
          <option value={-1}>Todas as faixas</option>
          <option value={examplesFilter}>Legendas · Exemplos</option>
          {tracks.map(([name],i)=><option key={name} value={i}>{name}</option>)}
        </select>
        {matches.slice(0,limit).map(({item,id})=><div key={id} className="fc-entry-row" data-off={item.offTape}>
          <button className="fc-entry" aria-current={id===selected} data-batch={item.cue!==undefined&&batch.has(item.cue)||undefined}
          style={{borderLeftColor:item.color??tracks[item.track][1]}} onClick={()=>pick(item,id)}>
          <small>{item.offTape?"Fora da fita":clock(item.start)} · {tracks[item.track][0]}
            {item.cue!==undefined&&project?.correctedSubtitles?.[item.cue]?.visible===false&&" · Oculta"}
            {item.isExample&&<strong style={{marginLeft:6,padding:"1px 5px",borderRadius:4,background:"#f4cf72",color:"#192537"}}>Exemplo</strong>}
            {item.phrase!==undefined&&occurrence.has(item.phrase)&&" · "+occurrence.get(item.phrase)}
          </small>{item.label}</button>
          {timeLock(item)}
          {item.track===3&&patternLock()}
          {item.track===1&&item.overlay!==undefined&&<BrollLock item={images[item.overlay]} index={item.overlay} toggle={()=>toggleLock(item.overlay!)}/>}
          {item.track===1&&item.overlay!==undefined&&<TapeButton item={images[item.overlay]} index={item.overlay} toggle={()=>toggleTape(item.overlay!)}/>}
        </div>)}
        {limit<matches.length&&<button onClick={()=>setLimit(limit+80)}>Mostrar mais</button>}
        {!matches.length&&<p>Nenhum elemento nesta seleção.</p>}
      </aside>}
      <div ref={screen} tabIndex={-1} className="fc-screen" data-expanded={expanded}
        onPointerMove={expanded?revealControls:undefined} onPointerDown={expanded?revealControls:undefined}
        onFocus={expanded?revealControls:undefined}>
      {project?<CompositionPreview insert={insert}
        editor={editing!==undefined&&editingImage?.visual?.region&&!editingImage.timelineLocked&&!projectTab?{
          clip:editPose(editingImage.visual,time),drawing:drawRegion===editing,begin:()=>beginImage(editing),finish:cancel=>{setDrawRegion(undefined);finishImage(cancel);},
          change:region=>changeImage(editing,{...editingImage,visual:changePose(editingImage.visual!,time,region)})
        }:undefined} scenePlayer={insert&&<video className="fc-overlay" playsInline
        style={{width:"100%",height:"100%",left:0,top:0,objectFit:intentionId.startsWith("video-")?"contain":"cover"}} ref={sceneVideo} src={mediaBase+encodeURIComponent(insert.filename)} muted={insert.audioMuted!==false}
        onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
        onError={()=>{notify("Mídia da cena indisponível.");finishScene();}}/>} duration={duration} project={{...project,imageOverlays:audition?.words?[]:project.imageOverlays,transitionClips:[...project.transitionClips??[],...attached.filter(c=>!c.audioOnly)]}} horizontal={intentionId.startsWith("video-")}
        base={mediaBase} audioGain={transitionGain} time={time} playing={playing}
        enabled={composition} simulateEffects={simulateEffects} simulateTransitions={simulateTransitions} guides={guides} onToggle={toggle}>{player}</CompositionPreview>:player}
      {expanded&&<div className="fc-floating" data-visible={controls||!playing} role="group" aria-label="Controles de tela cheia">
        <button onClick={toggle}>{playing?"Ⅱ Pausar":"▶ Reproduzir"}</button>
        <div>
          <div>{original?"Original":"Editado"} · {clock(time)} / {clock(duration)}</div>
          {simulated&&!audition&&<div>Simulação · {clock(plan.at(time).elapsed)} / {clock(plan.remaining)}</div>}
        </div>
        <button onClick={exitScreen} title="Sair da tela cheia (Esc)" aria-label="Sair da tela cheia">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
            <path d="M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5"/>
          </svg>
        </button>
      </div>}
      </div>
      {model&&<aside ref={properties} aria-label="Propriedades">
        <div className="fc-property-tabs" role="group" aria-label="Exibir propriedades">
          <button aria-pressed={!showProject} disabled={!active&&!batch.size} onClick={()=>setProjectTab(false)}>Elemento</button>
          <button aria-pressed={showProject} onClick={()=>setProjectTab(true)}>Projeto</button>
          <button type="button" className="fc-sidebar-toggle" title={panelLabel} aria-label={panelLabel}
            aria-expanded={widePanel} onClick={()=>{
              setWidePanel(!widePanel);
              try{localStorage.setItem(sidebarKey,widePanel?"0":"1");}catch{/* Session only. */}
            }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={widePanel?"M6 15l6-6 6 6":"M6 9l6 6 6-6"}/>
            </svg>
          </button>
        </div>
        <div hidden={showProject}>
        {batch.size>0&&project&&<BatchCaptions rows={(project.correctedSubtitles??[]).filter((_,i)=>batch.has(i))}
          clear={clearBatch} change={(patch,group)=>{
            const cues=project.correctedSubtitles??[];
            const correctedSubtitles=cues.map((cue,i)=>batch.has(i)&&!cue.timelineLocked?{...cue,...(typeof patch==="function"?patch(cue):patch)}:cue);
            review({correctedSubtitles},undefined,group);
          }}/>}
        {!batch.size&&active&&<>{active.cue===undefined&&<strong style={{color:active.color??tracks[active.track][1]}}>{tracks[active.track][0]}</strong>}
          {timeLock(active)} {captionVisibility(active)}
          {active.question!==undefined&&questions[active.question]?<section className="fc-properties fc-cue">
            <strong>❓ Caixinha · Propriedades completas</strong>
            <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:8}}>
              <button type="button" onClick={()=>copyQuestionStyle(active.question!)}>📋 Copiar estilo</button>
              <button type="button" disabled={!questionStyle||questions[active.question].locked} onClick={()=>pasteQuestionStyle(active.question!)}>Colar estilo</button>
              {questionStyle&&<span style={{fontSize:12,alignSelf:"center"}}>Estilo copiado · selecione outra caixinha para colar</span>}
              <button type="button" aria-pressed={!!paintQuestions} onClick={()=>{if(paintQuestions)setPaintQuestions(null);else copyQuestionStyle(active.question!,"once");}} onDoubleClick={()=>copyQuestionStyle(active.question!,"multiple")}>🖌️ {paintQuestions==="multiple"?"Pincel contínuo":paintQuestions?"Pincel ativo":"Pincel"}</button>
              {paintQuestions&&<button type="button" onClick={()=>setPaintQuestions(null)}>Cancelar pincel (Esc)</button>}
            </div>
            <QuestionBoxFields box={questions[active.question]} onChange={next=>changeQuestion(active.question!,next)}/>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              <button type="button" onClick={()=>changeQuestion(active.question!,{locked:!questions[active.question!].locked})}>{questions[active.question].locked?"Destravar":"Travar"}</button>
              <button type="button" disabled={questions.length>=50||questions[active.question].endSeconds*2-questions[active.question].startSeconds>duration} onClick={()=>{const q=questions[active.question!];const length=q.endSeconds-q.startSeconds;review({questionBoxes:[...questions,{...q,id:crypto.randomUUID(),startSeconds:q.endSeconds,endSeconds:q.endSeconds+length}]});}}>Duplicar</button>
              <button type="button" onClick={()=>review({questionBoxes:questions.filter((_,i)=>i!==active.question)})}>Excluir</button>
            </div>
          </section>:active.phrase!==undefined&&phrases[active.phrase]?<PhraseProperties key={"phrase-"+active.phrase}
            item={phrases[active.phrase]} duration={duration} notify={notify}
            change={(v,group)=>changePhrase(active.phrase!,v,group)}
            play={()=>{setComposition(true);listen(false,active);}}
            remove={()=>{review({textOverlays:phrases.filter((_,i)=>i!==active.phrase)});seek(active.start);}}
            duplicate={()=>duplicatePhrase(active.phrase!)}/>:active.track===3&&project?<section className="fc-properties fc-cue">
            <div>Tempos do padrão {patternLock()}</div>
            <label>Texto do padrão
              <textarea aria-label="Texto do padrão" rows={5} maxLength={300} value={blankPattern??project.usagePattern} onBlur={()=>setBlankPattern(undefined)}
                onFocus={()=>patternGroup.current=Symbol()}
                onChange={e=>{
                  if(!e.target.value.trim()){setBlankPattern(e.target.value);return;}
                  setBlankPattern(undefined);review({usagePattern:e.target.value},undefined,patternGroup.current);selectPattern();}}/>
            </label>
            <small>A prévia e o MP4 exibem até três linhas.</small>
            <Field label="Início do padrão" disabled={project.usagePatternLocked} value={clock(active.start)}
              commit={start=>patternTime(start,start+active.end-active.start)}/>
            <Field label="Fim do padrão" disabled={project.usagePatternLocked} value={clock(active.end)}
              commit={end=>patternTime(active.start,end)}/>
            <Field label="Duração do padrão" disabled={project.usagePatternLocked} value={clock(active.end-active.start)}
              commit={length=>patternTime(active.start,active.start+length)}/>
          </section>:active.finalIndex!==undefined?<section className="fc-properties" key={"mark-"+active.finalIndex}>
            <strong>{active.label} · Gravação original</strong>
            <Field label="Início do corte final" value={clock(active.start)} commit={start=>editMark(active.finalIndex!,{start,end:active.end})}/>
            <Field label="Fim do corte final" value={clock(active.end)} commit={end=>editMark(active.finalIndex!,{start:active.start,end})}/>
            <Field label="Duração do corte final" value={clock(active.end-active.start)} commit={length=>editMark(active.finalIndex!,{start:active.start,end:active.start+length})}/>
            {joinControls(active)}
            <button onClick={()=>listenPause({...active,parts:[{start:active.start,end:active.end}]},true)}>Ouvir emenda</button>
            <button className="fc-delete" onClick={()=>editMark(active.finalIndex!)}>Excluir corte final</button>
            <p>O Studio ajusta os tempos após os cortes anteriores e aplica esta marca na cópia final para YouTube.</p>
          </section>:active.pause?<section className="fc-silences" key={active.start}>
            <strong>{active.label}</strong>
            <p>{clock(active.start)} – {clock(active.end)} · {(active.end-active.start).toFixed(3)} s</p>
            <button disabled={!!pending.length} aria-pressed={active.decision?.action==="keep"}
              onClick={()=>saveSilence(active.start,revised(active,{start:active.start,end:active.end,action:"keep"}))}>Preservar</button>
            <button disabled={!canTrim} aria-pressed={active.decision?.action==="remove"}
              onClick={()=>trim(active,limits(active).from,limits(active).to)}>Suprimir</button>
            <button disabled={!!pending.length} aria-pressed={!active.decision||active.decision.action==="auto"}
              onClick={()=>saveSilence(active.start,revised(active,active.decision?.transition?{start:active.start,end:active.end,action:"auto",transition:active.decision.transition}:undefined))}>Automático</button>
            {canTrim&&active.decision?.action!=="keep"&&<div className="fc-properties">
              <Field label="Início da supressão" value={clock(limits(active).from)} commit={t=>trim(active,t,limits(active).to)}/>
              <Field label="Fim da supressão" value={clock(limits(active).to)} commit={t=>trim(active,limits(active).from,t)}/>
            </div>}
            <p>{active.detail}</p>
            {canTrim&&active.decision?.action!=="keep"&&<p>Arraste as alças na faixa ou edite os tempos para definir a supressão manual.</p>}
            {!!active.parts?.length&&canTrim&&joinControls(active)}
            <button onClick={()=>listenPause(active,false)}>Ouvir original</button>
            <button disabled={!active.parts?.length} onClick={()=>listenPause(active,true)}>Ouvir emenda</button>
          </section>:active.cue!==undefined&&project?<CueProperties mediaBase={studio+"/images/"+encodeURIComponent(intentionId)+"/"} key={"cue-"+active.cue+"-"+project.correctedSubtitles?.length} index={active.cue} project={project}
            change={review} painting={!!captionBrush}
            paint={()=>{setPaintQuestions(null);setCaptionBrush(captionBrush?undefined:project.correctedSubtitles?.[active.cue!]?.highlightStyle??defaultStyle);}}
            selectAllCues={()=>selectBatch(new Set(project.correctedSubtitles?.map((_,i)=>i)))} previewWords={()=>listen(false,undefined,true)} remove={()=>removeCue(active.cue!)} notify={notify} duration={duration} listen={listen}
            playing={playing&&!!audition} repeat={!!audition?.repeat}/>:active.track===7&&active.overlay!==undefined&&images[active.overlay]?.free?
            <FreeTransition key={active.overlay} duration={duration} clip={images[active.overlay].free!} notify={notify}
              begin={()=>beginImage(active.overlay!)} finish={finishImage}
              change={free=>changeImage(active.overlay!,{...images[active.overlay!],free,startSeconds:free.startSeconds,durationSeconds:free.durationSeconds})}
              play={()=>playEffect(images[active.overlay!])} remove={()=>removeTransition(active.overlay!)}/>:
            active.track===8&&active.overlay!==undefined&&images[active.overlay]?.visual?
            <EffectProperties media={{studio,intentionId,source}} time={time} playing={playing} jump={jumpToKey} draw={()=>{
                const clip=images[active.overlay!].visual!;
                jumpToKey(keyCursor(clip,time).inside?time:clip.startSeconds);
                setDrawRegion(active.overlay);
              }} key={active.overlay} clip={images[active.overlay].visual!} duration={duration} notify={notify}
              begin={()=>beginImage(active.overlay!)} finish={finishImage}
              change={visual=>changeImage(active.overlay!,{...images[active.overlay!],visual,startSeconds:visual.startSeconds,durationSeconds:visual.durationSeconds})}
              play={()=>{setSimulateEffects(true);playEffect(images[active.overlay!]);}}
              duplicate={()=>addEffect(images[active.overlay!].visual)} remove={()=>removeTransition(active.overlay!)}/>:
            active.overlay!==undefined&&images[active.overlay]?<>
            {active.track===6?<button onClick={()=>{
              saveImages({index:active.overlay!,before:images,after:images.filter((_,i)=>i!==active.overlay)});
              setSelected(undefined);setEditing(undefined);
            }}>Remover zoom</button>:<div className="fc-asset" key={"asset"+active.overlay}>{picture(active.file!)}{active.label}
              <BrollLock item={images[active.overlay]} index={active.overlay} toggle={()=>toggleLock(active.overlay!)}/>
              <TapeButton item={images[active.overlay]} index={active.overlay} toggle={()=>toggleTape(active.overlay!)}/>
            </div>}
            {active.track===1&&<div className="fc-bar">
              <button type="button" title="Criar logo após esta B-roll" onClick={()=>duplicateMedia(active.overlay!,false)}>Duplicar</button>
              <button type="button" onClick={()=>duplicateMedia(active.overlay!,true)}>Duplicar na agulha</button>
            </div>}
            <MotionProperties key={"motion"+active.overlay} camera={active.track===6} item={images[active.overlay]}
              begin={()=>beginImage(active.overlay!)} finish={finishImage} notify={notify}
              play={()=>playEffect(images[active.overlay!])}
              change={effects=>changeImage(active.overlay!,{...images[active.overlay!],effects})}/>
            <BrollProperties playhead={time} hasAudio={streams[mediaBase+encodeURIComponent(images[active.overlay].filename)]} camera={active.track===6} key={active.overlay} item={images[active.overlay]} duration={duration}
              horizontal={intentionId.startsWith("video-")} notify={notify}
              begin={()=>beginImage(active.overlay!)} finish={finishImage}
              change={v=>changeImage(active.overlay!,v)}/>
          </>:<>
          {active.file&&<div className="fc-picture" key={active.file}>{picture(active.file)}</div>}
          <h3>{active.label}</h3>
          <p>Início　{clock(active.start)}<br/>Fim　{clock(active.end)}<br/>Duração　{clock(active.end-active.start)}</p>
          {active.end>duration&&<p>O fim ultrapassa a gravação.</p>}
          <p>{active.detail}</p></>}
          {owner&&element&&<LinkedControls key={owner.track+"-"+(owner.cue??owner.phrase??owner.overlay)+"-"+active.linked?.side}
            owner={owner} side={active.linked?.side} value={"transitions" in element?element.transitions:undefined} duration={duration} change={editLink}
            play={(a,b)=>{setSimulateTransitions(true);playEffect({startSeconds:a,durationSeconds:b-a});}}/>}
        </>}
        </div>
        <div hidden={!showProject}>
        {onSettings&&project?.silenceSettings&&<details ref={silencePanel} style={{fontSize:13,marginBottom:8}}>
          <summary style={{cursor:"pointer",paddingBlock:6}}>Silêncios · parâmetros da produção</summary>
          <div className="fc-properties">
            <label><input type="checkbox" checked={!!project.skipSilenceCuts} disabled={analyzing}
              onChange={e=>{onSkipSilences?.(e.target.checked);setSimulateSilences(false);}}/> Não cortar os silêncios</label>
            <SilenceSliders settings={project.silenceSettings} disabled={analyzing} change={settings=>{
              if(settings.minSilence!==project.silenceSettings!.minSilence){
                setSimulateSilences(false);setAudition(undefined);
                if(active?.track===5)setSelected(undefined);
              }
              onSettings(settings);
            }}/>
            <small>{analysis?.minimum===project.silenceSettings.minSilence?
              "Tempo removível e margem atualizam a fita imediatamente.":"Clique em Analisar silêncios para detectar as pausas com este mínimo."}</small>
          </div>
        </details>}
        {onEdges&&<details ref={fadesPanel} style={{fontSize:13,marginBottom:8}}>
          <summary style={{cursor:"pointer",paddingBlock:6}}>Transições · abertura e encerramento</summary>
          {edgeKeys.map(edge=><TransitionControls key={edge} {...transitionProps} seam={edgeSeam(edge)}
            value={project?.edgeFades?.[edge]} change={v=>updateEdge(edge,v)}/>)}
          <small>Aplicadas na cópia final para YouTube. Use a prévia individual para conferir o efeito.</small>
        </details>}
        {onArea&&project?.subtitleSafeArea&&!intentionId.startsWith("video-")&&
          <details style={{fontSize:12,marginBottom:8}}>
            <summary style={{cursor:"pointer",paddingBlock:6}}>Área segura das legendas · projeto</summary>
            <CaptionMargins area={project.subtitleSafeArea} change={area=>{onArea(area);setGuides(true);}}/>
          </details>}
        {project?.finalMarks&&project.finalMarks.source!==source&&<div role="alert">
          As marcas de corte pertencem a outra gravação.
          <button onClick={()=>onMarks?.(undefined)}>Descartar marcas incompatíveis</button>
        </div>}
        {!model.stats&&project?.silenceReview&&<p>Revisão importada. Clique em Analisar silêncios para conferir as decisões.</p>}
        {!!pending.length&&<div role="alert">{pending.length} decisões incompatíveis com a gravação ou análise. Confira a origem antes de renderizar.
          <button onClick={()=>{
            const decisions=project!.silenceReview!.decisions.filter(d=>!pending.includes(d));
            saveSilence(0,decisions.length?{source,decisions}:undefined);
          }}>Descartar incompatíveis</button></div>}
        <strong>Resumo da produção</strong>
        <div><strong>{project?.title||"Produção"}</strong>
            <p>Selecione um bloco para ver os detalhes. {composition?"A composição acompanha o tempo original. Os controles de simulação afetam somente a reprodução.":"Gravação sem sobreposições."}</p>
            {tracks.map(([name,color],i)=><div key={name} style={{color}}>{name} · {(i===7?bars.length:0)+model.items.filter(x=>!x.offTape&&x.track===i).length}</div>)}</div>
        {model.stats&&<section className="fc-silences" aria-label="Estatísticas de silêncio">
          <strong>Silêncios · {model.stats.detected}</strong>
          <div style={{color:"#ffad67"}}>Com supressão prevista · {model.stats.eligible}</div>
          <div style={{color:"#79ddb3"}}>Preservados por inteiro · {model.stats.kept}</div>
          <div>Com proteção de B-roll, transição ou efeito · {model.stats.protectedCount}</div>
          <div>Gravação · {clock(duration)}</div>
          <div>Cortes manuais · −{clock(model.stats.manualTime)}</div>
          <div>Silêncios · −{clock(model.stats.saved)}</div>
          {withFinalMarks!==undefined&&<div>Cortes finais do rolo · −{clock(Math.max(0,model.stats.projected-withFinalMarks))}</div>}
          <strong>Estimativa · {clock(withFinalMarks??model.stats.projected)}</strong>
          <p>Laranja indica supressão automática, vermelho indica supressão manual, cinza indica proteção de B-roll, transição ou efeito e verde indica trechos preservados. A estimativa exclui os cortes definidos diretamente no MP4 editado.</p>
        </section>}
        <p>Silêncios · {model.silence}</p>
        {!!marks.length&&<p>Marcas de corte final · {marks.length}. Para ouvir as emendas, ative Simular cortes manuais finais.</p>}
        {!!model.notes.length&&<details><summary>Fora da fita ({model.notes.length})</summary>
          {model.notes.map((note,i)=><p key={i}>{note}</p>)}</details>}
        </div>
      </aside>}
      {!original&&<aside>
        {!!originalMarks?.intervals.length&&<p>As marcas do rolo original entram na geração do MP4. Simule essas marcas no editor visual da gravação original.</p>}
        <strong>{cuts.length} {cuts.length===1?"corte":"cortes"} · {clock(Math.max(0,remaining))}</strong>
        <p>Divida com <b>S</b> em dois pontos. Clique no trecho entre eles e pressione <b>Delete</b>.</p>
        <p>Ou marque entrada e saída com <b>I</b> e <b>O</b>. Arraste as bordas vermelhas para ajustar.</p>
        {cuts.map((cut,i)=><div key={i} className="fc-item">
          <button onClick={()=>{seek(Math.max(0,cut.startSeconds-1));select(cut);}} title="Ir para um segundo antes do corte">
            {clock(cut.startSeconds)} – {clock(cut.endSeconds)}</button>
          <button disabled={busy} onClick={()=>commit(cuts.filter(c=>c!==cut))} aria-label={"Restaurar corte "+(i+1)}>↶</button>
        </div>)}
      </aside>}
    </div>
    <div className="fc-bar">
      <button onClick={()=>seek(0)} aria-label="Ir para o início do rolo" title="Ir para o início do rolo">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="currentColor"><path d="M2 3h2v14H2zM17 3 6 10l11 7z"/></svg>
      </button>
      <button onClick={()=>advance(-1)} aria-label="Voltar um quadro" title="Voltar um quadro (←) ou dez (Shift + ←)">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="currentColor"><path d="M12 3 2 10l10 7zM15 3h2v14h-2z"/></svg>
      </button>
      <button onClick={toggle} title="Espaço">
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 20 20" fill="currentColor"><path d={playing?"M4 2h4v16H4zM12 2h4v16h-4z":"M4 2v16l14-8z"}/></svg>
        {playing?" Pausar":" Reproduzir"}
      </button>
      <button onClick={()=>advance(1)} aria-label="Avançar um quadro" title="Avançar um quadro (→) ou dez (Shift + →)">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="currentColor"><path d="M8 3v14l10-7zM3 3h2v14H3z"/></svg>
      </button>
      <button onClick={()=>seek(duration)} aria-label="Ir para o final do rolo" title="Ir para o final do rolo">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="currentColor"><path d="M16 3h2v14h-2zM3 3v14l11-7z"/></svg>
      </button>
      <button ref={expandButton} onClick={enterScreen} title="Reproduzir em tela cheia" aria-label="Reproduzir em tela cheia">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>
          <path d="M10 8v8l6-4z" fill="currentColor" stroke="none"/>
        </svg>
      </button>
      <div style={{display:"flex",alignItems:"center"}}>
        <output>{clock(time)} / {clock(duration)} · Q {Math.min(index+1,times.length-1)}</output>
        {original&&<button onClick={copyOriginalTime} aria-label="Copiar posição original" title="Copiar posição na gravação original">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/>
          </svg>
        </button>}
      </div>
      {original&&<SilenceTools busy={analyzing||!project?.silenceSettings} hidden={hideSilences} analyze={analyzeSilences}
        clear={clearSilences} toggle={()=>{
          setHideSilences(!hideSilences);
          notify(hideSilences?"Fita de silêncios visível.":"Fita oculta. Simulação e renderização mantêm as configurações atuais.");
        }}/>}
      {original&&<div className="fc-modes" role="group" aria-label="Prévia">
        <button aria-pressed={!composition} onClick={()=>{if(insert)seek(time);setComposition(false);}}>Original</button>
        <button aria-pressed={composition} onClick={()=>setComposition(true)}>Composição</button>
        <button disabled={!composition} aria-pressed={composition&&guides} onClick={()=>setGuides(!guides)} title="Mostrar ou ocultar área segura"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true" style={{verticalAlign:"middle"}}><rect x="1" y="1" width="18" height="18" rx="2"/><rect x="4" y="4" width="10" height="11" strokeDasharray="2 1"/></svg> Área segura</button>
      </div>}
      {!original&&<button aria-pressed={skip} onClick={()=>{setSkip(!skip);setLoop(false);}}>Pular cortes</button>}
      <button aria-pressed={loop} onClick={()=>{setAudition(undefined);setLoop(!loop);setSkip(false);}}>↻ Repetir {selection?"trecho":"tudo"}</button>
    </div>
    <div className="fc-bar">
      {original?<><div role="group" aria-label="Simulação da reprodução" className="fc-simulation">
        <button aria-label="Simular efeitos" aria-pressed={simulateEffects&&composition} onClick={()=>{setSimulateEffects(!composition||!simulateEffects);setComposition(true);}}>Simular efeitos</button>
        <button aria-label="Simular transições" aria-pressed={simulateTransitions&&composition} title="Mostrar os efeitos livres e vinculados da fita Transições na composição"
          onClick={()=>{setSimulateTransitions(!composition||!simulateTransitions);setComposition(true);}}>Simular transições</button>
        <button aria-pressed={simulateManual} disabled={!hasManual&&!simulateManual}
          title="Pular a tesoura e os cortes personalizados aprovados na gravação"
          onClick={()=>setSimulateManual(!simulateManual)}>Simular cortes manuais</button>
        <button aria-pressed={simulateSilences} disabled={!hasSilence&&!simulateSilences}
          title={project?.skipSilenceCuts?"Supressão desativada na produção":!model?.stats?"Use Analisar silêncios primeiro":"Pular apenas os trechos em laranja e vermelho"}
          onClick={()=>setSimulateSilences(!simulateSilences)}>Simular supressão de silêncios</button>
        <button aria-pressed={simulateFinals} disabled={!marks.length&&!simulateFinals}
          title="Pular as marcas de corte final do rolo original"
          onClick={()=>setSimulateFinals(!simulateFinals)}>Simular cortes manuais finais</button>
      </div>
      <span className="fc-sim-time">{audition?.parts?(audition.parts.length?(active?.finalIndex!==undefined?"Emenda do corte final":"Emenda da pausa"):"Pausa original"):audition?.effect?"Prévia do efeito":audition?"Fala isolada":simulated?
        "Simulação · "+clock(plan.at(time).elapsed)+" / "+clock(plan.remaining):
        project?.skipSilenceCuts?"Supressão desativada na produção":!model?.stats?"Analise os silêncios para simular a supressão.":
        !hasSilence?"Nenhum silêncio elegível.":"← / →　1 quadro　·　Shift + ← / →　10 quadros　·　Espaço　Reproduzir ou pausar"}</span></>:<>
      <button disabled={busy} onClick={split}>✂ Gilete (S)</button>
      <button onClick={markIn}>Entrada (I)</button><button onClick={markOut}>Saída (O)</button>
      <button className="fc-delete" onClick={remove} disabled={busy||!selection}>{removed?"Restaurar":"Excluir trecho"}</button>
      <button disabled={busy||!past.current.length} onClick={()=>undo()} title="Desfazer (Ctrl/⌘ Z)">↶</button>
      <button disabled={busy||!future.current.length} onClick={()=>undo(true)} title="Refazer (Ctrl/⌘ Shift Z)">↷</button>
      <span>{mark!==undefined?"I "+clock(mark):selection?clock(selection.startSeconds)+" – "+clock(selection.endSeconds):""}</span>
      </>}
      <button onClick={()=>setZoom(Math.max(1,zoom/2))} aria-label="Diminuir zoom">−</button>
      <button onClick={()=>setZoom(1)} title="Ajustar à janela">{zoom}×</button>
      <button onClick={()=>setZoom(Math.min(1024,zoom*2))} aria-label="Aumentar zoom">+</button>
    </div>
    <div ref={stack} className={model?"fc-stack":undefined} style={model?undefined:{display:"contents"}}>
    {model&&<div className="fc-labels" style={{height:stripHeight}}>
      <span className="fc-ruler-corner" aria-hidden="true" style={{height:rulerHeight}}/>
      <div style={{top:38}}>Vídeo</div><div style={{top:104}}>Áudio</div>
      {tracks.map(([name,color],i)=>i===5&&hideSilences?null:<div key={name} style={{top:model.offsets[i]+(i>=8?extraLane:0),color,whiteSpace:"nowrap"}}>
        {i===5?<button title="Configurar silêncios" aria-label="Configurar silêncios" onClick={showSilencePanel}
          style={{color,margin:0,fontSize:12}}>Silêncios ⚙</button>:name}
        {i===8&&<button style={{marginLeft:2,padding:1,color:"#62ded0"}} title="Pixelizar região na agulha · arraste na prévia" aria-label="Pixelizar região" onClick={()=>addEffect(undefined,true)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 1h4v4H1zM11 1h4v4h-4zM6 6h4v4H6zM1 11h4v4H1zM11 11h4v4h-4z"/></svg>
        </button>}
        {i===8&&<button aria-label="Inserir efeito" title="Inserir efeito na agulha" onClick={()=>addEffect()}>
          <svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2"><path d="M10 2v16M2 10h16"/></svg>
        </button>}
        {i===7&&<button aria-label="Inserir transição" title="Inserir transição na agulha" onClick={insertTransition}
          style={{marginLeft:2,padding:1,color:"inherit"}}>
          <svg width="15" height="15" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2"><path d="M10 2v16M2 10h16"/></svg>
        </button>}
        {i===6&&<button aria-label="Inserir zoom" title="Inserir zoom na agulha" onClick={addZoom}>
          <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2"><path d="M10 2v16M2 10h16"/></svg>
        </button>}
        {(i===0||i===4)&&<button aria-label={i===0?"Inserir legenda":"Marcar corte final"}
          title={i===0?"Inserir legenda na gravação original":"Marcar corte final na gravação original"}
          aria-pressed={!!drawing&&i===drawTrack}
          disabled={i===4&&!!project?.finalMarks&&project.finalMarks.source!==source}
          onClick={()=>{
            video.current?.pause();setAudition(undefined);
            const cancel=drawing&&i===drawTrack;
            setDrawing(cancel?undefined:i===0?"cue":"cut");
            notify(cancel?"Marcação cancelada.":"Arraste na faixa "+name+". Esc cancela.");
          }}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2"><path d="M10 2v16M2 10h16"/></svg>
        </button>}
      </div>)}
    </div>}
    {/* Keep the ruler outside the horizontal scroller so sticky follows the track stack. */}
    {model&&<div className="fc-ruler" style={{height:rulerHeight}}
      onPointerDown={e=>{
        if(!e.isPrimary||e.button!==0)return;
        strip.current?.setPointerCapture(e.pointerId);
        scrub(e.clientX,false);
      }}
      onWheel={e=>{
        const delta=e.deltaX||(e.shiftKey?e.deltaY:0);
        if(delta&&scroll.current)scroll.current.scrollLeft+=delta;
      }}>
      {selectedEffect?.region&&<span aria-hidden="true" data-keyframe-range="" style={{
        left:selectedEffect.startSeconds*scale-left,width:selectedEffect.durationSeconds*scale,
        bottom:0,boxSizing:"border-box",background:"rgba(45,212,191,.2)",
        borderInline:"1px solid #67e8da",borderBottom:"3px solid #67e8da",pointerEvents:"none"
      }}/>}
      {ticks}
      <i className="fc-head" style={{left:headLeft-left}}/>
    </div>}
    <div ref={scroll} className="fc-scroll" onScroll={e=>setLeft(e.currentTarget.scrollLeft)}>
      <div ref={strip} className="fc-strip" data-crosshair={(crosshair||!!box)||undefined} onPointerDownCapture={startSelection} style={{width:width*zoom,height:stripHeight}}
        onPointerDown={e=>{
          const y=e.clientY-e.currentTarget.getBoundingClientRect().top;
          if(model&&y>=150&&active?.phrase===undefined&&active?.track!==8)setProjectTab(true);
          e.currentTarget.setPointerCapture(e.pointerId);scrub(e.clientX,y>rulerHeight);
        }}
        onPointerMove={e=>{
          if(marquee.current){updateBox(e);return;}
          if(markDrag.current)moveMark(e.pointerId,e.clientX);
          else if(silenceDrag.current)moveSilence(e.pointerId,e.clientX);
          else if(cueDrag.current)moveCue(e.pointerId,e.clientX);
          else if(gesture.current?.pointer)moveImage(e.pointerId,e.clientX);
          else if(e.currentTarget.hasPointerCapture(e.pointerId))scrub(e.clientX,false);
        }}
        onPointerUp={e=>{
          if(marquee.current?.id===e.pointerId){
            updateBox(e);marquee.current=null;setBox(undefined);return;
          }
          if(markDrag.current?.id===e.pointerId){finishMark(false);return;}
          if(silenceDrag.current?.id===e.pointerId){finishSilence(false);return;}
          if(cueDrag.current?.id===e.pointerId){finishCue(false);return;}
          const g=gesture.current,p=g?.pointer;
          if(!g||!p||p.id!==e.pointerId)return;
          if(!p.moved){
            const id=model?.items.findIndex(item=>item.overlay===g.index)??-1;
            if(model&&id>=0)pick(model.items[id],id,true);
          }
          finishImage(false);
        }}
        onLostPointerCapture={e=>{
          if(marquee.current?.id===e.pointerId){
            setBatch(marquee.current.previous);marquee.current=null;setBox(undefined);return;
          }
          if(markDrag.current?.id===e.pointerId)finishMark(true);
          if(silenceDrag.current?.id===e.pointerId)finishSilence(true);
          if(cueDrag.current?.id===e.pointerId)finishCue(true);
          if(gesture.current?.pointer?.id===e.pointerId)finishImage(true);
        }}>
        {!model&&ticks}
        {tiles.map(i=><img key={i} draggable={false} alt="" style={{left:i*84}}
          src={"data:image/jpeg;base64,"+thumbs[Math.min(thumbs.length-1,Math.floor(i*84/scale/step))]}/>)}
        {model&&<div className="fc-wave"><Wave peaks={peaks} left={left} width={width} scale={scale}/></div>}
        {model?.offsets.map((y,i)=>i===5&&hideSilences?null:<div key={i} className="fc-line" style={{top:y}}/>)}
        {model&&drawing&&<div className="fc-draw" data-kind={drawing} style={{top:model.offsets[drawTrack],height:model.offsets[drawTrack+1]-model.offsets[drawTrack]}}
          onPointerDown={e=>beginMark(e)}/>}
        {model&&markDraft&&<div className="fc-mark" data-kind={drawing} style={{top:model.offsets[drawTrack]+2+(markDrag.current?.row??0)*29,
          left:markDraft.start*scale,width:(markDraft.end-markDraft.start)*scale}}/>}
        {box&&<div className="fc-marquee" style={box}/>}
        {model&&bars.map(({key,...bar})=><TransitionBar key={key} {...bar} scale={scale} top={extraLane?model.offsets[8]:model.offsets[7]}/>)}
        {model?.items.map((item,id)=>{
          if(item.offTape||(hideSilences&&item.track===5))return null;
          if(drawing!=="cue"&&markDraft&&item.finalIndex!==undefined&&item.finalIndex===markDrag.current?.index)return null;
          const x=item.start*scale,end=Math.min(duration,item.end)*scale;
          if(end<left||x>left+width)return null;
          if(item.linked&&project){
            const {owner,side}=item.linked;
            const effect=((linkedItem)=>linkedItem&&"transitions" in linkedItem?linkedItem.transitions?.[side]:undefined)(ownerItem(project,owner));
            return <LinkedBar key={"linked-"+id} item={item} top={model.offsets[7]+2+item.row*29} scale={scale}
              selected={selected===id} select={()=>pick(item,id,true)}
              resize={seconds=>effect&&editLink(owner,side,{...effect,durationSeconds:seconds})}/>;
          }
          const visual=item.overlay===undefined?undefined:images[item.overlay]?.visual;
          const currentKey=visual?.keyframes?.length?keyCursor(visual,time).current:undefined;
          const fx=item.overlay===undefined?undefined:images[item.overlay].effects;
          const locked=isLocked(item);
          const hidden=item.cue!==undefined&&project?.correctedSubtitles?.[item.cue]?.visible===false;
          return <button data-effect={item.track===8?item.overlay!-firstEffect:undefined} data-phrase={item.phrase} data-pattern={item.track===3||undefined} data-locked={locked||undefined} key={item.overlay===undefined?id:"broll-"+item.overlay} className="fc-block" data-transition={item.track===7?item.overlay!-firstTransition:undefined} data-zoom={item.track===6?item.overlay!-mediaCount:undefined} data-broll={item.overlay} data-cue={item.cue} data-batch={item.cue!==undefined&&batch.has(item.cue)||undefined} data-final={item.finalIndex} aria-current={selected===id}
            title={item.cue!==undefined?(hidden?"Oculta · ":"")+(locked?"Tempos travados · ":"")+item.label+" · "+clock(item.start)+" – "+clock(item.end)+" · Shift + arraste para selecionar várias legendas":locked&&item.track===3?"Padrão travado":locked?"Tempos travados · "+item.label:item.label+" · "+clock(item.start)+" – "+clock(item.end)}
            style={{top:model.offsets[item.track]+(item.track===8?extraLane:0)+2+item.row*29,left:x,width:Math.max(2,end-x),
              background:hidden?"#a3a3a3":item.background??tracks[item.track][1],
              boxShadow:hidden?"none":undefined,paddingLeft:hidden&&!locked?Math.min(10,Math.max(0,end-x-18)):undefined}}
            onPointerDown={e=>{
              e.stopPropagation();
              if(locked||e.button!==0||!e.isPrimary||gesture.current||cueDrag.current||silenceDrag.current)return;
              setProjectTab(false);
              const grip=(e.target as HTMLElement).dataset.grip as Grip|undefined;
              if(item.cue!==undefined&&captionBrush){pick(item,id,true);return;}
              if(item.question!==undefined){
                if(paintQuestions){pick(item,id,true);return;}
                video.current?.pause();setAudition(undefined);
                strip.current!.setPointerCapture(e.pointerId);
                cueDrag.current={question:item.question,id:e.pointerId,index:-1,x:e.clientX,scale,time,grip:grip??"move",targets:snap?[time,...model.items.filter(b=>b.track===0).flatMap(b=>[b.start,b.end])]:[],initial:{start:item.start,end:item.end,text:item.label}};
                return;
              }
              if(item.phrase!==undefined){
                video.current?.pause();setAudition(undefined);selectPhrase(item.phrase);
                strip.current!.setPointerCapture(e.pointerId);
                cueDrag.current={phrase:item.phrase,id:e.pointerId,index:-1,x:e.clientX,scale,time,grip:grip??"move",
                  targets:snap?[time,...model.items.filter(b=>b.track===0).flatMap(b=>[b.start,b.end])]:[],
                  initial:{start:item.start,end:item.end,text:item.label}};
                return;
              }
              if(item.track===3){
                video.current?.pause();setAudition(undefined);selectPattern();
                strip.current!.setPointerCapture(e.pointerId);
                cueDrag.current={pattern:true,id:e.pointerId,index:-1,x:e.clientX,scale,time,grip:grip??"move",
                  targets:snap?[time,...model.items.filter(b=>b.track===0).flatMap(b=>[b.start,b.end])]:[],
                  initial:{start:item.start,end:item.end,text:item.label}};
                return;
              }
              if(item.finalIndex!==undefined){beginMark(e,item);return;}
              if(item.pause&&(grip==="start"||grip==="end")){
                strip.current!.setPointerCapture(e.pointerId);
                video.current?.pause();setAudition(undefined);
                silenceDrag.current={id:e.pointerId,block:item,x:e.clientX,scale,time,side:grip};
                return;
              }
              if(item.overlay===undefined&&item.cue===undefined)return;
              const targets=snap?[time,...model.items.filter(b=>b.track===0&&b.cue!==item.cue).flatMap(b=>[b.start,b.end])]:[];
              strip.current!.setPointerCapture(e.pointerId);
              if(item.cue!==undefined){
                video.current?.pause();setAudition(undefined);setEditing(undefined);setCueIndex(item.cue);
                cueDrag.current={id:e.pointerId,index:item.cue,x:e.clientX,scale,time,grip:grip??"move",targets,
                  initial:baseProject!.correctedSubtitles![item.cue]};
              }else if(item.overlay!==undefined)beginImage(item.overlay,{id:e.pointerId,x:e.clientX,grip:grip??"move",targets,moved:false});
            }} onClick={e=>{if(item.cue!==undefined&&(e.ctrlKey||e.metaKey||e.shiftKey))return;if(item.question!==undefined||locked||(item.phrase===undefined&&item.track!==3&&item.overlay===undefined&&item.cue===undefined)||!e.detail)pick(item,id,true);}}>
            {hidden&&<CaptionEye hidden/>}
            {locked&&<LockIcon locked/>}
            {item.overlay!==undefined&&item.overlay<mediaCount&&<Speaker item={images[item.overlay]}/>}
            {fx&&<svg aria-label="Efeitos" style={{flex:"none",pointerEvents:"none"}} width="28" height="14" viewBox="0 0 28 14" stroke="currentColor" fill="none">
              {!!fx.fadeInSeconds&&<path d="M1 12L6 2V12Z" fill="currentColor"/>}
              <circle cx="13" cy="6" r="4"/><path d="M16 9l4 4M11 6h4"/>
              {(fx.endScale??fx.startScale??100)>(fx.endScale===undefined?100:fx.startScale??100)&&<path d="M13 4v4"/>}
              {!!fx.fadeOutSeconds&&<path d="M22 12V2L27 12Z" fill="currentColor"/>}
            </svg>}
            {item.file&&picture(item.file)}{item.label}
            {visual&&pendingReview(visual)&&<>
              <span aria-label="Revisão pendente" style={{position:"absolute",bottom:0,left:0,right:0,height:4,background:"#ffc145",pointerEvents:"none"}}/>
              {visual.review?.gaps.map(g=><span key={g.start} aria-hidden="true" style={{position:"absolute",bottom:0,height:7,
                left:100*g.start/visual.durationSeconds+"%",width:100*(g.end-g.start)/visual.durationSeconds+"%",
                background:"#e02b38",pointerEvents:"none"}}/>)}
            </>}
            {visual?.keyframes?.map(point=><span key={point.time} data-keyframe={point.time}
              title={"Keyframe · "+clock(visual.startSeconds+point.time)}
              onPointerDown={e=>e.stopPropagation()}
              onClick={e=>{e.stopPropagation();pick(item,id,true);jumpToKey(visual.startSeconds+point.time);}}
              style={{position:"absolute",zIndex:2,top:3,left:"clamp(6px,"+(100*point.time/visual.durationSeconds)+"%,calc(100% - 6px))",
                width:9,height:9,boxSizing:"border-box",border:"1px solid #09233c",background:currentKey===point?"#ffbf36":"#fff",
                transform:"translateX(-50%) rotate(45deg)",cursor:"pointer",pointerEvents:"auto"}}/>)}
            {item.pause&&selected===id&&canTrim&&item.decision?.action!=="keep"&&<>
              <b data-grip="start" title="Início da supressão" style={{left:100*(limits(item).from-item.start)/(item.end-item.start)+"%"}}/>
              <b data-grip="end" title="Fim da supressão" style={{right:100*(item.end-limits(item).to)/(item.end-item.start)+"%"}}/>
            </>}
            {!locked&&(item.phrase!==undefined||item.question!==undefined||item.track===3||item.finalIndex!==undefined||item.overlay!==undefined||item.cue!==undefined)&&<><b data-grip="start" title="Ajustar início"/><b data-grip="end" title="Ajustar fim"/></>}
          </button>;
        })}
        {!model&&<Wave peaks={peaks} left={left} width={width} scale={scale}/>}
        {selection&&<div className="fc-selection" style={bounds(selection)}/>}
        {edges.map(t=><i key={t} style={{left:t*scale}}/>)}
        {cuts.map((original,i)=>{
          const cut=drag?.index===i?drag.cut:original;
          return <div className="fc-cut" key={i} style={bounds(cut)}>
            {(["startSeconds","endSeconds"] as const).map(side=>
              <button key={side} disabled={busy} aria-label={side==="startSeconds"?"Ajustar início":"Ajustar fim"}
                onPointerDown={e=>{e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);setDrag({index:i,cut});}}
                onPointerMove={e=>{
                  if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
                  const t=position(e.clientX);
                  const next={...original,[side]:t};
                  if(next.startSeconds>=next.endSeconds)return;
                  setDrag({index:i,cut:next});seek(t);
                }}
                onPointerCancel={()=>setDrag(undefined)}
                onPointerUp={()=>{if(drag){commit(cuts.map(c=>c===original?drag.cut:c));setDrag(undefined);}}}/>)}
          </div>;
        })}
        {mark!==undefined&&<i style={{left:mark*scale,background:"#ffd261"}}/>}
        <i className="fc-head" style={{left:headLeft}}/>
      </div>
    </div>
    </div>
    <footer>
      {original?<>
      <button disabled={!history.current.past.length||!!draft||!!cueDraft||!!silenceDraft||!!drawing||!!markDraft} onClick={()=>restoreEdit(false)}>↶ Desfazer</button>
      <button disabled={!history.current.future.length||!!draft||!!cueDraft||!!silenceDraft||!!drawing||!!markDraft} onClick={()=>restoreEdit(true)}>↷ Refazer</button>
      <button aria-pressed={snap} title="Encaixar no cursor e nas bordas das legendas" onClick={()=>setSnap(!snap)}>Encaixe</button>
      <span role="status">{markDraft?
        clock(markDraft.start)+" – "+clock(markDraft.end)+" · "+clock(markDraft.end-markDraft.start):
        cueDraft?
        clock(cueDraft.start)+" – "+clock(cueDraft.end)+" · "+(cueDraft.end-cueDraft.start).toFixed(3)+" s":
        draft&&editingImage?
        clock(editingImage.startSeconds)+" – "+clock(editingImage.startSeconds+editingImage.durationSeconds)+" · "+editingImage.durationSeconds.toFixed(3)+" s":
        status||(media.reused?"Prévia reutilizada":"Prévia pronta")+" · Arraste legendas e B-rolls pelo centro ou pelas bordas."}</span>
      <button className="fc-primary" disabled={!!draft||!!cueDraft||!!silenceDraft||!!drawing||!!markDraft} onClick={()=>{
        const empty=project?.correctedSubtitles?.findIndex(c=>!c.text.trim())??-1;
        if(empty>=0){notify("Preencha o texto da legenda "+(empty+1)+" antes de exportar.");return;}
        notify(onJson()?"Configuração JSON exportada.":"Falha ao exportar. Confira o título, o roteiro e os campos no Studio.");}}>Exportar JSON</button>
      <button className="fc-primary fc-generate" disabled={analyzing||!!draft||!!cueDraft||!!silenceDraft||!!drawing||!!markDraft}
        onClick={openRender}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
          <rect x="2" y="4" width="20" height="16" rx="3"/><path fill="currentColor" stroke="none" d="M10 8v8l6-4z"/>
        </svg>
        Gerar vídeo final
      </button>
      </>:<>
      <span role="status">{status||"Cortes aplicados ao Studio. Exporte o JSON para guardá-los. Divisões sem exclusão são temporárias."}</span>
      <button disabled={busy} onClick={()=>notify(onJson()?"JSON exportado com os cortes.":"Confira o título, roteiro e campos do projeto no Studio.")}>Exportar JSON</button>
      {editingTake.picker}
      {editingTake.warning&&<span role="alert">{editingTake.warning}</span>}
      <button disabled={busy||cuts.some(c=>c.endSeconds>duration)} className="fc-primary" onClick={render}>Gerar MP4 final</button>
      </>}
    </footer>
    {renderOpen&&project&&model&&<VisualRender project={project} model={model} duration={duration} source={source}
      intentionId={intentionId} studio={studio} clock={clock} checking={analyzing} checkError={checkError}
      close={()=>setRenderOpen(false)}/>}
  </>;
}
