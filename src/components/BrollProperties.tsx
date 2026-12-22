import {SlideControls,defaultSlide} from "./SlideControls";
import {sceneDuration,sceneSpeeds,maxPlays} from "../../scripts/bej-scenes.mjs";
import {useState} from "react";
import type {VideoImageOverlay as Image} from "../services/videoProject";
import {ms,parseBrollTime,validTiming} from "./brollTiming";

export const videoBroll=(item:Image)=>/\.(mp4|mov|webm)$/i.test(item.filename);
export function Speaker({item}:{item:Image}){
  if(!videoBroll(item))return null;
  const muted=item.audioMuted!==false||item.audioVolume===0;
  return <svg width="16" height="16" viewBox="0 0 24 24" style={{flex:"none",pointerEvents:"none"}}
    aria-label={muted?"B-roll mudo":"B-roll com som"} stroke="currentColor" strokeWidth="2" fill="none">
    <path d="M3 9h4l5-4v14l-5-4H3Z"/>
    <path d={muted?"M16 9l6 6m0-6-6 6":"M15 8q4 4 0 8m3-11q7 7 0 14"}/>
  </svg>;
}

type Props={
  playhead?:number;hasAudio?:boolean;camera?:boolean;item:Image;duration:number;horizontal:boolean;
  change:(next:Image)=>void;begin:()=>void;finish:(cancel:boolean)=>void;
  notify:(message:string)=>void;
};

export function LockIcon({locked}:{locked:boolean}){
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="10" width="16" height="12" rx="3"/>
    <path d={locked?"M7 10V7a5 5 0 0 1 10 0v3":"M7 10V7a5 5 0 0 1 10 0"}/>
    <path d="M12 15v2"/>
  </svg>;
}
export function TapeButton({item,index,toggle}:{item:Image;index:number;toggle:()=>void}){
  const off=item.timelineEnabled===false;
  const label=(off?"Recolocar na fita":"Retirar da fita")+" · B-roll "+(index+1)+" · "+item.filename;
  return <button type="button" className="fc-tape" aria-label={label} disabled={item.timelineLocked}
    title={item.timelineLocked?"Destrave o B-roll para retirar da fita":label} onClick={toggle}
    style={{display:"inline-grid",placeItems:"center",flex:"none",padding:6,borderRadius:6,
      cursor:item.timelineLocked?"not-allowed":"pointer",opacity:item.timelineLocked?.45:1,
      color:off?"#66dfcf":"inherit",background:"transparent",border:"1px solid #71829a"}}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="2" y="5" width="20" height="14" rx="3"/><path d="M7 12h10"/>{off&&<path d="M12 7v10"/>}
    </svg>
  </button>;
}
export function BrollLock({item,index,toggle}:{item:Image;index:number;toggle:()=>void}){
  if(item.timelineEnabled===false)return null;
  const label=(item.timelineLocked?"Destravar":"Travar")+" tempos do B-roll "+(index+1)+" · "+item.filename;
  return <button type="button" className="fc-lock" aria-label={label} title={label}
    style={{display:"inline-grid",placeItems:"center",flex:"none",padding:6,borderRadius:6,cursor:"pointer",
      color:item.timelineLocked?"#ffda81":"inherit",background:item.timelineLocked?"#493b21":"transparent",
      border:"1px solid "+(item.timelineLocked?"#c69844":"#71829a")}}
    aria-pressed={!!item.timelineLocked} onClick={toggle}>
    <LockIcon locked={!!item.timelineLocked}/>
  </button>;
}

