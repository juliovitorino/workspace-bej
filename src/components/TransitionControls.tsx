import {useEffect,useRef,useState} from "react";
import type {Transition,Edges} from "../../scripts/bej-transitions.mjs";

type Edge=keyof Edges;
export type Seam={start:number;end:number;edge?:Edge};
export function TransitionControls({value,change,seam,studio,intentionId,source,pause}:{
  value?:Transition;change:(v?:Transition)=>void;seam:Seam;studio:string;intentionId:string;source:string;pause:()=>void;
}){
  const [url,setUrl]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const controller=useRef<AbortController|null>(null);
  const label=seam.edge==="opening"?"Abertura":seam.edge?"Encerramento":"Transição";
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  useEffect(()=>{
    setUrl("");setError("");setBusy(false);
    return ()=>controller.current?.abort();
  },[value,seam.start,seam.end]);
  async function preview(){
    pause();setBusy(true);setError("");setUrl("");
    const request=new AbortController();controller.current=request;
    try{
      const response=await fetch(studio+"/transition-preview",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({intentionId,source,...seam,effect:value}),signal:request.signal});
      if(!response.ok)throw Error((await response.json()).error??"Falha ao preparar transição.");
      const blob=await response.blob();
      if(!request.signal.aborted)setUrl(URL.createObjectURL(blob));
    }catch(e){if(!request.signal.aborted)setError(e instanceof Error?e.message:"Falha na prévia.");}
    finally{if(!request.signal.aborted)setBusy(false);}
  }
  return <div className="fc-properties">
    <label>{label}<select aria-label={label} value={value?.kind??"none"} onChange={e=>{
      const kind=e.target.value;
      change(kind==="none"?undefined:{seconds:seam.edge==="opening"?.3:.5,audio:true,color:"#000000",...value,kind:kind==="cross"?"cross":"fade"});
    }}>
      <option value="none">{seam.edge?"Sem fade":"Corte seco"}</option>
      <option value="fade">{seam.edge==="opening"?"Fade-in":seam.edge?"Fade-out":"Fade por cor"}</option>
      {!seam.edge&&<option value="cross">Crossfade</option>}
    </select></label>
    {value&&<>
      <label>Duração · {value.seconds.toFixed(2)} s<input type="range" min=".05" max="5" step=".05"
        aria-label={"Duração · "+label} value={value.seconds} onChange={e=>change({...value,seconds:Number(e.target.value)})}/></label>
      {value.kind==="fade"&&<label>Cor <input type="color" value={value.color} onChange={e=>change({...value,color:e.target.value})}/></label>}
      <label><input type="checkbox" checked={value.audio} onChange={e=>change({...value,audio:e.target.checked})}/> Aplicar ao áudio</label>
      <button disabled={busy} onClick={preview}>{busy?"Preparando…":"▶ Reproduzir transição"}</button>
      {url&&<><small>Prévia da gravação original</small><video controls playsInline autoPlay src={url} style={{height:"auto",maxHeight:240}}/></>}
      {error&&<small role="alert">{error}</small>}
    </>}
  </div>;
}

export function TransitionBar({value,change,seam,scale,top,select}:{
 value:Transition;change:(v:Transition)=>void;seam:Seam;scale:number;top:number;select:()=>void;
}){
 const [draft,setDraft]=useState<number>();
 const drag=useRef<{x:number;direction:number;seconds:number}|null>(null);
 const seconds=draft??value.seconds;
 const left=seam.edge==="opening"?seam.start:seam.edge==="closing"?seam.end-seconds:seam.start-seconds/2;
 const label=seam.edge==="opening"?"Fade-in":seam.edge?"Fade-out":value.kind==="cross"?"Crossfade":"Fade";
 return <button className="fc-block" title={label+" · "+seconds.toFixed(2)+" s · Arraste a borda para ajustar"}
   aria-label={label+" · "+seam.start.toFixed(3)+" s"}
   style={{left:Math.max(0,left*scale),top:top+2,width:Math.max(18,seconds*scale),background:"#c5a2ff",cursor:"ew-resize"}}
   onPointerDown={e=>{
     e.stopPropagation();if(e.button!==0)return;
     e.currentTarget.setPointerCapture(e.pointerId);
     drag.current={x:e.clientX,direction:seam.edge==="closing"?-1:1,seconds:value.seconds};
   }}
   onPointerMove={e=>{
     const g=drag.current;if(!g)return;
     const delta=e.clientX-g.x;
     if(Math.abs(delta)<2&&draft===undefined)return;
     g.seconds=Math.max(.05,Math.min(5,Math.round((value.seconds+g.direction*delta/scale*(seam.edge?1:2))*20)/20));
     setDraft(g.seconds);
   }}
   onPointerUp={e=>{
     e.stopPropagation();
     const g=drag.current;drag.current=null;setDraft(undefined);
     if(g&&g.seconds!==value.seconds)change({...value,seconds:g.seconds});else select();
   }}
   onLostPointerCapture={()=>{drag.current=null;setDraft(undefined);}}
   onClick={e=>{if(!e.detail)select();}}>
   {label} · {seconds.toFixed(2)} s<b data-grip={seam.edge==="closing"?"start":"end"}/>
 </button>;
}
