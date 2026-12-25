import {pendingReview,reviewAfterRun} from "../../scripts/bej-mask-review.mjs";
import {useEffect,useRef,useState} from "react";
import type {VisualEffect} from "../../scripts/bej-effects.mjs";
import {keyCursor} from "../../scripts/bej-keyframe-edit.mjs";
import {clearTracking,mergeTracking,requestTracking,type Direction,type TrackingSource,type Progress,type Suggestion} from "./trackingClient";

type Props={
  media:TrackingSource;clip:VisualEffect;time:number;playing:boolean;
  jump:(time:number)=>void;change:(clip:VisualEffect)=>void;
};
const clock=(seconds:number)=>new Date(Math.round(seconds*1000)).toISOString().slice(11,23);
export function TrackingControls({media,clip,time,playing,jump,change}:Props){
  const [algorithm,setAlgorithm]=useState("CSRT");
  const [direction,setDirection]=useState<Direction>("forward");
  const [progress,setProgress]=useState<Progress>();
  const [message,setMessage]=useState("");
  const [resume,setResume]=useState(false);
  const [pending,setPending]=useState<{result:Suggestion;signature:string}>();
  const request=useRef<AbortController|null>(null);
  const signature=JSON.stringify([media.intentionId,media.source,clip]);
  const result=pending?.signature===signature?pending.result:undefined;
  const cursor=keyCursor(clip,time);
  const blocked=playing||clip.timelineLocked||!cursor.inside;
  const busy=!!progress;

  useEffect(()=>{
    setPending(undefined);
    setProgress(undefined);
    return ()=>{
      request.current?.abort();
      request.current=null;
    };
  },[signature]);

  async function start(){
    if(blocked||request.current)return;
    const controller=new AbortController();
    request.current=controller;
    setProgress({done:0,total:0});
    setMessage("");
    jump(time);
    try{
      const suggestion=await requestTracking(media,clip,cursor.at,direction,algorithm,controller.signal,
        p=>{if(request.current===controller)setProgress(p);});
      if(request.current===controller)setPending({result:suggestion,signature});
    }catch(error){
      if(request.current===controller)setMessage(controller.signal.aborted?"Rastreamento cancelado.":error instanceof Error?error.message:String(error));
    }finally{
      if(request.current===controller){request.current=null;setProgress(undefined);}
    }
  }
  function apply(suggestion:Suggestion){
    if(clip.timelineLocked||playing)return;
    const merged=mergeTracking(clip,suggestion.keyframes);
    change({...merged,review:reviewAfterRun(clip,suggestion.keyframes,direction,suggestion.lostAt)});
    setPending(undefined);
    const lost=suggestion.lostAt;
    setResume(lost!==null);
    if(lost!==null){
      jump(clip.startSeconds+lost);
      setMessage("Alvo perdido em "+clock(clip.startSeconds+lost)+". Ajuste a região na prévia e retome. O restante ainda precisa de revisão.");
    }else setMessage("Trajetória aplicada. Confira a cobertura com Reproduzir efeito.");
  }

  return <fieldset style={{minWidth:0,padding:8,margin:0,border:"1px solid #49747e",borderRadius:6,display:"grid",gap:6}}>
    <legend>Rastreamento local</legend>
    <small>Usa a gravação original, sem zoom, tela dividida ou B-rolls. Posicione a região sobre o alvo com o vídeo pausado.</small>
    {!result&&!busy&&<>
      <label>Margem por lado · {clip.marginPercent??0}%
        <input type="range" min={0} max={50} step={1} value={clip.marginPercent??0}
          disabled={clip.timelineLocked||playing} onChange={e=>change({...clip,marginPercent:e.target.valueAsNumber})}/>
      </label>
      <small>A margem amplia a cobertura sem mudar o alvo. Para placas e rostos, prefira cobertura opaca.</small>
      {(clip.review||!!clip.keyframes?.length)&&<div style={{borderLeft:"3px solid "+(pendingReview(clip)?"#ffc145":"#67e8da"),paddingLeft:7}}>
        <strong>{pendingReview(clip)?"Revisão pendente":"✓ Revisado manualmente"}</strong>
        {pendingReview(clip)&&<small style={{display:"block"}}>Confira todo o efeito. Trechos vermelhos não têm acompanhamento automático confirmado.</small>}
        {clip.review?.gaps.map(g=><button key={g.start} type="button" style={{display:"block",width:"100%",marginTop:4,color:"#ffb0aa"}}
          onClick={()=>jump(clip.startSeconds+g.start)}>Ir para {clock(clip.startSeconds+g.start)} – {clock(clip.startSeconds+g.end)}</button>)}
        <button type="button" style={{marginTop:6}} disabled={playing||clip.timelineLocked} onClick={()=>{
          change({...clip,review:{confirmed:pendingReview(clip),gaps:clip.review?.gaps??[]}});
          setMessage("");setResume(false);
        }}>{pendingReview(clip)?"Revisei todo o efeito":"Reabrir revisão"}</button>
      </div>}
      <label>Algoritmo<select value={algorithm} disabled={clip.timelineLocked} onChange={e=>setAlgorithm(e.target.value)}>
        <option value="CSRT">CSRT · ajusta o tamanho</option>
        <option value="KCF">KCF · tamanho fixo</option>
      </select></label>
      <label>Direção<select value={direction} disabled={clip.timelineLocked} onChange={e=>setDirection(e.target.value as Direction)}>
        <option value="forward">Adiante · da agulha ao fim</option>
        <option value="backward">Para trás · da agulha ao início</option>
      </select></label>
      <button type="button" className="fc-primary" disabled={blocked} onClick={start}>{resume?"Retomar rastreamento":"Rastrear objeto"}</button>
      {!!clip.keyframes?.length&&<button type="button" disabled={blocked} onClick={()=>{
        if(!window.confirm("Remover todos os Keyframes deste efeito e manter a região na posição atual?"))return;
        change(clearTracking(clip,time));setResume(false);setMessage("Região fixa. Use Desfazer para recuperar a trajetória.");
      }}>Limpar trajetória</button>}
    </>}
    {progress&&<>
      <progress aria-label="Progresso do rastreamento" style={{width:"100%"}} max={progress.total||1} value={progress.total?progress.done:undefined}/>
      <small>{progress.total?progress.done+" / "+progress.total+" quadros":"Preparando a gravação…"}</small>
      <button type="button" onClick={()=>request.current?.abort()}>Interromper</button>
    </>}
    {result&&<>
      <strong>{result.keyframes.length} Keyframes · {result.trackedFrames}/{result.totalFrames} quadros</strong>
      {result.lostAt!==null&&<strong style={{color:"#ffd590"}}>Alvo perdido em {clock(clip.startSeconds+result.lostAt)}. Resultado parcial.</strong>}
      <small>Substitui os pontos entre {clock(clip.startSeconds+result.keyframes[0].time)} e {clock(clip.startSeconds+result.keyframes[result.keyframes.length-1].time)}. Revise antes de publicar.</small>
      <button type="button" disabled={playing||clip.timelineLocked} onClick={()=>apply(result)}>{result.lostAt===null?"Aplicar trajetória":"Aplicar trecho e corrigir"}</button>
      <button type="button" onClick={()=>setPending(undefined)}>Descartar</button>
    </>}
    {message&&<small role="status" style={{color:"#ffd590"}}>{message}</small>}
  </fieldset>;
}
