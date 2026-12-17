import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { normalizeFinalManualCuts } from "../services/videoProject";
import { editorStyles } from "./finalCutStyles";

type Cut = {startSeconds:number; endSeconds:number};
type Edit = {cuts:Cut[]; splits:number[]};
type Media = {reused?:boolean; source:string; duration:number; frames:number[]; peaks:number[]; step:number; thumbs:string[]};
type Props = {intentionId:string; onClose:()=>void} & (
  | {original:true; cuts?:never; onChange?:never; onJson?:never}
  | {original?:false; cuts:Cut[]; onChange:(cuts:Cut[])=>void; onJson:()=>boolean}
);
const noCuts:Cut[]=[];
const studio="http://127.0.0.1:4789";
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
      post<Media>(props.original?"/prepare-original-editor":"/prepare-final-editor",{intentionId:props.intentionId})
        .then(data=>{if(alive)setMedia(data);})
        .catch(e=>{if(alive)setError(message(e));});
    },0);
    return ()=>{alive=false;clearTimeout(timer);node.close();};
  },[props.intentionId,props.original]);
  return createPortal(<dialog ref={dialog} className="bej-final" aria-label={props.original?"Editor visual da gravação original":"Editor de cortes finais"}
    onCancel={e=>{e.preventDefault();if(!busy)props.onClose();}} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    <style>{editorStyles}</style>
    <header><strong>BEJ　/　{props.original?"Editor visual · Experimental":"Cortes finais"}</strong><span>{props.original?"Gravação original · Somente leitura":"pilula-editado.mp4"}</span>
      <button disabled={busy} onClick={props.onClose}>Voltar ao Studio ×</button></header>
    {media?<Timeline {...props} media={media} busy={busy} setBusy={setBusy}/>:
      <p role="status">{error||"Preparando vídeo, miniaturas e forma de onda… A primeira abertura pode demorar."}</p>}
  </dialog>,document.body);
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

