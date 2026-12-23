import {execFile} from "node:child_process";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {validateEffects} from "./bej-effects.mjs";
import {regionAt,validateKeyframes} from "./bej-region-keyframes.mjs";

const worker=fileURLToPath(new URL("./bej-track-object.py",import.meta.url));

export function trackingPython(root,fallback,override=process.env.BEJ_TRACKING_PYTHON){
  const local=join(root,".venv-tracking",process.platform==="win32"?"Scripts/python.exe":"bin/python");
  return override||(existsSync(local)?local:fallback);
}

export function trackingPlan({effect,algorithm="CSRT",intentionId,direction="forward",from},{frames,duration}){
  if(!["CSRT","KCF"].includes(algorithm))throw Error("Escolha CSRT ou KCF.");
  if(!Number.isFinite(duration)||!Array.isArray(frames)||!frames.length||
    frames.some((t,i)=>!Number.isFinite(t)||(i>0&&t<=frames[i-1])))
    throw Error("Índice de quadros inválido. Reabra a gravação.");
  const [clip]=validateEffects([effect],duration);
  if(!clip.region||clip.timelineLocked)throw Error("Selecione uma região de pixelização ou cobertura desbloqueada.");
  const start=clip.startSeconds,end=start+clip.durationSeconds;
  if(!["forward","backward"].includes(direction))throw Error("Direção inválida.");
  const reverse=direction==="backward";
  const seed=from===undefined?(reverse?clip.durationSeconds:0):from;
  if(!Number.isFinite(seed)||seed<0||seed>clip.durationSeconds)
    throw Error("Posicione a agulha dentro do efeito.");
  // Seed at the displayed frame. The out point is exclusive.
  // Editor anchors are rounded to milliseconds. Avoid jumping back one
  // frame when the selected PTS was rounded down (e.g. 30 or 60 fps).
  const first=Math.max(0,frames.findLastIndex(t=>t<=start+seed+.0005&&t<end));
  const times=[seed];
  if(reverse){
    for(let i=first-1;i>=0&&frames[i]>=start;i--)times.push(frames[i]-start);
  }else{
    for(let i=first+1;i<frames.length&&frames[i]<end;i++)times.push(frames[i]-start);
  }
  if(times.length<2)throw Error("Não há outro quadro nessa direção. Mova a agulha.");
  return {algorithm,first,times,reverse,horizontal:intentionId.startsWith("video-"),
    region:regionAt(clip.region,clip.keyframes,seed)};
}

export async function trackObject({paths,cache,data,python,signal,onProgress}){
  const file=join(paths.work,".pilula-original-proxy.mp4");
  const index=join(paths.work,".pilula-original-timeline.json");
  if(typeof data.source!=="string"||!data.source||await cache.hash(paths.input)!==data.source)
    throw Error("A gravação mudou. Reabra o editor original.");
  const manifest=JSON.parse(await readFile(join(paths.work,".pilula-build-manifest.json"),"utf8"));
  if(manifest.entries?.originalProxy?.sha256!==await cache.hash(file)||
    manifest.entries?.originalIndex?.sha256!==await cache.hash(index))
    throw Error("Prévia ou índice desatualizado. Reabra a gravação original.");
  const plan=trackingPlan(data,JSON.parse(await readFile(index,"utf8")));
  const total=plan.times.length;
  onProgress?.(0,total);
  const result=await new Promise((resolve,reject)=>{
    const child=execFile(python,["-X","utf8",worker,file],
      {signal,windowsHide:true,timeout:30*60*1000,maxBuffer:24*1024*1024},
      (error,stdout,stderr)=>{
        if(error)return reject(Error(signal?.aborted?"Rastreamento cancelado.":
          error.code==="ENOENT"?"Configure o Python em BEJ_TRACKING_PYTHON.":
          stderr.trim().slice(-600)||"O rastreador foi interrompido."));
        try{resolve(JSON.parse(stdout));}catch{reject(Error("Resposta inválida do rastreador."));}
      });
    if(onProgress){
      let pending="";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data",chunk=>{
        const lines=(pending+chunk).split(/\r?\n/);
        pending=lines.pop();
        for(const line of lines){
          const match=/^BEJ_FRAME (\d+)$/.exec(line);
          if(match)onProgress(Number(match[1]),total);
        }
      });
    }
    child.stdin.on("error",err=>{if(err.code!=="EPIPE")reject(err);});
    child.stdin.end(JSON.stringify({...plan,progress:!!onProgress}));
  });
  const {trackedFrames,lostAt}=result;
  if(plan.reverse)result.keyframes.reverse();
  const keyframes=validateKeyframes(result.keyframes,data.effect.durationSeconds);
  if(!Number.isInteger(trackedFrames)||trackedFrames<1||trackedFrames>plan.times.length||
    keyframes.at(plan.reverse?-1:0)?.time!==plan.times[0]||
    keyframes.at(plan.reverse?0:-1)?.time!==plan.times[trackedFrames-1]||
    lostAt!==(plan.times[trackedFrames]??null))throw Error("Trajetória incompleta ou inconsistente.");
  // Preserve the exact manual selection rather than the integer proxy crop.
  const {x,y,w,h}=plan.region;
  Object.assign(keyframes.at(plan.reverse?-1:0),{x,y,w,h});
  return {algorithm:plan.algorithm,trackedFrames,totalFrames:plan.times.length,lostAt,
    status:lostAt===null?"complete":"lost",requiresReview:true,keyframes};
}
