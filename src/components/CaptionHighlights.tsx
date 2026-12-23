import {useState} from "react";
import {defaultStyle,individualWords,validateStyle,type HighlightStyle} from "../../scripts/bej-word-timing.mjs";
import type {Cue} from "./CueProperties";

type Preset={name:string;style:HighlightStyle};
const presets:Preset[]=[
  {name:"Amarelo clássico",style:defaultStyle},
  {name:"Menta",style:{...defaultStyle,background:"#62ded0",radius:10}},
  {name:"Coral",style:{...defaultStyle,background:"#ff8877",radius:14,scale:105}},
  {name:"Texto dourado",style:{...defaultStyle,kind:"color",color:"#ffdb36"}},
  {name:"Sublinhado",style:{...defaultStyle,kind:"underline",color:"#62ded0"}}
];
const key="bej.captionPresets.v1";
function savedStyles():Preset[]{
  try{
    const data=JSON.parse(localStorage.getItem(key)??"[]");
    return data.map((p:Preset)=>({name:String(p.name),style:validateStyle(p.style)}));
  }catch{return [];}
}
let copied:HighlightStyle|undefined;
export function CaptionStyle({rows,apply}:{rows:Cue[];apply:(style:HighlightStyle,merge?:boolean)=>void}){
  const [saved,setSaved]=useState(savedStyles);
  const [note,setNote]=useState("");
  const [name,setName]=useState("");
  const style=rows[0].highlightStyle??defaultStyle;
  const mixed=rows.some(c=>JSON.stringify(c.highlightStyle??defaultStyle)!==JSON.stringify(style));
  function save(next:Preset[]){
    try{
      localStorage.setItem(key,JSON.stringify(next));
      setSaved(next);setName("");setNote("Presets atualizados neste navegador.");
    }catch{setNote("Não foi possível salvar neste navegador.");}
  }
  const all=[...presets,...saved];
  const marker=style.kind==="marker";
  return <details>
    <summary>Estilo do destaque{mixed?" · Misto":""}</summary>
    <div className="fc-properties">
      {mixed&&<small>Os controles mostram a primeira legenda editável. Alterar o estilo aplica a aparência completa à seleção.</small>}
      <label>Preset
        <select aria-label="Preset de destaque" value="" onChange={e=>{apply(all[Number(e.target.value)].style);setNote("");}}>
          <option value="" disabled>Aplicar preset…</option>
          {all.map(({name},i)=><option value={i} key={name}>{name}</option>)}
        </select>
      </label>
      <label>Formato do destaque
        <select value={style.kind} onChange={e=>apply({...style,kind:e.target.value as HighlightStyle["kind"]})}>
          <option value="marker">Marcador</option><option value="color">Somente cor</option><option value="underline">Sublinhado</option>
        </select>
      </label>
      <label>Texto ativo <input type="color" value={style.color} onChange={e=>apply({...style,color:e.target.value},true)}/></label>
      {marker&&<label>Fundo do destaque <input type="color" value={style.background} onChange={e=>apply({...style,background:e.target.value},true)}/></label>}
      {([["opacity","Opacidade do fundo",0,100],["scale","Escala do destaque",80,120],["radius","Arredondamento",0,24]] as const)
        .map(([field,label,min,max])=>(marker||field==="scale")&&<label key={field}>{label} · {style[field]}{field==="radius"?" px":"%"}
          <input type="range" aria-label={label} min={min} max={max} value={style[field]} onChange={e=>apply({...style,[field]:Number(e.target.value)},true)}/>
        </label>)}
      <div>
        <button type="button" onClick={()=>{copied={...style};setNote("Estilo copiado. Selecione o destino e cole.");}}>Copiar estilo</button>
        <button type="button" disabled={!copied} onClick={()=>{if(copied)apply({...copied});setNote("Estilo aplicado.");}}>Colar estilo</button>
      </div>
      <label>Nome do preset<input type="text" maxLength={40} value={name} onChange={e=>setName(e.target.value)}/></label>
      <button type="button" disabled={!name.trim()||all.some(p=>p.name===name.trim())}
        onClick={()=>save([...saved,{name:name.trim(),style}])}>Salvar preset</button>
      {saved.map(p=><button type="button" key={p.name} onClick={()=>save(saved.filter(v=>v!==p))}>Excluir preset · {p.name}</button>)}
      {note&&<small role="status">{note}</small>}
    </div>
  </details>;
}

export function ChunkEditor({cue,change}:{cue:Cue;change:(breaks?:number[])=>void}){
  const breaks=cue.chunkBreaks;
  const words=individualWords(cue);
  return <div className="fc-properties">
    <label>Unidade de destaque
      <select value={breaks?"chunks":"words"} onChange={e=>change(e.target.value==="words"?undefined:[])}>
        <option value="words">Palavras</option><option value="chunks">Chunks</option>
      </select>
    </label>
    {breaks&&<>
      <small>Clique entre as palavras para separar ou juntar blocos. Alterar o texto redefine as divisões.</small>
      <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:3}}>
        {words.map(({word,offset},i)=><div key={offset} style={{display:"flex",alignItems:"center",gap:3}}>
          {i>0&&<button type="button" aria-label={"Divisão antes de "+word+" ("+(i+1)+")"}
            aria-pressed={breaks.includes(i)} onClick={()=>change(breaks.includes(i)?breaks.filter(v=>v!==i):[...breaks,i].sort((a,b)=>a-b))}>
            {breaks.includes(i)?"│":"+"}
          </button>}{word}
        </div>)}
      </div>
      <button type="button" onClick={()=>change([])}>Juntar em um único chunk</button>
    </>}
  </div>;
}