function Timeline({media,original,cuts=noCuts,onChange,intentionId,onJson,busy,setBusy}:Props & {media:Media;busy:boolean;setBusy:(b:boolean)=>void}){
  const {duration,frames,source,thumbs,step,peaks}=media;
  const times=useMemo(()=>[...frames.filter(t=>t>=0&&t<duration),duration],[frames,duration]);
  const video=useRef<HTMLVideoElement>(null);
  const strip=useRef<HTMLDivElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(1),[left,setLeft]=useState(0),[zoom,setZoom]=useState(1);
  const [time,setTime]=useState(0),[playing,setPlaying]=useState(false);
  const [skip,setSkip]=useState(false),[loop,setLoop]=useState(false);
  const [mark,setMark]=useState<number>(),[selection,select]=useState<Cut>();
  const [status,notify]=useState("");
  const [splits,setSplits]=useState<number[]>([]);
  const past=useRef<Edit[]>([]),future=useRef<Edit[]>([]);
  const [drag,setDrag]=useState<{index:number;cut:Cut}>();
  const scale=width*zoom/duration;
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
  function seek(t:number){
    const v=video.current!;
    v.pause();
    const i=frameAt(times,t);
    v.currentTime=t===duration?t:t+Math.min(0.002,(times[i+1]-t)/2);
    setTime(t);
    const node=scroll.current!;
    if(t*scale<node.scrollLeft||t*scale>=node.scrollLeft+width)node.scrollLeft=t*scale-width/2;
  }
  function advance(n:number){seek(times[Math.max(0,Math.min(times.length-1,index+n))]);}
  function toggle(){
    const v=video.current!;
    if(!v.paused){v.pause();return;}
    if(loop&&selection&&!contains(selection,time))seek(selection.startSeconds);
    else if(time>=duration)seek(0);
    void v.play().catch(()=>notify("Não foi possível reproduzir a prévia. Confira o servidor local."));
  }
  useEffect(()=>{
    if(!playing)return;
    const v=video.current!,node=scroll.current!;
    let raf=0;
    function tick(){
      if(v.paused)return;
      const current=v.currentTime;
      let t=current;
      if(loop&&selection&&t>=selection.endSeconds)t=selection.startSeconds;
      const cut=skip&&cuts.find(c=>contains(c,t));
      if(cut)t=cut.endSeconds;
      if(t!==current)v.currentTime=t;
      setTime(times[frameAt(times,t)]);
      if(t*scale>node.scrollLeft+width||t*scale<node.scrollLeft)node.scrollLeft=t*scale-width/4;
      raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[playing,skip,loop,selection,cuts,times,scale,width]);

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
  async function render(){
    if(original)return;
    video.current!.pause();setBusy(true);notify("Gerando MP4 em resolução original…");
    try{
      const result=await post<{file:string;duration:number}>("/render-final-cuts",{intentionId,editorSource:source,finalManualCuts:cuts});
      notify("Gerado · "+clock(result.duration)+" · "+result.file);
    }catch(e){notify(message(e));}finally{setBusy(false);}
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(busy||drag)return;
      if(original&&(e.ctrlKey||e.metaKey||e.altKey||![" ","ArrowLeft","ArrowRight"].includes(e.key)))return;
      const k=e.key.toLowerCase();
      if(e.ctrlKey||e.metaKey){if(k!=="z")return;undo(e.shiftKey);}
      else if(k===" ")toggle();
      else if(k==="arrowleft"||k==="arrowright")advance((k==="arrowleft"?-1:1)*(e.shiftKey?10:1));
      else if(k==="s")split();
      else if(k==="i")markIn();
      else if(k==="o")markOut();
      else if(k==="delete"||k==="backspace")remove();
      else return;
      e.preventDefault();e.stopPropagation();
    }
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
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
  const tick=[.05,.1,.2,.5,1,2,5,10,15,30,60,120,300,600].find(s=>s*scale>=94)??1200;
  const tiles=Array.from({length:Math.ceil(width/84)+1},(_,i)=>Math.floor(left/84)+i);
  const bounds=(cut:Cut)=>({left:cut.startSeconds*scale,width:(cut.endSeconds-cut.startSeconds)*scale});
  return <>
    <div className="fc-view" style={original?{gridTemplateColumns:"1fr"}:undefined}>
      <video ref={video} src={studio+(original?"/original-proxy/":"/final-proxy/")+encodeURIComponent(intentionId)+"?v="+source}
        playsInline preload="auto" onClick={toggle} onPlay={()=>setPlaying(true)}
        onPause={e=>{setPlaying(false);setTime(times[frameAt(times,e.currentTarget.currentTime)]);}} onError={()=>notify("Falha ao carregar a prévia MP4. Reabra o editor.")}
        onEnded={()=>{if(loop){seek(selection?.startSeconds??0);toggle();}else setTime(duration);}}/>
      {!original&&<aside>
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
      <button onClick={()=>advance(-1)} aria-label="Voltar um quadro" title="Voltar um quadro (←) ou dez (Shift + ←)">◀Ⅰ</button>
      <button onClick={toggle} title="Espaço">{playing?"Ⅱ Pausar":"▶ Reproduzir"}</button>
      <button onClick={()=>advance(1)} aria-label="Avançar um quadro" title="Avançar um quadro (→) ou dez (Shift + →)">Ⅰ▶</button>
      <output>{clock(time)} / {clock(duration)} · Q {Math.min(index+1,times.length-1)}</output>
      {!original&&<button aria-pressed={skip} onClick={()=>{setSkip(!skip);setLoop(false);}}>Pular cortes</button>}
      <button aria-pressed={loop} onClick={()=>{setLoop(!loop);setSkip(false);}}>↻ Repetir {selection?"trecho":"tudo"}</button>
    </div>
    <div className="fc-bar">
      {original?<span>← / →　1 quadro　·　Shift + ← / →　10 quadros　·　Espaço　Reproduzir ou pausar</span>:<>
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
    <div ref={scroll} className="fc-scroll" onScroll={e=>setLeft(e.currentTarget.scrollLeft)}>
      <div ref={strip} className="fc-strip" style={{width:width*zoom}}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);scrub(e.clientX,e.clientY-e.currentTarget.getBoundingClientRect().top>24);}}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))scrub(e.clientX,false);}}>
        {Array.from({length:Math.ceil(width/(tick*scale))+1},(_,i)=>{
          const t=(Math.floor(left/(tick*scale))+i)*tick;
          return <small key={i} style={{left:t*scale}}>{clock(t).slice(3)}</small>;
        })}
        {tiles.map(i=><img key={i} draggable={false} alt="" style={{left:i*84}}
          src={"data:image/jpeg;base64,"+thumbs[Math.min(thumbs.length-1,Math.floor(i*84/scale/step))]}/>)}
        <Wave peaks={peaks} left={left} width={width} scale={scale}/>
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
        <i className="fc-head" style={{left:Math.min(time*scale,width*zoom-2)}}/>
      </div>
    </div>
    <footer>
      {original?<span role="status">{status||(media.reused?"Prévia reutilizada":"Prévia pronta")+" · Clique ou arraste na fita para localizar uma fala."}</span>:<>
      <span role="status">{status||"Cortes aplicados ao Studio. Exporte o JSON para guardá-los. Divisões sem exclusão são temporárias."}</span>
      <button disabled={busy} onClick={()=>notify(onJson()?"JSON exportado com os cortes.":"Confira o título, roteiro e campos do projeto no Studio.")}>Exportar JSON</button>
      <button disabled={busy||cuts.some(c=>c.endSeconds>duration)} className="fc-primary" onClick={render}>Gerar MP4 final</button>
      </>}
    </footer>
  </>;
}
