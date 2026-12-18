import {useRef,useState} from "react";
import type {VideoTextOverlay as Phrase} from "../services/videoProject";
import {Field} from "./BrollProperties";
import {ms,retimePhrase} from "./brollTiming";

const clock=(s:number)=>new Date(Math.round(s*1000)).toISOString().slice(11,23);
export function PhraseProperties({item,duration,change,play,remove,duplicate,notify}:{
  item:Phrase;duration:number;change:(v:Phrase,group?:symbol)=>void;play:()=>void;
  remove:()=>void;duplicate:()=>void;notify:(message:string)=>void;
}){
  const group=useRef(Symbol());
  const [empty,setEmpty]=useState<string>();
  const {startSeconds:start,endSeconds:end,timelineLocked:locked}=item;
  function timing(a:number,b:number){
    if(locked)return;
    if(!(a>=0&&b>a&&b<=duration+.000001))return notify("Mantenha o início e o fim dentro da gravação.");
    change(retimePhrase(item,a,Math.min(duration,b)));
  }
  const patch=(p:Partial<Phrase>)=>change({...item,...p},group.current);
  return <section className="fc-properties fc-cue" aria-label="Editar frase"
    onFocus={()=>group.current=Symbol()} onPointerDown={()=>group.current=Symbol()}>
    <label>Texto da frase
      <textarea aria-label="Texto da frase" rows={3} maxLength={180} value={empty??item.text}
        onBlur={()=>setEmpty(undefined)} onChange={e=>{
          const text=e.target.value;
          if(!text.trim()){setEmpty(text);return;}
          setEmpty(undefined);patch({text});
        }}/>
    </label>
    {empty!==undefined&&<small>Digite o novo texto ou use Excluir frase.</small>}
    <div className="fc-tools">
      <button onClick={play}>Reproduzir trecho</button>
      <button onClick={duplicate}>Duplicar na agulha</button>
      <button className="fc-delete" onClick={remove}>Excluir frase</button>
    </div>
    {locked&&<small>Tempos travados</small>}
    {item.linkedToCue&&<small>Vinculada à legenda. Alterar o início desfaz o vínculo.</small>}
    <Field disabled={locked} label="Início da frase" value={clock(start)} commit={a=>timing(a,ms(a+end-start))}/>
    <Field disabled={locked} label="Fim da frase" value={clock(end)} commit={b=>timing(start,b)}/>
    <Field disabled={locked} label="Duração da frase (s)" value={(end-start).toFixed(3)} commit={n=>timing(start,ms(start+n))}/>
    {(["fontSize","xPercent","yPercent","fadeMs"] as const).map((key,i)=>
      <label key={key}>{["Fonte","Posição X","Posição Y","Fade interno"][i]} · {item[key]??0}{[" px","%","%"," ms"][i]}
        <input type="range" min={i===0?20:0} max={i===3?1500:100} value={item[key]??0}
          disabled={key==="fadeMs"&&(item.transitions?.in?.scope==="element"||item.transitions?.out?.scope==="element")}
          onChange={e=>patch({[key]:e.target.valueAsNumber})}/>
      </label>)}
    <label>Cor do texto <input type="color" value={item.textColor} onChange={e=>patch({textColor:e.target.value})}/></label>
    <label>Cor do fundo <input type="color" value={item.backgroundColor} onChange={e=>patch({backgroundColor:e.target.value})}/></label>
  </section>;
}