export function Field({label,value,commit,disabled}:{disabled?:boolean;label:string;value:string;commit:(n:number)=>void}){
  const [draft,setDraft]=useState<string>();
  return <label>{label}<input disabled={disabled} type="text" aria-label={label} value={draft??value}
    onChange={e=>setDraft(e.target.value)}
    onBlur={()=>{if(draft!==undefined&&draft!==value)commit(parseBrollTime(draft));setDraft(undefined);}}
    onKeyDown={e=>{
      if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();}
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();setDraft(undefined);}
    }}/></label>;
}
const clock=(t:number)=>new Date(Math.round(t*1000)).toISOString().slice(11,23);
export function BrollProperties({playhead,hasAudio,camera,item:v,duration,horizontal,change,begin,finish,notify}:Props){
  function patch(values:Partial<Image>){change({...v,...values});}
  function timing(values:Partial<Image>){
    if(!validTiming({...v,...values},duration)){
      notify("Tempo inválido. Use hh:mm:ss.mmm ou segundos. Mantenha o B-roll dentro da gravação, com até 600 s.");
      return;
    }
    patch(values);
  }
  function slider(label:string,key:"audioVolume"|"originalVolume"|"widthPercent"|"splitPercent"|"featherPercent"|"blurIntensity"|"elementScale"|"elementOpacity",min:number,max:number,fallback:number){
    const value=v[key]??fallback;
    return <label>{label} · {value}%<input type="range" aria-label={label} min={min} max={max} value={value}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);begin();}}
      onPointerUp={()=>finish(false)} onPointerCancel={()=>finish(true)}
      onKeyDown={e=>{
        if(e.key==="Escape"&&e.currentTarget.matches(":active")){
          e.preventDefault();e.stopPropagation();finish(true);e.currentTarget.blur();
        }
      }}
      onChange={e=>patch({[key]:Number(e.target.value)})}/></label>;
  }
  const side=horizontal?(v.splitPosition==="right"?"right":"left"):(v.splitPosition==="bottom"?"bottom":"top");
  return <div className="fc-properties">
    {v.timelineEnabled===false&&<small>Fora da fita · Recoloque no início salvo ou associe a uma legenda.</small>}
    {v.timelineLocked&&<small>Tempos travados. Destrave o cadeado para mover ou redimensionar.</small>}
    <Field disabled={v.timelineLocked||v.timelineEnabled===false} label="Início" value={clock(v.startSeconds)} commit={startSeconds=>timing({startSeconds})}/>
    <Field disabled={v.timelineLocked||v.timelineEnabled===false} label="Fim" value={clock(v.startSeconds+v.durationSeconds)} commit={end=>timing({durationSeconds:ms(end-v.startSeconds)})}/>
    <Field disabled={v.timelineLocked||v.timelineEnabled===false} label="Duração (s)" value={v.durationSeconds.toFixed(3)} commit={durationSeconds=>timing({durationSeconds})}/>
    {!camera&&<>
    {videoBroll(v)&&<fieldset>
      <legend><Speaker item={v}/> Áudio do B-roll</legend>
      {hasAudio===false?<small>{v.scene?"Cena sem áudio. A explicação será pausada.":"Vídeo sem faixa de áudio. A narração será mantida."}</small>:<>
        <label><input type="checkbox" checked={v.audioMuted!==false}
          onChange={e=>patch({audioMuted:e.target.checked})}/> Modo mudo</label>
        {v.audioMuted===false&&<>
          {slider("Volume do B-roll","audioVolume",0,100,100)}
          {!v.scene&&slider("Volume da gravação original","originalVolume",0,100,100)}
          {!v.scene&&<small>Ajuste válido apenas neste intervalo. Em sobreposições vale o menor volume da gravação.</small>}
        </>}
      </>}
    </fieldset>}
    {videoBroll(v)&&<label><input type="checkbox" checked={v.chromaKey===true}
      onChange={e=>patch({chromaKey:e.target.checked})}/> Chroma key · remover verde</label>}
    <label>Modo<select aria-label="Modo" value={v.slide?"slide":v.layout??"overlay"} onChange={e=>{
      if(e.target.value==="slide")return patch({layout:"overlay",slide:defaultSlide(horizontal)});
      const layout=e.target.value as Image["layout"];
      if(layout==="split")patch({layout,slide:undefined,splitPosition:side,splitPercent:v.splitPercent??40});
      else if(layout==="element")patch({layout,slide:undefined,elementX:v.elementX??50,elementY:v.elementY??50,elementScale:v.elementScale??100,elementOpacity:v.elementOpacity??100});
      else patch({layout,slide:undefined});
    }}>
      <option value="slide">Deslizamento</option><option value="overlay">Tradicional</option><option value="split">Tela dividida</option>
      {/\.(png|mp4|mov|webm)$/i.test(v.filename)&&<option value="element">Elemento livre</option>}
    </select></label>
    {v.slide?<SlideControls slide={v.slide} duration={v.durationSeconds} onChange={slide=>patch({slide})}/>:v.layout==="split"?<>
      <label>Posição da mídia<select aria-label="Posição da mídia" value={side} onChange={e=>patch({splitPosition:e.target.value as Image["splitPosition"]})}>
        {horizontal?<><option value="left">Esquerda</option><option value="right">Direita</option></>:
          <><option value="top">Superior</option><option value="bottom">Inferior</option></>}
      </select></label>
      {slider("Divisão","splitPercent",20,80,40)}
      {videoBroll(v)&&<fieldset>
        <legend>Cena comentada</legend>
        <label><input type="checkbox" checked={!!v.scene} onChange={e=>patch(e.target.checked?
          {scene:{offset:v.durationSeconds/2,seconds:Math.max(.1,Math.min(5,v.durationSeconds)),hold:true},audioMuted:false}:
          {scene:undefined,audioMuted:true})}/> Inserir cena e congelar apresentador</label>
        {v.scene&&<>
          <small>A faixa marca sua explicação. O primeiro quadro aparece até a inserção. A cena pausa sua voz e acrescenta tempo ao vídeo.</small>
          <Field label="Inserir em (tempo original)" value={clock(v.startSeconds+v.scene.offset)} disabled={v.timelineLocked}
            commit={t=>t>=v.startSeconds&&t<=v.startSeconds+v.durationSeconds?
              patch({scene:{...v.scene!,offset:Math.min(v.durationSeconds,ms(t-v.startSeconds))}}):notify("Escolha um ponto dentro da faixa do B-roll.")}/>
          {playhead!==undefined&&<button type="button" disabled={v.timelineLocked||playhead<v.startSeconds||playhead>v.startSeconds+v.durationSeconds}
            onClick={()=>patch({scene:{...v.scene!,offset:Math.min(v.durationSeconds,playhead-v.startSeconds)}})}>Usar posição da agulha</button>}
          <Field label="Trecho original (s)" value={String(v.scene.seconds)} disabled={v.timelineLocked}
            commit={n=>n>=.1&&n<=600?patch({scene:{...v.scene!,seconds:ms(n)}}):notify("Use de 0,1 a 600 segundos.")}/>
          <label>Velocidade da cena
            <select disabled={v.timelineLocked} value={v.scene.speed??1}
              onChange={e=>patch({scene:{...v.scene!,speed:Number(e.target.value)}})}>
              {sceneSpeeds.map(n=><option key={n} value={n}>{n.toLocaleString("pt-BR")}×</option>)}
            </select>
          </label>
          <label>Reproduções totais
            <select disabled={v.timelineLocked} value={v.scene.plays??1}
              onChange={e=>patch({scene:{...v.scene!,plays:Number(e.target.value)}})}>
              {Array.from({length:maxPlays},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
            </select>
          </label>
          <output>Tempo acrescentado ao vídeo · {clock(sceneDuration(v.scene))}</output>
          <label><input type="checkbox" checked={v.scene.hold} onChange={e=>patch({scene:{...v.scene!,hold:e.target.checked}})}/> Manter último quadro até o fim da faixa</label>
          <small>O exemplo começa no início do arquivo. Sua fala e suas legendas voltam após a cena.</small>
        </>}
      </fieldset>}
      {slider("Mistura suave","featherPercent",0,100,10)}
      <small>Use duas mídias simultâneas em lados opostos. A última da lista controla a divisão e a mistura. Use 0% para uma emenda reta.</small>
    </>:v.layout==="element"?<>
      {(["elementX","elementY"] as const).map(key=><Field key={key} label={key.slice(-1)+" (%)"} value={String(v[key]??50)}
        commit={n=>n>=0&&n<=100?patch({[key]:n}):notify("Informe uma coordenada entre 0 e 100%.")}/>)}
      {slider("Escala","elementScale",5,500,100)}
      {slider("Opacidade","elementOpacity",0,100,100)}
    </>:<>
      <label>Posição<select aria-label="Posição" value={v.position} onChange={e=>patch({position:e.target.value as Image["position"]})}>
        <option value="top">Superior</option><option value="center">Centro</option><option value="bottom">Inferior</option>
      </select></label>
      {slider("Largura","widthPercent",10,100,70)}
      {v.widthPercent<100&&<>
        <label><input type="checkbox" checked={v.blurBackground!==false} onChange={e=>patch({blurBackground:e.target.checked})}/> Desfocar fundo</label>
        {v.blurBackground!==false&&slider("Desfoque","blurIntensity",0,100,65)}
      </>}
    </>}
    <label><input type="checkbox" checked={v.protectFromSilenceCuts!==false} onChange={e=>patch({protectFromSilenceCuts:e.target.checked})}/> Proteger nos cortes de silêncio</label></>}
  </div>;
}
