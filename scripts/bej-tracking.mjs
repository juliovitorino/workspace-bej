import {execFile} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {validateEffects} from "./bej-effects.mjs";
import {regionAt,validateKeyframes} from "./bej-region-keyframes.mjs";

const worker=fileURLToPath(new URL("./bej-track-object.py",import.meta.url));

export function trackingPlan({effect,algorithm="CSRT",intentionId},{frames,duration}){
  if(!["CSRT","KCF"].includes(algorithm))throw Error("Escolha CSRT ou KCF.");
  if(!Number.isFinite(duration)||!Array.isArray(frames)||!frames.length||
    frames.some((t,i)=>!Number.isFinite(t)||(i>0&&t<=frames[i-1])))
    throw Error("Índice de quadros inválido. Reabra a gravação.");
  const [clip]=validateEffects([effect],duration);
  if(!clip.region||clip.timelineLocked)throw Error("Selecione uma região de pixelização ou cobertura desbloqueada.");
  const start=clip.startSeconds,end=start+clip.durationSeconds;
  // The seed is the frame visible at the playhead, even between two PTS.
  const first=Math.max(0,frames.findLastIndex(t=>t<=start));
  const times=[];
  for(let i=first;i<frames.length&&frames[i]<end;i++)
    times.push(i===first?0:frames[i]-start);
  if(!times.length)throw Error("Nenhum quadro no intervalo do efeito.");
  return {algorithm,first,times,horizontal:intentionId.startsWith("video-"),
    region:regionAt(clip.region,clip.keyframes,0)};
}

export async function trackObject({paths,cache,data,python,signal}){
  const file=join(paths.work,".pilula-original-proxy.mp4");
  const index=join(paths.work,".pilula-original-timeline.json");
  if(typeof data.source!=="string"||!data.source||await cache.hash(paths.input)!==data.source)
    throw Error("A gravação mudou. Reabra o editor original.");
  const manifest=JSON.parse(await readFile(join(paths.work,".pilula-build-manifest.json"),"utf8"));
  if(manifest.entries?.originalProxy?.sha256!==await cache.hash(file)||
    manifest.entries?.originalIndex?.sha256!==await cache.hash(index))
    throw Error("Prévia ou índice desatualizado. Reabra a gravação original.");
  const plan=trackingPlan(data,JSON.parse(await readFile(index,"utf8")));
  const result=await new Promise((resolve,reject)=>{
    const child=execFile(python,["-X","utf8",worker,file],
      {signal,windowsHide:true,timeout:30*60*1000,maxBuffer:24*1024*1024},
      (error,stdout,stderr)=>{
        if(error)return reject(Error(signal?.aborted?"Rastreamento cancelado.":
          error.code==="ENOENT"?"Configure o Python em BEJ_TRACKING_PYTHON.":
          stderr.trim().slice(-600)||"O rastreador foi interrompido."));
        try{resolve(JSON.parse(stdout));}catch{reject(Error("Resposta inválida do rastreador."));}
      });
    child.stdin.on("error",err=>{if(err.code!=="EPIPE")reject(err);});
    child.stdin.end(JSON.stringify(plan));
  });
  const {trackedFrames,lostAt}=result;
  const keyframes=validateKeyframes(result.keyframes,data.effect.durationSeconds);
  if(!Number.isInteger(trackedFrames)||trackedFrames<1||trackedFrames>plan.times.length||
    keyframes[0]?.time!==0||keyframes.at(-1).time!==plan.times[trackedFrames-1]||
    lostAt!==(plan.times[trackedFrames]??null))throw Error("Trajetória incompleta ou inconsistente.");
  return {algorithm:plan.algorithm,trackedFrames,totalFrames:plan.times.length,lostAt,
    status:lostAt===null?"complete":"lost",requiresReview:true,keyframes};
}
