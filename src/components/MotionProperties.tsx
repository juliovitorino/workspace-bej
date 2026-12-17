import type {Motion} from "../../scripts/bej-motion.mjs";
import type {VideoImageOverlay} from "../services/videoProject";
import {Field} from "./BrollProperties";

export function MotionProperties({item,camera,change,play,notify,begin,finish}:{
  item:VideoImageOverlay;camera:boolean;change:(e?:Motion)=>void;play:()=>void;notify:(s:string)=>void;
  begin:()=>void;finish:(cancel:boolean)=>void;
}){
  const e=item.effects??{};
  const dynamic=e.endScale!==undefined;
  const patch=(values:Motion)=>change({...e,...values});
  function slider(label:string,key:"startScale"|"endScale"|"x"|"y"|"endX"|"endY",fallback:number){
    const scale=key.endsWith("Scale");
    return <label>{label} · {e[key]??fallback}%
      <input type="range" aria-label={label} min={scale?50:0} max={scale?250:100} value={e[key]??fallback}
        onPointerDown={ev=>{ev.currentTarget.setPointerCapture(ev.pointerId);begin();}}
        onPointerUp={()=>finish(false)} onPointerCancel={()=>finish(true)}
        onChange={ev=>patch({[key]:Number(ev.target.value)})}/>
    </label>;
  }
  return <details open={camera||!!item.effects}>
    <summary style={{cursor:"pointer",marginBottom:8}}>Movimento e transições</summary>
    <div className="fc-properties">
      <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>
        <button type="button" onClick={()=>patch({startScale:dynamic?100:125,endScale:dynamic?125:undefined})}>Zoom-in</button>
        <button type="button" onClick={()=>patch({startScale:dynamic?125:80,endScale:dynamic?100:undefined})}>Zoom-out</button>
      </div>
      <label>Aplicação<select aria-label="Aplicação do zoom" value={dynamic?"progressive":"fixed"}
        onChange={ev=>patch(ev.target.value==="fixed"?{endScale:undefined,endX:undefined,endY:undefined}:
          {endScale:(e.startScale??100)>100?100:115})}>
        <option value="fixed">Instantânea · escala fixa</option>
        <option value="progressive">Progressiva</option>
      </select></label>
      {slider(dynamic?"Escala inicial":"Escala","startScale",100)}
      {dynamic&&slider("Escala final","endScale",115)}
      {(e.startScale??100)<100||(e.endScale??100)<100?<small>{camera?"Abaixo de 100%, as bordas ficam pretas.":"Abaixo de 100%, aparece o fundo do painel."}</small>:null}
      {slider("Foco X","x",50)}{slider("Foco Y","y",50)}
      {dynamic&&<>
        {slider("Foco X final","endX",e.x??50)}{slider("Foco Y final","endY",e.y??50)}
        <label><input type="checkbox" checked={e.smooth!==false} onChange={ev=>patch({smooth:ev.target.checked})}/> Suavizar movimento</label>
      </>}
      {!camera&&(["fadeInSeconds","fadeOutSeconds"] as const).map(key=>
        <Field key={key} label={key==="fadeInSeconds"?"Fade-in (s)":"Fade-out (s)"} value={String(e[key]??0)}
          commit={v=>Number.isFinite(v)&&v>=0&&v<=item.durationSeconds?patch({[key]:v}):notify("Use um tempo entre zero e a duração do elemento.")}/>)}
      {(e.fadeInSeconds??0)+(e.fadeOutSeconds??0)>item.durationSeconds&&<small>Fades ajustados proporcionalmente à duração.</small>}
      <button disabled={item.timelineEnabled===false} onClick={play}>▶ Reproduzir efeito</button>
      <button onClick={()=>change(camera?{startScale:100}:undefined)}>Restaurar padrão</button>
    </div>
  </details>;
}
