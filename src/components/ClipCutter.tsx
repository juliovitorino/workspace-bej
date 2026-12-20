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

type Destination={project?:string;onSaved?:()=>void};
export function ClipCutter(props:Destination){
  const [library,setLibrary]=useState(false);
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="secondary-button" onClick={()=>setOpen(true)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/>
      </svg> Recortar clipe
    </button>
    <button type="button" className="secondary-button" onClick={()=>setLibrary(true)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="7" width="18" height="14" rx="2"/><path d="M5 3h14M10 11l5 3-5 3z"/>
      </svg> Biblioteca de mídias compartilhadas
    </button>
    {library&&createPortal(<ClipLibrary {...props} close={()=>setLibrary(false)}/>,document.body)}
    {open&&createPortal(<Cutter {...props} close={()=>setOpen(false)}/>,document.body)}
  </>;
}

function Cutter({close,project,onSaved}:Destination & {close:()=>void}){
  const [folders,setFolders]=useState<string[]>([]);
  const [destination,setDestination]=useState(project??"");
  const [saved,setSaved]=useState("");
  const [saving,setSaving]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const player=useRef<HTMLVideoElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const request=useRef<AbortController|null>(null);
  const [media,setMedia]=useState<Media>();
  const [name,setName]=useState("");
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [archived,setArchived]=useState("");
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
    if(project||!media)return;
    const ctrl=new AbortController();
    fetch(server+"productions",{signal:ctrl.signal}).then(r=>r.json()).then(data=>{
      if(Array.isArray(data.folders))setFolders(data.folders);
    }).catch(()=>{if(!ctrl.signal.aborted)setError("Não foi possível listar as produções locais.");});
    return ()=>ctrl.abort();
  },[project,media]);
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

  async function run(file?:File,send=false){
    const task=new AbortController();
    request.current=task;
    player.current?.pause();setPlaying(false);setError("");if(file||send)setSaved("");setSaving(!file);
    try{
      if(file){
        setArchived("");setReady(false);setMedia(undefined);
        setBusy("Preparando prévia, quadros e forma de onda…");
        const next:Media=await post("open",task.signal,file);
        if(task.signal.aborted){release(next.id);return;}
        setCursor(0);setStart(0);setStop(next.frames.length-2);setZoom(1);setMargin(0);
        setName(file.name.replace(/\.[^.]+$/,"")+"-clipe");
        setMedia(next);
      }else if(media){
        setBusy("Gerando MP4 a partir do original…");
        if(!ready){
          await post(media.id+"/extract?"+new URLSearchParams({first:String(first),end:String(end),name}),task.signal);
          setReady(true);
        }
        if(send){
          setBusy("Salvando na produção…");
          const result=await post(media.id+"/broll?"+new URLSearchParams({project:destination}),task.signal);
          setSaved(result.filename);
          onSaved?.();
        }else{
          setBusy("Salvando na biblioteca de mídias compartilhadas…");
          const result=await post(media.id+"/archive",task.signal);
          setArchived(result.filename);
        }
      }
    }catch(e){
      if(!task.signal.aborted)setError(e instanceof TypeError?"Inicie npm run studio e abra o BEJ em localhost:5173.":String(e instanceof Error?e.message:e));
    }finally{setBusy("");setSaving(false);}
  }
  function mark(i:number,initial:boolean){
    if(initial){setStart(i);setStop(Math.max(i,stop));}
    else {setStop(i);setStart(Math.min(i,start));}
    setArchived("");setReady(false);setSaved("");
  }
  return <dialog className="bej-clip" aria-labelledby="clip-title" ref={dialog} onCancel={e=>{if(saving)e.preventDefault();else close();}}
    onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}
    onKeyDown={e=>{
      e.stopPropagation();
      if(!media||busy||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;
      if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();seek(cursor+(e.key==="ArrowLeft"?-1:1));}
      if(["i","o"].includes(e.key.toLowerCase())&&!e.ctrlKey&&!e.metaKey)mark(cursor,e.key.toLowerCase()==="i");
    }}>
    <header><h2 id="clip-title">Recortar clipe</h2><button type="button" disabled={saving} onClick={close}>Fechar</button></header>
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
          <label>{media.audio?"Forma de onda":"Sem áudio"} <select aria-label="Zoom" value={zoom} onChange={e=>setZoom(+e.target.value)}>
            {[1,2,5,10,25,50].map(z=><option value={z} key={z}>{z}×</option>)}</select></label>
          <small>{clock(view+span)}</small></div>
        <div><button onClick={()=>mark(cursor,true)}>Marcar início (I)</button>
          <button onClick={()=>seek(start)}>{clock(times[start])}</button>
          <button onClick={()=>mark(cursor,false)}>Marcar fim (O)</button>
          <button title="Ir ao último quadro incluído" onClick={()=>seek(stop)}>{clock(times[stop+1])}</button></div>
        <small>O quadro marcado no fim é incluído. Use ← e → para ajustar a agulha.</small>
        <div><label>Margem em cada lado · {margin} ms <input type="range" min={0} max={1000} step={10} value={margin}
          onChange={e=>{setMargin(e.target.valueAsNumber);setArchived("");setReady(false);setSaved("");}}/></label>
          <label><input type="checkbox" checked={loop} onChange={e=>setLoop(e.target.checked)}/> Repetir em loop</label>
          <button onClick={()=>play(true)}>Reproduzir seleção</button></div>
        <div><strong>{clock(times[end]-times[first])} · {end-first} quadros</strong>
          <input aria-label="Nome da mídia" value={name} onChange={e=>{setName(e.target.value);setArchived("");setReady(false);setSaved("");}}/>
          {!archived&&<button disabled={!name.trim()} onClick={()=>void run()}>Gerar MP4</button>}
          {ready&&<a href={server+media.id+"/download"} download>Baixar MP4</a>}</div>
        {archived&&<p role="status" className="clip-saved">✓ MP4 na biblioteca · <code>videos/_clips/{archived}</code></p>}
        <div className="clip-destination">
          {project?<span>Produção atual · <code>videos/{project}/</code></span>:
            <label>Produção de destino
              <select value={destination} onChange={e=>{setDestination(e.target.value);setSaved("");}}>
                <option value="">{folders.length?"Selecione uma produção":"Nenhuma pasta de produção encontrada"}</option>
                {folders.map(id=><option key={id} value={id}>{id}</option>)}
              </select>
            </label>}
          <button type="button" className="primary-button" disabled={!destination||!name.trim()||!!saved}
            onClick={()=>void run(undefined,true)}>Salvar como B-roll</button>
        </div>
        {saved&&<p role="status" className="clip-saved">✓ B-roll salva em <code>videos/{destination}/{saved}</code></p>}
        <small>Velocidade e loop afetam apenas a prévia. Gerar MP4 salva em videos/_clips/. Salvar como B-roll salva apenas na produção escolhida.</small>
      </fieldset>
    </>}
  </dialog>;
}

