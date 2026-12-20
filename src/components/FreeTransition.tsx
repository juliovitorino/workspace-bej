import {clipNames,type TransitionClip} from "../../scripts/bej-transitions.mjs";
import {Field} from "./BrollProperties";
import {ms} from "./brollTiming";

const clock=(s:number)=>new Date(Math.round(s*1000)).toISOString().slice(11,23);
export function FreeTransition({clip,duration,change,begin,finish,play,remove,notify}:{
  clip:TransitionClip;duration:number;change:(clip:TransitionClip)=>void;begin:()=>void;finish:(cancel:boolean)=>void;
  play:()=>void;remove:()=>void;notify:(s:string)=>void;
}){
  const {startSeconds:start,durationSeconds:length}=clip;
  function patch(values:Partial<TransitionClip>){
    const next={...clip,...values};
    const {startSeconds:a,durationSeconds:d}=next;
    if(!(a>=0&&d>=.05&&d<=600&&a+d<=duration+.001))
      return notify("Mantenha o efeito dentro da gravação, com duração de 0,05 a 600 s.");
    change(next);
  }
  return <section className="fc-properties">
    <label>Efeito<select aria-label="Efeito de transição" value={clip.kind}
      onChange={e=>patch({kind:e.target.value as TransitionClip["kind"]})}>
      {Object.entries(clipNames).map(([key,name])=><option key={key} value={key}>{name}</option>)}
    </select></label>
    <Field disabled={clip.timelineLocked} label="Início" value={clock(start)} commit={startSeconds=>patch({startSeconds})}/>
    <Field disabled={clip.timelineLocked} label="Fim" value={clock(start+length)} commit={end=>patch({durationSeconds:ms(end-start)})}/>
    <Field disabled={clip.timelineLocked} label="Duração (s)" value={length.toFixed(3)} commit={durationSeconds=>patch({durationSeconds})}/>
    {clip.kind==="color"&&<label>Cor<input type="color" value={clip.color} onChange={e=>patch({color:e.target.value})}/></label>}
    <label>Intensidade · {clip.intensity}%
      <input type="range" aria-label="Intensidade da transição" min="0" max="100" value={clip.intensity}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);begin();}}
        onPointerUp={()=>finish(false)} onPointerCancel={()=>finish(true)}
        onChange={e=>patch({intensity:Number(e.target.value)})}/>
    </label>
    <label><input type="checkbox" checked={clip.audio} onChange={e=>patch({audio:e.target.checked})}/> Aplicar ao áudio</label>
    <button onClick={play}>▶ Reproduzir trecho</button>
    <button className="fc-delete" onClick={remove}>Excluir efeito</button>
  </section>;
}
