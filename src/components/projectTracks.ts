import type { VideoProject } from "../services/videoProject";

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
  ["Padrão","#79ddb3"],["Cortes","#ff9198"],["Silêncios","#ffad67"]
];
export type Block=Range & {track:number;label:string;detail:string;file?:string;overlay?:number;cue?:number;row:number};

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

export function buildTracks(p:TrackProject,duration:number,source:string,report?:SilenceReport){
  const items:Block[]=[];
  const notes:string[]=[];
  function add(track:number,start:number,end:number,label:string,detail="",file?:string,overlay?:number,cue?:number){
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||start>=duration){
      notes.push(tracks[track][0]+" · Fora da gravação ou intervalo inválido · "+label);
      return;
    }
    items.push({track,start,end,label,detail,file,overlay,cue,row:0});
  }
  for(const [id,c] of (p.correctedSubtitles??[]).entries())add(0,c.start,c.end,c.text||"(Sem texto)",
    [c.simultaneousText,({top:"Superior",center:"Centro",bottom:"Inferior"})[c.position??"bottom"],
      c.fontSize&&c.fontSize+" px",c.uppercase&&"Maiúsculas",c.reverseStyle&&"Invertida"].filter(Boolean).join(" · "),undefined,undefined,id);
  for(const [index,i] of (p.imageOverlays??[]).entries())add(1,i.startSeconds,i.startSeconds+i.durationSeconds,i.filename,
    [i.layout==="split"?"Tela dividida · "+(i.splitPercent??50)+"%":i.layout==="element"?"Elemento livre":"Sobreposição",
      i.protectFromSilenceCuts===false?"Sem proteção":"Protegido contra silêncios"].join(" · "),i.filename,index);
  for(const f of p.textOverlays??[])add(2,f.startSeconds,f.endSeconds,f.text,
    (f.linkedToCue?"Vinculada · ":"")+f.fontSize+" px · X "+f.xPercent+"% · Y "+f.yPercent+"%");
  const start=p.usagePatternStart??0;
  if(p.usagePattern?.trim())add(3,start,start+(p.usagePatternDuration??5),p.usagePattern);
  for(const c of p.timelineCuts??[])add(4,c.startSeconds,c.endSeconds,"Tesoura");
  for(const c of p.approved)add(4,c.start,c.end,c.phrase,"Corte personalizado aprovado");
  for(const phrase of p.customCuts?.split(";")??[]){
    const text=phrase.replaceAll("*","").trim();
    if(text&&!p.approved.some(c=>c.phrase===text))notes.push("Corte sem aprovação na sessão · "+text);
  }
  for(const c of p.finalManualCuts??[])notes.push("MP4 editado · Corte final · "+c.startSeconds+"–"+c.endSeconds+" s");
  for(const c of p.cuts??[])notes.push("Referência não informada · Corte "+(c.source==="manual"?"manual":"automático")+" · "+c.startSeconds+"–"+c.endSeconds+" s");
  const s=p.silenceSettings;
  let silence="Sem relatório";
  if(p.skipSilenceCuts)silence="Desativados";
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
    const lanes=ends[item.track];
    const free=lanes.findIndex(end=>end<=item.start);
    item.row=free<0?lanes.length:free;
    lanes[item.row]=item.end;
  }
  const offsets:number[]=[];
  let height=150;
  ends.forEach(rows=>{offsets.push(height);height+=Math.max(1,rows.length)*29;});
  return {items,notes,offsets,height,silence};
}
