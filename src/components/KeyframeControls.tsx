import type {VisualEffect} from "../../scripts/bej-effects.mjs";
import {dropPose,editPose,keyCursor,putPose} from "../../scripts/bej-keyframe-edit.mjs";

export function KeyframeControls({clip,time,jump,change,playing}:{
  clip:VisualEffect;time:number;jump:(time:number)=>void;change:(clip:VisualEffect)=>void;playing:boolean;
}){
  const {inside,previous,current,next,at}=keyCursor(clip,time);
  const count=clip.keyframes?.length??0;
  const disabled=clip.timelineLocked||!inside||playing;
  return <fieldset style={{margin:0,padding:8,minWidth:0,border:"1px solid #49747e",borderRadius:6}}>
    <legend>Keyframes · {count}</legend>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:5}}>
      <button type="button" disabled={!previous} onClick={()=>previous&&jump(clip.startSeconds+previous.time)}>◀ Anterior</button>
      <button type="button" disabled={!next} onClick={()=>next&&jump(clip.startSeconds+next.time)}>Próximo ▶</button>
      <button type="button" disabled={disabled||!!current} onClick={()=>change(putPose(clip,time,editPose(clip,time).region!))}>◆ Adicionar</button>
      <button type="button" disabled={disabled||!current} onClick={()=>change(dropPose(clip,time))}>◇ Remover</button>
    </div>
    <small style={{display:"block",marginTop:6,color:"#9ee9ed"}}>
      {clip.timelineLocked?"Destrave o efeito para editar.":playing?"Pause para editar.":!inside?"Posicione a agulha dentro do efeito.":
        (current?"◆ ":"")+"+"+at.toFixed(3)+" s · "+(count?"Arraste para criar ou ajustar um ponto.":"Adicione o primeiro ponto para iniciar a trajetória.")}
    </small>
    {!!count&&<p style={{color:"#ffd590",marginBottom:0}}>Confira as posições com o vídeo pausado. Reprodução da trajetória e geração do MP4 ainda indisponíveis. Exporte o JSON para salvar.</p>}
  </fieldset>;
}
