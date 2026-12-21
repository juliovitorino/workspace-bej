import {sceneDuration} from "../../scripts/bej-scenes.mjs";
import {effectCatalog,effectProtection,effectScopes} from "../../scripts/bej-effects.mjs";
import {clipNames,transitionRanges,linkedSpans,type Side} from "../../scripts/bej-transitions.mjs";
import {silencePlan,union,type SilenceDecision} from "../../scripts/bej-silence-plan.mjs";
import type { VideoProject } from "../services/videoProject";

export type {FinalMarks} from "../../scripts/bej-silence-plan.mjs";
export type TrackProject = Partial<VideoProject> & {
  approved: {start:number;end:number;phrase:string}[];
};
type Range={start:number;end:number};
export type SilenceReport={
  proposed_cuts:Range[];
  min_silence_seconds:number;min_cut_seconds:number;margin_seconds:number;
  timeline?:{source:string;cuts:{startSeconds:number;endSeconds:number}[]};
};
export const tracks=[
  ["Legendas","#f4cf72"],["B-roll","#82bfff"],["Frases","#c2a4ff"],
  ["Padrão","#79ddb3"],["Cortes","#ff9198"],["Silêncios","#ffad67"],["Zoom","#80caff"],["Transições","#c5a2ff"],["Efeitos","#b5dce5"],["Caixinhas","#f9c76a"]
];
export type Block=Range & {track:number;isExample?:boolean;phrase?:number;question?:number;linked?:{owner:Block;side:Side;frame:boolean};offTape?:boolean;finalIndex?:number;pause?:boolean;decision?:SilenceDecision;parts?:Range[];color?:string;background?:string;label:string;detail:string;file?:string;overlay?:number;cue?:number;row:number};

// A silence spanning a splice has two distinct pieces on the recording.
export function restoreRanges(ranges:Range[], cuts:NonNullable<VideoProject["timelineCuts"]>){
  let parts=ranges;
  for(const {startSeconds:start,endSeconds:end} of cuts){
    const gap=end-start;
    parts=parts.flatMap(r=>{
      if(r.end<=start)return [r];
      if(r.start>=start)return [{start:r.start+gap,end:r.end+gap}];
      return [{start:r.start,end:start},{start:end,end:r.end+gap}];
    });
  }
  return parts;
}

export type SilenceAnalysis={source:string;minimum:number;intervals:Range[]};
const seconds=(ranges:Range[])=>ranges.reduce((sum,r)=>sum+r.end-r.start,0);
// Use the recording clock throughout. A pause may yield several removable pieces.
function analyzeRanges(p:TrackProject,duration:number,analysis:SilenceAnalysis){

  const manual=union([...(p.timelineCuts??[]).map(c=>({start:c.startSeconds,end:c.endSeconds})),...p.approved],duration);
  const brolls=union((p.imageOverlays??[]).filter(i=>i.timelineEnabled!==false&&i.protectFromSilenceCuts!==false)
    .map(i=>({start:i.startSeconds,end:i.startSeconds+i.durationSeconds})),duration);
  const transitions=union(transitionRanges(p,duration),duration);
  const effects=union(effectProtection(p.visualEffects),duration);
  const protectedRanges=union([...brolls,...transitions,...effects],duration);
  const {rows,pending}=silencePlan(analysis,duration,p.silenceSettings!,manual,protectedRanges,p.silenceReview,p.skipSilenceCuts);
  const candidates:Range[]=[];
  let eligible=0,protectedCount=0;
  const blocks=rows.map(({pause,parts,decision},i)=>{
    const overlaps=(r:Range)=>r.start<pause.end&&pause.start<r.end;
    const reasons=[brolls.some(overlaps)&&"B-roll",transitions.some(overlaps)&&"transição",effects.some(overlaps)&&"efeito"].filter(Boolean);
    const safe=reasons.length>0;
    if(safe)protectedCount++;
    if(parts.length)eligible++;
    candidates.push(...parts);
    const kept="#79ddb3",protectedColor="#a9b8cb",candidate=decision?.action==="remove"?"#ff8686":"#ffad67";
    const stops:string[]=[];
    const pct=(t:number)=>100*(t-pause.start)/(pause.end-pause.start)+"%";
    const sections=[
      ...parts.map(r=>({...r,color:candidate})),
      ...protectedRanges.filter(r=>r.start<pause.end&&pause.start<r.end).map(r=>({
        start:Math.max(r.start,pause.start),end:Math.min(r.end,pause.end),color:protectedColor
      }))
    ].sort((a,b)=>a.start-b.start);
    let cursor=pause.start;
    for(const part of sections){
      if(cursor<part.start)stops.push(kept+" "+pct(cursor)+" "+pct(part.start));
      stops.push(part.color+" "+pct(part.start)+" "+pct(part.end));
      cursor=part.end;
    }
    if(cursor<pause.end)stops.push(kept+" "+pct(cursor)+" 100%");
    const label="Silêncio "+(i+1)+(safe?" · Proteção":"")+(decision?.action==="keep"?" · Manter":decision?.action==="remove"?" · Manual":parts.length?" · Candidato":" · Preservado");
    const detail=[safe?"Há proteção de "+reasons.join(" e ")+" neste intervalo.":"",
      p.skipSilenceCuts?"Supressão desativada.":decision?.action==="keep"?"Pausa preservada por você.":parts.length?
      "Supressão estimada de "+seconds(parts).toFixed(3)+" s. Trechos em segundos: "+parts.map(r=>r.start.toFixed(3)+"–"+r.end.toFixed(3)).join(", "):
      "Sem trecho elegível após margens, proteção, cortes e duração mínima."].filter(Boolean).join(" ");
    return {...pause,pause:true,decision,parts,label,detail,color:parts.length?candidate:safe?protectedColor:kept,
      background:stops.length>1?"linear-gradient(to right,"+stops.join(",")+")":sections[0]?.color??kept};
  });
  const saved=seconds(candidates),manualTime=seconds(manual);
  return {blocks,candidates,pending,detected:rows.length,eligible,kept:rows.length-eligible,protectedCount,saved,manualTime,
    projected:Math.max(0,duration-manualTime-saved)};
}

