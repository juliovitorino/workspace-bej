import {effectCatalog,effectScopes,ramps,type VisualEffect} from "../../scripts/bej-effects.mjs";
import {Field} from "./BrollProperties";
import {ms} from "./brollTiming";

const clock=(s:number)=>new Date(Math.round(s*1000)).toISOString().slice(11,23);
export function EffectProperties({clip,change,begin,finish,play,duplicate,remove,notify,duration}:{
  clip:VisualEffect;change:(v:VisualEffect)=>void;begin:()=>void;finish:(cancel:boolean)=>void;
  play:()=>void;duplicate:()=>void;remove:()=>void;notify:(s:string)=>void;duration:number;
}){
  const {startSeconds:start,durationSeconds:length,timelineLocked:locked}=clip;
  const [rise,fall]=ramps(clip);
  function patch(values:Partial<VisualEffect>){
    const next={...clip,...values};
    const {startSeconds:a,durationSeconds:d}=next;
    if(!(a>=0&&d>=.05&&d<=600&&a+d<=duration+.001))
      return notify("Mantenha o efeito dentro da gravação, com duração de 0,05 a 600 s.");
    change(next);
  }
  return <section className="fc-properties" aria-label="Editar efeito visual">
    <label>Efeito visual<select value={clip.kind} onChange={e=>patch({kind:e.target.value as VisualEffect["kind"]})}>
      {Object.entries(effectCatalog).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}
    </select></label>
    <label>Alcance<select value={clip.scope} onChange={e=>patch({scope:e.target.value as VisualEffect["scope"]})}>
      {Object.entries(effectScopes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>Intensidade · {clip.intensity}%
      <input type="range" min={0} max={100} value={clip.intensity} aria-label="Intensidade do efeito"
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);begin();}}
        onPointerUp={()=>finish(false)} onPointerCancel={()=>finish(true)}
        onChange={e=>patch({intensity:e.target.valueAsNumber})}/>
    </label>
    <Field disabled={locked} label="Início" value={clock(start)} commit={startSeconds=>patch({startSeconds})}/>
    <Field disabled={locked} label="Fim" value={clock(start+length)} commit={end=>patch({durationSeconds:ms(end-start)})}/>
    <Field disabled={locked} label="Duração (s)" value={length.toFixed(3)} commit={durationSeconds=>patch({durationSeconds})}/>
    <Field label="Entrada suave (s)" value={clip.fadeInSeconds.toFixed(3)} commit={fadeInSeconds=>patch({fadeInSeconds})}/>
    <Field label="Saída suave (s)" value={clip.fadeOutSeconds.toFixed(3)} commit={fadeOutSeconds=>patch({fadeOutSeconds})}/>
    {clip.fadeInSeconds+clip.fadeOutSeconds>length&&<small>Entrada e saída ajustadas para {rise.toFixed(2)} s e {fall.toFixed(2)} s para caber no bloco.</small>}
    <label><input type="checkbox" checked={clip.protectFromSilenceCuts}
      onChange={e=>patch({protectFromSilenceCuts:e.target.checked})}/> Proteger nos cortes de silêncio</label>
    <button onClick={play}>Reproduzir efeito</button>
    <button onClick={duplicate}>Duplicar na agulha</button>
    <button className="fc-delete" onClick={remove}>Excluir efeito</button>
  </section>;
}
