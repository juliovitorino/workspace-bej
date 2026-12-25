import {TrackingControls} from "./TrackingControls";
import type {TrackingSource} from "./trackingClient";
import {KeyframeControls} from "./KeyframeControls";
import {changePose,editPose,keyCursor} from "../../scripts/bej-keyframe-edit.mjs";
import {defaultRegion,type Region,effectCatalog,effectScopes,ramps,type VisualEffect} from "../../scripts/bej-effects.mjs";
import {Field} from "./BrollProperties";
import {ms} from "./brollTiming";

const clock=(s:number)=>new Date(Math.round(s*1000)).toISOString().slice(11,23);
export function EffectProperties({media,time,jump,playing,draw,clip,change,begin,finish,play,duplicate,remove,notify,duration}:{
  media:TrackingSource;time:number;jump:(time:number)=>void;playing:boolean;draw:()=>void;clip:VisualEffect;change:(v:VisualEffect)=>void;begin:()=>void;finish:(cancel:boolean)=>void;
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
  const r=editPose(clip,time).region;
  const animated=!!clip.keyframes?.length;
  const editable=!animated||(!playing&&keyCursor(clip,time).inside);
  function update(values:Partial<Region>){
    if(editable)change(changePose(clip,time,values));
  }
  return <section className="fc-properties" aria-label="Editar efeito visual">
    <label>Efeito visual<select disabled={locked} value={clip.kind} onChange={e=>{
      const kind=e.target.value as VisualEffect["kind"];
      if(kind==="monochrome")return patch({kind,region:undefined,review:undefined,marginPercent:undefined});
      if(!animated)draw();
      patch({kind,scope:"frame",region:{...defaultRegion,...clip.region,feather:0},intensity:100,fadeInSeconds:0,fadeOutSeconds:0});
    }}>
      {Object.entries(effectCatalog).map(([key,v])=><option disabled={animated&&key==="monochrome"} key={key} value={key}>{v.label}</option>)}
    </select></label>
    {r&&<KeyframeControls {...{clip,time,jump,change,playing}}/>}
    {r&&<TrackingControls {...{media,clip,time,jump,change,playing}}/>}
    {r?<fieldset disabled={locked} style={{margin:0,minWidth:0,padding:6}}>
      <legend>Área do frame final</legend>
      <button type="button" onClick={draw}>Marcar na prévia</button>
      <small>Clique em Marcar e arraste na prévia. Para redesenhar, use Shift e arraste. Mova pelo centro e ajuste pelas alças.</small>
      {!animated&&<p>Área fixa. Para placas, rostos e URLs, prefira cobertura opaca e confira todo o trecho.</p>}
      <button type="button" disabled={!editable} onClick={()=>update({x:0,y:0,w:100,h:100,shape:"rect"})}>Tela inteira</button>
      <button type="button" disabled={!editable} onClick={()=>update({...defaultRegion,block:r.block})}>Centralizar área</button>
      <label>Formato<select value={r.shape} onChange={e=>update({shape:e.target.value as Region["shape"]})}>
        <option value="rect">Retângulo</option><option value="ellipse">Elipse</option>
      </select></label>
      {(["x","y","w","h","block","feather"] as const).map(key=>{
        const px=key==="block";
        if(clip.kind==="conceal"&&(px||key==="feather"))return null;
        const max={x:100-r.w,y:100-r.h,w:100-r.x,h:100-r.y,block:100,feather:100}[key];
        return <label key={key}>{{x:"Posição X",y:"Posição Y",w:"Largura",h:"Altura",block:"Tamanho do bloco",feather:"Suavização das bordas"}[key]} · {r[key].toFixed(px?0:1)}{px?" px":"%"}
          <input type="range" disabled={!editable} min={px?2:(key==="w"||key==="h")?0.5:0} max={max} step={px?1:.1} value={r[key]}
            onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);begin();}}
            onPointerUp={()=>finish(false)} onPointerCancel={()=>finish(true)}
            onChange={e=>update({[key]:e.target.valueAsNumber})}/>
        </label>;
      })}
    </fieldset>:<label>Alcance<select value={clip.scope} onChange={e=>patch({scope:e.target.value as VisualEffect["scope"]})}>
      {Object.entries(effectScopes).map(([key,label])=><option disabled={animated&&key==="monochrome"} key={key} value={key}>{label}</option>)}
    </select></label>}
    {clip.kind!=="conceal"&&<label>{r?"Opacidade":"Intensidade"} · {clip.intensity}%
      <input type="range" disabled={locked} min={0} max={100} value={clip.intensity} aria-label="Intensidade do efeito"
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);begin();}}
        onPointerUp={()=>finish(false)} onPointerCancel={()=>finish(true)}
        onChange={e=>patch({intensity:e.target.valueAsNumber})}/>
    </label>}
    <Field disabled={locked} label="Início" value={clock(start)} commit={startSeconds=>patch({startSeconds})}/>
    <Field disabled={locked} label="Fim" value={clock(start+length)} commit={end=>patch({durationSeconds:ms(end-start)})}/>
    <Field disabled={locked} label="Duração (s)" value={length.toFixed(3)} commit={durationSeconds=>patch({durationSeconds})}/>
    {clip.kind!=="conceal"&&<>
    <Field disabled={locked} label="Entrada suave (s)" value={clip.fadeInSeconds.toFixed(3)} commit={fadeInSeconds=>patch({fadeInSeconds})}/>
    <Field disabled={locked} label="Saída suave (s)" value={clip.fadeOutSeconds.toFixed(3)} commit={fadeOutSeconds=>patch({fadeOutSeconds})}/>
    {clip.fadeInSeconds+clip.fadeOutSeconds>length&&<small>Entrada e saída ajustadas para {rise.toFixed(2)} s e {fall.toFixed(2)} s para caber no bloco.</small>}
    </>}
    <label><input type="checkbox" checked={clip.protectFromSilenceCuts}
      onChange={e=>patch({protectFromSilenceCuts:e.target.checked})}/> Proteger nos cortes de silêncio</label>
    <button onClick={play}>Reproduzir efeito</button>
    <button onClick={duplicate}>Duplicar na agulha</button>
    <button disabled={locked&&!!r} className="fc-delete" onClick={remove}>Excluir efeito</button>
  </section>;
}
