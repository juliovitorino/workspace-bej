import {slideTiming,type Slide} from "../../scripts/bej-slide.mjs";

export function defaultSlide(horizontal:boolean):Slide {
  return {mode:"return",from:horizontal?"left":"top",size:40,enter:1.5,exit:1,pause:0,
    smooth:true,push:false,feather:10,opacity:100};
}

export function SlideControls({slide:s,duration,onChange}:{
  slide:Slide;duration:number;onChange:(next:Slide)=>void
}){
  const change=(patch:Partial<Slide>)=>onChange({...s,...patch});
  const fit=s.mediaScale!==undefined;
  const timing=slideTiming(s,duration);
  function range(key:"mediaScale"|"size"|"enter"|"exit"|"pause"|"feather"|"opacity",label:string,min:number,max:number,seconds=false){
    const value=Math.min(max,s[key]??100);
    return <label>{label} · {value}{seconds?" s":"%"}
      <input type="range" aria-label={label} min={min} max={max} step={seconds ? 0.1 : 1}
        value={value} onChange={e=>change({[key]:e.target.valueAsNumber})}/>
    </label>;
  }
  return <fieldset style={{display:"grid",gap:".5rem",minWidth:0}}>
    <legend>Deslizamento</legend>
    <label>Movimento<select value={s.mode} onChange={e=>change({mode:e.target.value as Slide["mode"]})}>
      <option value="return">Deslizar e retornar</option>
      <option value="cross">Atravessar</option>
    </select></label>
    <label>Direção de entrada<select value={s.from} onChange={e=>change({from:e.target.value as Slide["from"]})}>
      <option value="left">→ Esquerda para direita</option>
      <option value="right">← Direita para esquerda</option>
      <option value="top">↓ Cima para baixo</option>
      <option value="bottom">↑ Baixo para cima</option>
    </select></label>
    <label>Enquadramento<select value={fit?"fit":"fill"}
      onChange={e=>change({mediaScale:e.target.value==="fit"?s.size:undefined})}>
      <option value="fill">Preencher faixa</option>
      <option value="fit">Mídia inteira (sem recorte)</option>
    </select></label>
    {fit?range("mediaScale","Escala do B-roll",5,100):range("size",s.from==="left"||s.from==="right"?"Largura":"Altura",10,100)}
    {s.mode==="return"?<>
      {range("enter","Entrada",.1,5,true)}
      {range("exit","Saída",.1,5,true)}
      {!fit&&<label><input type="checkbox" checked={s.push} onChange={e=>change({push:e.target.checked})}/> Deslocar apresentador</label>}
    </>:range("pause","Pausa no centro",0,Math.max(0,Math.floor(duration*10-2)/10),true)}
    <small>Entrada {timing.enter.toFixed(2)} s · Permanência {timing.pause.toFixed(2)} s · Saída {timing.exit.toFixed(2)} s</small>
    <label><input type="checkbox" checked={s.smooth} onChange={e=>change({smooth:e.target.checked})}/> Movimento suave</label>
    {range("opacity","Opacidade",0,100)}
    {range("feather","Mistura nas bordas",0,30)}
    <small>{fit?"A 100%, a mídia cabe inteira na tela. A escala preserva a proporção e o apresentador permanece no lugar.":"A mídia preenche a faixa com recorte central."}</small>
  </fieldset>;
}
