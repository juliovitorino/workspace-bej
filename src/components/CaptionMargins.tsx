import type {SubtitleSafeArea} from "../services/videoProject";
import {safeMargins} from "../../scripts/bej-caption-layout.mjs";

export function CaptionMargins({area,change}:{area:SubtitleSafeArea;change:(a:SubtitleSafeArea)=>void}){
  const margins=safeMargins(area);
  return <div style={{display:"grid",gap:5,minWidth:0}}>
    <button type="button" onClick={()=>change({preset:"universal",bottomPercent:25})}>Aplicar padrão 9:16</button>
    {area.preset==="legacy"?<small>Modo original sem ajuste. Aplique o padrão para ativar.</small>:
      ([["leftPercent","Esquerda",0,30],["rightPercent","Direita",0,40],
        ["topPercent","Superior",0,30],["bottomPercent","Inferior",10,40]] as const).map(([key,label,min,max])=>
        <label key={key} style={{display:"grid",gridTemplateColumns:"1fr 48%",alignItems:"center"}}>
          {label} {margins[key]}%
          <input aria-label={"Margem "+label.toLowerCase()} type="range" min={min} max={max} value={margins[key]}
            style={{width:"100%",minWidth:0}} onChange={e=>change({...margins,preset:"custom",[key]:Number(e.target.value)})}/>
        </label>)}
  </div>;
}
