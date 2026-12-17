import {useRef} from "react";
import {linkedSpans,type LinkedTransitions,type Side,type LinkedFade} from "../../scripts/bej-transitions.mjs";
import type {Block} from "./projectTracks";

const names={in:"Entrada",out:"Saída"};
const initial:LinkedFade={type:"fade",scope:"element",durationSeconds:.5,intensity:100,color:"#000000",audio:false};
export type EditLink=(owner:Block,side:Side,effect?:LinkedFade)=>void;

export function LinkedControls({owner,side,value,duration,change,play}:{
 owner:Block;side?:Side;value?:LinkedTransitions;duration:number;change:EditLink;play:(a:number,b:number)=>void;
}){
 const spans=linkedSpans({...owner,transitions:value},duration);
 return <details open={!!side||!!value} className="fc-properties">
  <summary style={{cursor:"pointer",color:"#c5a2ff",fontWeight:700}}>Transições do elemento</summary>
  {(["in","out"] as const).map(key=>{
   if(side&&side!==key)return null;
   const f=value?.[key],span=spans.find(s=>s.side===key);
   const space=key==="in"?owner.start:duration-owner.end;
   const patch=(p:Partial<LinkedFade>)=>change(owner,key,{...f!,...p});
   return <section key={key} className="fc-properties" aria-label={names[key]}>
    <label>{names[key]} · {key==="in"?"antes do início":"após o fim"}
     <select aria-label={"Transição de "+names[key].toLowerCase()} disabled={!f&&space<=0} value={f?.type??""}
      onChange={e=>change(owner,key,e.target.value?initial:undefined)}>
      <option value="">Nenhuma</option><option value="fade">Fade</option>
     </select>
    </label>
    {space<=0&&<small>Sem espaço neste limite da gravação.</small>}
    {f&&<>
     <label>Alcance
      <select value={f.scope} onChange={e=>patch({scope:e.target.value as LinkedFade["scope"]})}>
       <option value="element">Somente elemento</option><option value="frame">Frame completo</option>
      </select>
     </label>
     <label>Duração · {f.durationSeconds.toFixed(2)} s
      <input type="range" min=".05" max="5" step=".05" value={f.durationSeconds}
       onChange={e=>patch({durationSeconds:e.target.valueAsNumber})}/>
     </label>
     {span&&space<f.durationSeconds&&<small>Limitada a {space.toFixed(2)} s pela gravação.</small>}
     <label>Intensidade · {f.intensity}%
      <input type="range" min="0" max="100" value={f.intensity} onChange={e=>patch({intensity:e.target.valueAsNumber})}/>
     </label>
     {f.scope==="frame"&&<label>Cor do fade <input type="color" value={f.color} onChange={e=>patch({color:e.target.value})}/></label>}
     <label><input type="checkbox" checked={f.audio} onChange={e=>patch({audio:e.target.checked})}/> Aplicar também ao áudio do vídeo</label>
     {span&&<button onClick={()=>play(span.start,span.end)}>Reproduzir {names[key].toLowerCase()}</button>}
     <button onClick={()=>change(owner,key)}>Remover {names[key].toLowerCase()}</button>
    </>}
   </section>;
  })}
 </details>;
}

export function LinkedBar({item,top,scale,selected,select,resize}:{
 item:Block;top:number;scale:number;selected:boolean;select:()=>void;resize:(seconds:number)=>void;
}){
 const {side,frame}=item.linked!,entry=side==="in";
 const drag=useRef<number|undefined>(undefined);
 const width=Math.max(3,(item.end-item.start)*scale);
 return <button className="fc-block" data-linked={side} aria-current={selected}
  title={item.label+" · "+item.detail} onClick={select}
  style={{top,left:item.start*scale,width,background:frame?"#91c6ff":"#cab0ff",padding:"0 9px"}}
  onPointerDown={e=>e.stopPropagation()}>
  <span title="Arraste para ajustar a duração" style={{position:"absolute",[entry?"left":"right"]:0,top:0,bottom:0,width:8,cursor:"ew-resize",background:"#30234960",touchAction:"none"}}
   onPointerDown={e=>{drag.current=e.clientX;e.currentTarget.setPointerCapture(e.pointerId);}}
   onPointerCancel={()=>drag.current=undefined}
   onPointerUp={e=>{
    if(drag.current===undefined)return;
    const distance=e.clientX-drag.current;
    drag.current=undefined;
    if(Math.abs(distance)>1)resize(Math.max(.05,Math.min(5,Math.round((item.end-item.start+(entry?-1:1)*distance/scale)*100)/100)));
   }}/>
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
   <path d={frame?"M2 4h20v13H2z M12 17v4 M7 21h10":"M2 8l10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5"}/>
  </svg> {item.label}
 </button>;
}
