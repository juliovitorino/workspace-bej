import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import "./clipCutter.css";

const server="http://127.0.0.1:4789/clips/";
type Media={id:string;frames:number[];peaks:number[];audio:boolean};
const clock=(seconds:number)=>new Date(Math.round(seconds*1000)).toISOString().slice(11,23);
function indexAt(times:number[],t:number){
  let lo=0,hi=times.length;
  while(lo+1<hi){
    const mid=(lo+hi)>>1;
    if(times[mid]<=t)lo=mid;else hi=mid;
  }
  return lo;
}
async function post(path:string,signal:AbortSignal,body?:File){
  const request=await fetch(server+path,{method:"POST",body,signal});
  const data=await request.json();
  if(!request.ok)throw Error(data.error||"Atualize o servidor local do Studio.");
  return data;
}
function release(id:string){
  void fetch(server+id+"/close",{method:"POST",keepalive:true}).catch(()=>{});
}

export function ClipCutter(){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="secondary-button" onClick={()=>setOpen(true)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/>
      </svg> Recortar clipe
    </button>
    {open&&createPortal(<Cutter close={()=>setOpen(false)}/>,document.body)}
  </>;
}

function Cutter({close}:{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const player=useRef<HTMLVideoElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const request=useRef<AbortController|null>(null);
  const [media,setMedia]=useState<Media>();
  const [name,setName]=useState("");
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [ready,setReady]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [loop,setLoop]=useState(true);
  const [rate,setRate]=useState(1);
  const [margin,setMargin]=useState(0);
  const [cursor,setCursor]=useState(0);
  const [start,setStart]=useState(0);
  const [stop,setStop]=useState(0);
  const [zoom,setZoom]=useState(1);
  const selection=useRef(false);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>{request.current?.abort();el.close();};
  },[]);
  useEffect(()=>{
    if(!media)return;
    const clean=()=>release(media.id);
    window.addEventListener("pagehide",clean);
    return ()=>{window.removeEventListener("pagehide",clean);clean();};
  },[media]);

  const times=media?.frames??[0,1],last=times.length-2,duration=times[last+1];
  const first=indexAt(times,Math.max(0,times[start]-margin/1000));
  const limit=Math.min(duration,times[stop+1]+margin/1000);
  const near=indexAt(times,limit);
  const end=times[near]<limit-.000001?near+1:near;
  const span=duration/zoom;
  const view=Math.max(0,Math.min(duration-span,times[cursor]-span/2));
  const percent=(t:number)=>100*(t-view)/span+"%";

  useEffect(()=>{
    if(!media||!canvas.current)return;
    const ctx=canvas.current.getContext("2d")!;
    ctx.clearRect(0,0,1200,120);
    ctx.fillStyle="#83d8df";
    for(let x=0;x<1200;x++){
      const a=Math.floor((view+x*span/1200)*100),b=Math.ceil((view+(x+1)*span/1200)*100);
      let peak=0;
      for(let j=a;j<b;j++)peak=Math.max(peak,media.peaks[j]??0);
      const height=Math.max(1,peak*.45);
      ctx.fillRect(x,60-height,1,2*height);
    }
  },[media,span,view]);

  function seek(i:number){
    const v=player.current;
    if(!v)return;
    const frame=Math.max(0,Math.min(last,i));
    v.pause();selection.current=false;
    v.currentTime=times[frame]+Math.min(.001,(times[frame+1]-times[frame])/2);
    setCursor(frame);
  }
  function play(only:boolean){
    const v=player.current!;
    if(!v.paused&&!only){v.pause();return;}
    selection.current=only;
    if(only)v.currentTime=times[first];
    else if(v.ended)v.currentTime=0;
    v.playbackRate=rate;
    void v.play().catch(()=>setError("Não foi possível tocar a prévia."));
  }
  useEffect(()=>{
    const v=player.current;
    if(!v||!playing)return;
    let raf=0;
    function tick(){
      if(!v||v.paused)return;
      if(selection.current&&v.currentTime>=times[end]){
        if(loop)v.currentTime=times[first];
        else {seek(end-1);return;}
      }
      setCursor(Math.min(last,indexAt(times,v.currentTime)));
      raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[playing,loop,first,end,media]);

  async function run(file?:File){
    const task=new AbortController();
    request.current=task;
    player.current?.pause();setPlaying(false);setError("");setReady(false);
    try{
      if(file){
        setMedia(undefined);
        setBusy("Preparando prévia, quadros e forma de onda…");
        const next:Media=await post("open",task.signal,file);
        if(task.signal.aborted){release(next.id);return;}
        setCursor(0);setStart(0);setStop(next.frames.length-2);setZoom(1);setMargin(0);
        setName(file.name.replace(/\.[^.]+$/,"")+"-clipe");
        setMedia(next);
      }else if(media){
        setBusy("Gerando MP4 a partir do original…");
        await post(media.id+"/extract?"+new URLSearchParams({first:String(first),end:String(end),name}),task.signal);
        setReady(true);
      }
    }catch(e){
      if(!task.signal.aborted)setError(e instanceof TypeError?"Inicie npm run studio e abra o BEJ em localhost:5173.":String(e instanceof Error?e.message:e));
    }finally{setBusy("");}
  }
  function mark(i:number,initial:boolean){
    if(initial){setStart(i);setStop(Math.max(i,stop));}
    else {setStop(i);setStart(Math.min(i,start));}
    setReady(false);
  }
  return <dialog className="bej-clip" aria-labelledby="clip-title" ref={dialog} onCancel={close}
    onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}
    onKeyDown={e=>{
      e.stopPropagation();
      if(!media||busy||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;
      if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();seek(cursor+(e.key==="ArrowLeft"?-1:1));}
      if(["i","o"].includes(e.key.toLowerCase())&&!e.ctrlKey&&!e.metaKey)mark(cursor,e.key.toLowerCase()==="i");
    }}>
    <header><h2 id="clip-title">Recortar clipe</h2><button type="button" onClick={close}>Fechar</button></header>
    <p>Vídeo local · MP4, MOV ou WebM · até 2 GB. Requer o Studio local em execução.</p>
    <input type="file" aria-label="Abrir vídeo local" accept=".mp4,.mov,.webm" disabled={!!busy}
      onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void run(f);}}/>
    {busy&&<p role="status">{busy}</p>}
    {error&&<p role="alert">{error}</p>}
    {media&&<>
      <video ref={player} playsInline preload="auto" src={server+media.id+"/preview"} onPlay={()=>setPlaying(true)}
        onPause={()=>setPlaying(false)} onError={()=>setError("Prévia indisponível. Reabra o arquivo.")}
        onEnded={()=>{if(selection.current&&loop)play(true);else setCursor(last);}}/>
      <fieldset disabled={!!busy}>
        <div><button onClick={()=>seek(cursor-1)} disabled={!cursor} aria-label="Quadro anterior">◀ −1</button>
          <output>{clock(times[cursor])} · quadro {cursor+1}/{last+1}</output>
          <button onClick={()=>seek(cursor+1)} disabled={cursor===last} aria-label="Próximo quadro">+1 ▶</button>
          <button onClick={()=>play(false)}>{playing?"Pausar":"Reproduzir"}</button>
          <label>Velocidade <select value={rate} onChange={e=>{setRate(+e.target.value);player.current!.playbackRate=+e.target.value;}}>
            {[.5,.75,1].map(v=><option key={v} value={v}>{v}×</option>)}</select></label>
        </div>
        <input type="range" min={0} max={last} value={cursor} aria-label="Agulha" onChange={e=>seek(e.target.valueAsNumber)}/>
        <div className="clip-wave" onClick={e=>{
          const rect=e.currentTarget.getBoundingClientRect();
          seek(indexAt(times,view+(e.clientX-rect.left)*span/rect.width));
        }}>
          <canvas ref={canvas} width="1200" height="120"/>
          <span style={{left:percent(times[first]),width:100*(times[end]-times[first])/span+"%"}}/>
          <i style={{left:percent(times[cursor])}}/>
        </div>
        <div><small>{clock(view)}</small>
          <div className="clip-zoom" role="group" aria-label="Zoom de tempo">
            <small>{media.audio?"Forma de onda":"Sem áudio"}</small>
            <button type="button" aria-label="Diminuir zoom" disabled={zoom===1} onClick={()=>setZoom(z=>Math.max(1,z/2))}>−</button>
            <button type="button" title="Ajustar à janela" aria-label={`Zoom ${zoom}×. Ajustar à janela`} onClick={()=>setZoom(1)}>{zoom}×</button>
            <button type="button" aria-label="Aumentar zoom" disabled={zoom===1024} onClick={()=>setZoom(z=>Math.min(1024,z*2))}>+</button>
          </div>
          <small>{clock(view+span)}</small></div>
        <div><button onClick={()=>mark(cursor,true)}>Marcar início (I)</button>
          <button onClick={()=>seek(start)}>{clock(times[start])}</button>
          <button onClick={()=>mark(cursor,false)}>Marcar fim (O)</button>
          <button title="Ir ao último quadro incluído" onClick={()=>seek(stop)}>{clock(times[stop+1])}</button></div>
        <small>O quadro marcado no fim é incluído. Use ← e → para ajustar a agulha.</small>
        <div><label>Margem em cada lado · {margin} ms <input type="range" min={0} max={1000} step={10} value={margin}
          onChange={e=>{setMargin(e.target.valueAsNumber);setReady(false);}}/></label>
          <label><input type="checkbox" checked={loop} onChange={e=>setLoop(e.target.checked)}/> Repetir em loop</label>
          <button onClick={()=>play(true)}>Reproduzir seleção</button></div>
        <div><strong>{clock(times[end]-times[first])} · {end-first} quadros</strong>
          <input aria-label="Nome do clipe" value={name} onChange={e=>{setName(e.target.value);setReady(false);}}/>
          <button className="primary-button" disabled={!name.trim()} onClick={()=>void run()}>Gerar MP4</button>
          {ready&&<a href={server+media.id+"/download"} download>Baixar MP4</a>}</div>
        <small>Velocidade e loop afetam apenas a prévia. Baixe o clipe antes de fechar.</small>
      </fieldset>
    </>}
  </dialog>;
}