export function ownerItem(p:TrackProject,b:Block){
  if(b.cue!==undefined)return p.correctedSubtitles?.[b.cue];
  if(b.phrase!==undefined)return p.textOverlays?.[b.phrase];
  if(b.question!==undefined)return p.questionBoxes?.[b.question];
  if(b.track===1&&b.overlay!==undefined&&!b.offTape)return p.imageOverlays?.[b.overlay];
}

export function buildTracks(p:TrackProject,duration:number,source:string,report?:SilenceReport,analysis?:SilenceAnalysis,hideSilences=false){
  const items:Block[]=[];
  const notes:string[]=[];
  function add(track:number,start:number,end:number,label:string,detail="",file?:string,overlay?:number,cue?:number,phrase?:number){
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||start>=duration){
      notes.push(tracks[track][0]+" · Fora da gravação ou intervalo inválido · "+label);
      return;
    }
    items.push({track,start,end,label,detail,file,overlay,cue,phrase,row:0,
      ...(cue!==undefined&&p.correctedSubtitles?.[cue]?.isExample?{isExample:true}:{})});
  }
  for(const [id,c] of (p.correctedSubtitles??[]).entries())add(0,c.start,c.end,c.text||"(Sem texto)",
    [c.simultaneousText,({top:"Superior",center:"Centro",bottom:"Inferior"})[c.position??"bottom"],
      c.fontSize&&c.fontSize+" px",c.uppercase&&"Maiúsculas",c.reverseStyle&&"Invertida"].filter(Boolean).join(" · "),undefined,undefined,id);
  for(const [index,i] of (p.imageOverlays??[]).entries()){
    if(i.timelineEnabled===false){
      items.push({track:1,overlay:index,start:i.startSeconds,end:i.startSeconds+i.durationSeconds,
        label:i.filename,file:i.filename,detail:"Fora da fita",offTape:true,row:0});
      continue;
    }
    add(1,i.startSeconds,i.startSeconds+i.durationSeconds,i.scene?"❄ +"+Number(sceneDuration(i.scene).toFixed(3))+"s · "+i.filename:i.filename,
    [i.layout==="split"?"Tela dividida · "+(i.splitPercent??50)+"%":i.layout==="element"?"Elemento livre":"Sobreposição",
      i.protectFromSilenceCuts===false?"Sem proteção":"Protegido contra silêncios"].join(" · "),i.filename,index);
  }
  for(const [index,z] of (p.zoomClips??[]).entries()){
    const a=z.effects.startScale??100,b=z.effects.endScale??a;
    add(6,z.startSeconds,z.startSeconds+z.durationSeconds,"Zoom "+(index+1)+" · "+a+"%"+(a===b?"":" → "+b+"%"),
      "Gravação original",undefined,(p.imageOverlays?.length??0)+index);
  }
  for(const [index,clip] of (p.transitionClips??[]).entries()){
    add(7,clip.startSeconds,clip.startSeconds+clip.durationSeconds,clipNames[clip.kind]+" · "+clip.intensity+"%",
      "Transição livre",undefined,(p.imageOverlays?.length??0)+(p.zoomClips?.length??0)+index);
  }
  const firstEffect=(p.imageOverlays?.length??0)+(p.zoomClips?.length??0)+(p.transitionClips?.length??0);
  for(const [index,e] of (p.visualEffects??[]).entries()){
    add(8,e.startSeconds,e.startSeconds+e.durationSeconds,effectCatalog[e.kind].label+" · "+e.intensity+"%",
      effectScopes[e.scope],undefined,firstEffect+index);
  }
  for(const [index,f] of (p.textOverlays??[]).entries())add(2,f.startSeconds,f.endSeconds,f.text,
    (f.linkedToCue?"Vinculada · ":"")+f.fontSize+" px · X "+f.xPercent+"% · Y "+f.yPercent+"%",undefined,undefined,undefined,index);
  for(const [index,q] of (p.questionBoxes??[]).entries()){
    add(9,q.startSeconds,q.endSeconds,"❓ "+(q.title||q.text||"Caixinha"),q.preset+" · "+q.text.slice(0,80));
    const last=items.at(-1);
    if(last?.track===9&&last.start===q.startSeconds&&last.end===q.endSeconds)last.question=index;
  }
  for(const owner of items.slice()){
    const item=ownerItem(p,owner);
    if(!item)continue;
    for(const {side,effect,start,end} of linkedSpans(item,duration)){
      const frame=effect.scope==="frame";
      items.push({track:7,start,end,row:0,linked:{owner,side,frame},
        label:(side==="in"?"Fade de entrada":"Fade de saída")+" · "+owner.label,
        detail:(frame?"Frame completo":"Somente elemento")+" · "+tracks[owner.track][0]});
    }
  }
  const start=p.usagePatternStart??0;
  if(p.usagePattern?.trim())add(3,start,start+(p.usagePatternDuration??5),p.usagePattern);
  for(const c of p.timelineCuts??[])add(4,c.startSeconds,c.endSeconds,"Tesoura");
  for(const c of p.approved)add(4,c.start,c.end,c.phrase,"Corte personalizado aprovado");
  for(const phrase of p.customCuts?.split(";")??[]){
    const text=phrase.replaceAll("*","").trim();
    if(text&&!p.approved.some(c=>c.phrase===text))notes.push("Corte sem aprovação na sessão · "+text);
  }
  if(p.finalMarks?.source===source){
    p.finalMarks.intervals.forEach(({start,end},finalIndex)=>{
      items.push({track:4,row:0,start,end,finalIndex,label:"Corte final "+(finalIndex+1),
        detail:"Corte final na gravação original",color:"#ff8787",background:"rgba(255,104,104,.82)"});
    });
  }else if(p.finalMarks?.intervals.length)notes.push("As marcas de corte final pertencem a outra gravação.");
  for(const c of p.finalManualCuts??[])notes.push("MP4 editado · Corte final · "+c.startSeconds+"–"+c.endSeconds+" s");
  for(const c of p.cuts??[])notes.push("Referência não informada · Corte "+(c.source==="manual"?"manual":"automático")+" · "+c.startSeconds+"–"+c.endSeconds+" s");
  const s=p.silenceSettings;
  let silence="Sem relatório";
  const stats=analysis?.source===source&&s&&analysis.minimum===s.minSilence?analyzeRanges(p,duration,analysis):undefined;
  if(stats){
    silence=p.skipSilenceCuts?"Supressão desativada":"Gravação original";
    for(const block of stats.blocks)items.push({...block,track:5,row:0});
  }else if(analysis)silence="Reanalise a gravação";
  else if(p.skipSilenceCuts)silence="Desativados";
  else if(report){
    const map=report.timeline;
    if(map?.source===source && s && s.minSilence===report.min_silence_seconds &&
      s.minCut===report.min_cut_seconds && s.margin===report.margin_seconds){
      silence="Última análise";
      for(const r of restoreRanges(report.proposed_cuts,map.cuts))
        add(5,r.start,r.end,"Silêncio","Proposta da última análise local · Confira após alterações");
    }else{
      silence="Ver relatório";
      notes.push("Relatório anterior sem correspondência confirmada · Tempos do intermediário");
      for(const r of report.proposed_cuts)notes.push("Silêncio · "+r.start+"–"+r.end+" s");
    }
  }
  items.sort((a,b)=>a.start-b.start);
  const ends=tracks.map(()=>[] as number[]);
  for(const item of items){
    if(item.offTape)continue;
    const lanes=ends[item.track];
    const free=lanes.findIndex(end=>end<=item.start);
    item.row=free<0?lanes.length:free;
    lanes[item.row]=item.end;
  }
  const offsets:number[]=[];
  let height=150;
  ends.forEach((rows,i)=>{
    offsets.push(height);
    if(i!==5||!hideSilences)height+=Math.max(1,rows.length)*29;
  });
  return {items,notes,offsets,height,silence,stats};
}

// Preview keeps the recording clock. Only the secondary counter omits skipped time.
export function simulationPlan(model:ReturnType<typeof buildTracks>|null,duration:number,manual:boolean,silences:boolean,finals=false){
  const ranges=union([
    ...(manual&&model?model.items.filter(b=>b.track===4&&b.finalIndex===undefined):[]),
    ...(finals&&model?model.items.filter(b=>b.finalIndex!==undefined):[]),
    ...(silences?model?.stats?.candidates??[]:[])
  ],duration);
  const remaining=Math.max(0,duration-seconds(ranges));
  const removedBefore:number[]=[];
  let removed=0;
  for(const r of ranges){
    removedBefore.push(removed);
    removed+=r.end-r.start;
  }
  function at(t:number){
    let low=0,high=ranges.length;
    while(low<high){
      const mid=(low+high)>>1;
      if(ranges[mid].end<=t)low=mid+1;else high=mid;
    }
    const r=ranges[low];
    const inside=r&&t>=r.start;
    return {next:inside?r.end:t,elapsed:Math.max(0,(inside?r.start:t)-(removedBefore[low]??removed))};
  }
  return {ranges,remaining,at};
}