export function ClipLinkIcon(){
  return <svg role="img" aria-label="Clipe vinculado" width="19" height="19" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{verticalAlign:"middle"}}>
    <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8"/>
  </svg>;
}

type Clip={links?:string[];projects:string[];filename:string};
const libraryViews=[
  {id:"list",label:"Lista",path:"M3 5h3v3H3z M10 6h11 M3 11h3v3H3z M10 12h11 M3 17h3v3H3z M10 18h11"},
  {id:"tiles",label:"Mosaico",path:"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z"},
  {id:"compact",label:"Reduzida",path:"M3 5h18 M3 10h18 M3 15h18 M3 20h18"}
] as const;

function MediaThumb({filename}:{filename:string}){
  const [failed,setFailed]=useState(false);
  return <span className="media-thumb" aria-hidden="true">
    {failed?filename.split(".").pop()?.toUpperCase():
      <img alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}
        src={server+"library?thumb=1&filename="+encodeURIComponent(filename)}/>}
  </span>;
}

function ClipLibrary({project,onSaved,close}:Destination & {close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [folders,setFolders]=useState<string[]>([]);
  const [view,setView]=useState<typeof libraryViews[number]["id"]>("tiles");
  const [clips,setClips]=useState<Clip[]>([]);
  const [destination,setDestination]=useState(project??"");
  const [filter,setFilter]=useState("");
  const [selected,setSelected]=useState<Clip>();
  const [refresh,setRefresh]=useState({importClips:false});
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState("");
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    setLoading(true);setError("");setSelected(undefined);setSaved("");
    fetch(server+"library"+(refresh.importClips?"?import=1":""),{method:"POST",signal:ctrl.signal}).then(async response=>{
      const data=await response.json();
      if(!response.ok||!Array.isArray(data.clips))throw Error();
      setClips(data.clips);setFolders(data.folders);
    }).catch(()=>{
      if(!ctrl.signal.aborted)setError("Não foi possível abrir a biblioteca. Confira o espaço em disco, reinicie npm run studio e atualize a lista.");
    }).finally(()=>{if(!ctrl.signal.aborted)setLoading(false);});
    return ()=>ctrl.abort();
  },[refresh]);
  const results=clips.filter(c=>(c.filename+" "+[...c.projects,...c.links??[]].join(" ")).toLowerCase().includes(filter.trim().toLowerCase()));
  const query=selected?new URLSearchParams({filename:selected.filename}).toString():"";
  const same=selected?.projects.includes(destination);
  const linked=selected?.links?.includes(destination);
  async function attach(mode:"copy"|"link"){
    if(!selected||!destination)return;
    setSaving(true);setError("");
    try{
      const result=await post((mode==="link"?"link?":"library?")+query+"&project="+encodeURIComponent(destination),new AbortController().signal);
      setSaved(mode==="link"?"Vínculo criado com videos/_clips/"+selected.filename:"Cópia salva em videos/"+destination+"/"+result.filename);
      const updated=mode==="link"?{...selected,links:[...selected.links??[],destination]}:
        {...selected,projects:[...selected.projects,destination]};
      setClips(prev=>prev.map(c=>c===selected?updated:c));
      setSelected(updated);
      onSaved?.();
    }catch(e){setError(e instanceof TypeError?"Confira o servidor local do Studio.":String((e as Error).message));}
    finally{setSaving(false);}
  }
  return <dialog className="bej-clip media-library" aria-labelledby="library-title" ref={dialog}
    onCancel={e=>{if(saving)e.preventDefault();else close();}}
    onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <header><h2 id="library-title">Biblioteca de mídias compartilhadas</h2>
      <button type="button" disabled={saving} onClick={close}>Fechar</button></header>
    <p>Copie arquivos WebM, MP4, MOV, PNG ou JPG/JPEG para <code>videos/_clips/</code> e clique em Atualizar lista. Use Importar das produções para incluir também os recortes salvos apenas como B-roll.</p>
    <fieldset disabled={saving}>
      <div><input type="search" aria-label="Buscar mídias" placeholder="Nome da mídia ou produção" value={filter}
        onChange={e=>{setError("");setFilter(e.target.value);setSelected(undefined);setSaved("");}}/>
        <div className="media-views" role="group" aria-label="Visualização">
          {libraryViews.map(v=><button type="button" key={v.id} aria-pressed={view===v.id} onClick={()=>setView(v.id)}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={v.path}/></svg>
            {v.label}
          </button>)}
        </div>
        <button type="button" disabled={loading} onClick={()=>setRefresh({importClips:false})}>Atualizar lista</button>
        <button type="button" disabled={loading} onClick={()=>setRefresh({importClips:true})}>Importar das produções</button></div>
      {loading?<p role="status">Atualizando o acervo local…</p>:<>
        <section className="media-browser">
        <section className="clip-list" data-view={view} aria-label="Mídias disponíveis">
          {results.map(c=><button type="button" key={c.filename} aria-pressed={selected===c}
            onClick={()=>{setSelected(c);setSaved("");setError("");}}>
            <MediaThumb filename={c.filename}/>
            <span className="media-caption" title={[c.filename,...c.projects,...c.links??[]].join(" · ")}>
            {c.filename}<small>{c.projects.join(" · ")||(!c.links?.length&&"Somente na biblioteca")}
              {!!c.links?.length&&<span style={{display:"block"}}><ClipLinkIcon/> {c.links.join(" · ")}</span>}</small></span>
          </button>)}
          {!results.length&&!error&&<p>{clips.length?"Nenhum resultado.":"Nenhuma mídia encontrada em videos/_clips/."}</p>}
        </section>
        <aside className="media-detail">
        {!selected?<p>Selecione uma mídia para visualizar, vincular ou copiar.</p>:<>
          <strong>{selected.filename}</strong>
          {/\.(png|jpe?g)$/i.test(selected.filename)?
            <img className="clip-preview" key={query} alt={selected.filename} src={server+"library?"+query}
              onError={()=>setError("Prévia da imagem indisponível.")}/>:
            <video className="clip-preview" key={query} controls playsInline preload="metadata" src={server+"library?"+query}
              onError={()=>setError("Prévia indisponível. Verifique se o navegador aceita o formato do vídeo.")}/>}
          {/\.(webm|png)$/i.test(selected.filename)&&<small>Para sobrepor uma CTA transparente, use + Pos(X,Y) no editor.</small>}
          <div className="clip-destination">
            {project?<span>Produção atual · <code>videos/{project}/</code></span>:
              <label>Produção de destino<select value={destination} onChange={e=>{setDestination(e.target.value);setSaved("");}}>
                <option value="">Selecione uma produção</option>
                {folders.map(id=><option key={id}>{id}</option>)}
              </select></label>}
            {linked?<strong><ClipLinkIcon/> Vinculado nesta produção</strong>:
              <button type="button" className="primary-button" disabled={!destination} onClick={()=>void attach("link")}>
                <ClipLinkIcon/> Vincular como B-roll
              </button>}
            {same?<strong>Cópia local disponível</strong>:
              <button type="button" disabled={!destination} onClick={()=>void attach("copy")}>Copiar como B-roll</button>}
          </div>
          <small>Vincular usa o arquivo original sem duplicá-lo. Copiar cria um arquivo independente.</small>
          {!!selected.links?.length&&<p>Original protegido no Studio. Mantenha o arquivo em videos/_clips/ para as produções vinculadas.</p>}
          {saved&&<p role="status" className="clip-saved">✓ {saved}</p>}
        </>}
        {error&&<p role="alert">{error}</p>}
        </aside>
        </section>
      </>}
    </fieldset>
  </dialog>;
}
