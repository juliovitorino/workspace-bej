import {CaptionStyle,ChunkEditor} from "./CaptionHighlights";
import {wordTimings} from "../../scripts/bej-word-timing.mjs";
import {useMemo,useRef,useState,useEffect} from "react";
import type {VideoProject} from "../services/videoProject";
import {Field} from "./BrollProperties";
import {duplicateBroll,copyPhrase,ms} from "./brollTiming";

export type ReviewPatch=Pick<VideoProject,"correctedSubtitles"|"textOverlays"|"timelineCuts"|"imageOverlays">;
export type Cue=NonNullable<ReviewPatch["correctedSubtitles"]>[number];
type Props={
  mediaBase:string;project:ReviewPatch;index:number;duration:number;playing:boolean;repeat:boolean;
  change:(patch:ReviewPatch,index:number,group?:symbol)=>void;
  paint:()=>void;painting:boolean;selectAllCues:()=>void;previewWords:()=>void;remove:()=>void;listen:(loop:boolean)=>void;notify:(s:string)=>void;
};
const clock=(t:number)=>new Date(Math.round(t*1000)).toISOString().slice(11,23);
function BrollThumbnail({src}:{src:string}){
  const [failed,setFailed]=useState(false);
  const video=/\.(mp4|mov)$/i.test(src);
  return <span className="fc-thumb">
    {failed?"Sem prévia":video
      ?<video muted playsInline preload="metadata" src={src+"#t=0,0.1"} onError={()=>setFailed(true)}/>
      :<img loading="lazy" alt="" src={src} onError={()=>setFailed(true)}/>}
  </span>;
}
export function CueProperties({mediaBase,project,index,duration,playing,repeat,change,remove,listen,previewWords,selectAllCues,paint,painting,notify}:Props){
  const {correctedSubtitles:cues=[],timelineCuts:cuts=[],imageOverlays:images=[],textOverlays:phrases=[]}=project;
  const cue=cues[index];
  const {wordHighlight,text,start,end,chunkBreaks}=cue;
  const timings=useMemo(()=>wordHighlight ? wordTimings({wordHighlight,text,start,end,chunkBreaks}) : [],
    [wordHighlight,text,start,end,chunkBreaks]);
  const [copyMedia,setCopyMedia]=useState(true);
  const [picker,setPicker]=useState<"image"|"phrase">();
  const group=useRef<symbol|undefined>(undefined);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return ()=>{live.current=false;};},[]);
  const cut=cuts.find(c=>Math.abs(c.startSeconds-cue.start)<.005&&Math.abs(c.endSeconds-cue.end)<.005);
  const overlap=cues.some((c,i)=>i!==index&&c.start<cue.end&&c.end>cue.start);
  function patch(values:Partial<Cue>,merge=false){
    if(cue.timelineLocked&&("start" in values||"end" in values))return;
    const next={...cue,...values};
    if(next.text!==cue.text&&next.chunkBreaks)next.chunkBreaks=[];
    if(!(next.start>=0&&next.end>next.start&&next.end<=duration+1e-6)&&("start" in values||"end" in values)){
      notify("Intervalo inválido. O fim deve vir depois do início e ficar dentro da gravação.");return;
    }
    const updated=cues.map((c,i)=>i===index?next:c);
    if("start" in values)updated.sort((a,b)=>a.start-b.start);
    change({correctedSubtitles:updated},updated.indexOf(next),merge?group.current:undefined);
  }
  function duplicate(){
    if(cues.length>=10000)return notify("Limite de 10.000 legendas.");
    change({correctedSubtitles:[...cues.slice(0,index+1),{...cue},...cues.slice(index+1)]},index+1);
  }
  function scissors(){
    if(cut)return change({timelineCuts:cuts.filter(c=>c!==cut)},index);
    if(cuts.length>=30)return notify("Máximo de 30 cortes.");
    if(cuts.some(c=>cue.start<c.endSeconds&&cue.end>c.startSeconds))return notify("Já existe um corte sobreposto.");
    if(cue.end>duration+.01||cue.end-cue.start+cuts.reduce((sum,c)=>sum+c.endSeconds-c.startSeconds,0)>=duration)
      return notify("Confira o intervalo e mantenha parte da gravação.");
    change({timelineCuts:[...cuts,{startSeconds:cue.start,endSeconds:cue.end}].sort((a,b)=>a.startSeconds-b.startSeconds)},index);
  }
  async function copy(value:string){
    try{await navigator.clipboard.writeText(value);notify("Copiado.");}
    catch{notify("O navegador não permitiu copiar.");}
  }
  const latest=useRef(cues);
  latest.current=cues;
  async function paste(){
    try{
      const text=(await navigator.clipboard.readText()).trim();
      if(!live.current||latest.current!==cues)return;
      const combined=[cue.text.trim(),text].filter(Boolean).join(" ");
      if(!text||/[\r\n]/.test(text)||combined.length>500)return notify("Cole uma linha de texto. O total deve ter até 500 caracteres.");
      patch({text:combined});
    }catch{notify("Não foi possível colar. Confira a permissão do navegador.");}
  }
  function associate(i:number,reuse=false){
    if(picker==="image"){
      if(copyMedia){
        try{change({imageOverlays:duplicateBroll(images,i,cue.start,duration)},index);}
        catch(e){return notify((e as Error).message);}
        setPicker(undefined);
        return;
      }
      if(images[i].timelineLocked)return notify("Destrave o B-roll para alterar seu início.");
      if(cue.start+images[i].durationSeconds>duration+.001)return notify("O B-roll ultrapassaria a gravação. Reduza sua duração.");
      change({imageOverlays:images.map((v,j)=>i===j?{...v,startSeconds:cue.start,timelineEnabled:true}:v)},index);
    }else{
      if(!reuse&&phrases[i].timelineLocked)return;
      if(reuse&&phrases.length>=50)return notify("Máximo de 50 frases.");
      const next=copyPhrase(phrases[i],cue.start,duration,true);
      if(!next)return notify("A frase ultrapassaria a gravação. Reduza sua duração.");
      change({textOverlays:reuse?[...phrases,next]:phrases.map((v,j)=>i===j?next:v)},index);
    }
    setPicker(undefined);
  }
  const options=picker==="image"
    ?images.flatMap((v,index)=>!copyMedia&&v.timelineLocked?[]:[{index,name:v.filename,start:v.timelineEnabled===false?undefined:v.startSeconds}])
    :phrases.map((v,index)=>({index,name:v.text,start:v.startSeconds}));
  return <section className="fc-properties fc-cue" aria-label="Editar legenda"
    onFocus={()=>{group.current=Symbol();}} onBlur={()=>{group.current=undefined;}}>
    <div className="fc-cue-summary">
      <strong>Legenda {index+1}</strong> · {clock(cue.start)} – {clock(cue.end)}
      <div>{[cue.position==="top"?"Superior":cue.position==="center"?"Centro":"Inferior",
        (cue.fontSize??52)+" px",cue.uppercase&&"Maiúsculas",cue.simultaneousText!==undefined&&"Simultâneo",
        cue.reverseStyle&&"Invertida"].filter(Boolean).join(" · ")}
        {cue.reverseStyle&&<b aria-label="Fundo ativo" style={{background:cue.reverseBackgroundColor??"#000000"}}/>}
      </div>
    </div>
    <div className="fc-tools" role="group" aria-label="Ações da legenda">
      <button aria-pressed={playing&&!repeat} onClick={()=>listen(false)}>{playing&&!repeat?"Pausar":"▶ Ouvir"}</button>
      <button aria-pressed={repeat} onClick={()=>listen(true)}>↻ Repetir</button>
      <button aria-pressed={!!cut} onClick={scissors}>{cut?"Desfazer corte":"✂ Cortar"}</button>
      <button onClick={()=>void copy(cue.text)}>Copiar</button>
      <button onClick={()=>void paste()}>Colar</button>
      <button onClick={duplicate}>Duplicar</button>
      <button className="fc-delete" onClick={remove} title="Remover somente a legenda, sem cortar o vídeo">Excluir legenda</button>
      <button onClick={()=>patch({text:""})} disabled={!cue.text}>Limpar</button>
      <button onClick={()=>void copy(clock(cue.start)+"-"+clock(cue.end))}>Copiar intervalo</button>
      <button aria-pressed={images.some(v=>v.timelineEnabled!==false&&v.startSeconds===cue.start)} onClick={()=>setPicker(picker==="image"?undefined:"image")}>Associar B-roll</button>
      <button aria-pressed={phrases.some(v=>v.linkedToCue&&v.startSeconds===cue.start)} onClick={()=>setPicker(picker==="phrase"?undefined:"phrase")}>Associar frase</button>
    </div>
    <label><input type="checkbox" checked={cue.isExample===true}
      onChange={e=>patch({isExample:e.target.checked||undefined})}/> Marcar como exemplo</label>
    {cue.visible===false&&<p>Legenda oculta na prévia e no MP4. Use o olho ao lado do cadeado para exibi-la.</p>}
    <details>
      <summary>Destaque sincronizado{wordHighlight?(chunkBreaks?" · Chunks":" · Palavras"):""}</summary>
      <label><input type="checkbox" checked={!!wordHighlight} disabled={cue.timelineLocked}
        onChange={e=>patch({wordHighlight:e.target.checked?"proportional":undefined})}/> Ativar destaque sincronizado</label>
      <button type="button" onClick={selectAllCues}>Selecionar todas as legendas</button>
      {wordHighlight&&<>
        <fieldset disabled={cue.timelineLocked} style={{minWidth:0}}>
          <ChunkEditor cue={cue} change={chunkBreaks=>patch({chunkBreaks})}/>
          <CaptionStyle rows={[cue]} apply={(highlightStyle,merge)=>patch({highlightStyle},merge)}/>
        </fieldset>
        <button type="button" aria-pressed={painting} onClick={paint}>{painting?"Cancelar pincel · Esc":"🖌 Pincel de destaque"}</button>
        {painting&&<small>Clique na legenda de destino para aplicar o estilo.</small>}
        <button type="button" disabled={cue.visible===false||!timings.length} onClick={previewWords}>▶ Testar destaque</button>
        <p>O teste reproduz só este trecho, sem B-roll. Tempos estimados pelo tamanho das palavras do texto principal. O destaque aparece na prévia de Composição e no MP4 final.</p>
        <div style={{maxHeight:180,overflow:"auto",overflowWrap:"anywhere"}}>
          {timings.length?timings.map(t=><div key={t.offset}>
            <strong>{t.word}</strong> <small>{clock(t.start)} – {clock(t.end)}</small>
          </div>):"Nenhuma palavra para sincronizar."}
        </div>
      </>}
    </details>
    {picker&&<div className="fc-options">
      {picker==="image"&&<label>Ação para a B-roll
        <select value={copyMedia?"copy":"move"} onChange={e=>setCopyMedia(e.target.value==="copy")}>
          <option value="copy">Criar nova ocorrência</option>
          <option value="move">Mover existente</option>
        </select>
      </label>}
      {options.length?(picker==="image"&&!copyMedia?"Mover para ":"Associar em " )+clock(cue.start)+" mantendo a duração":
        picker==="image"&&images.length?"Todos os B-rolls estão travados. Destrave um para associá-lo.":"Configure um item em Preparar vídeo para associá-lo."}
      {options.map(({index,start,name})=>picker==="image"?
        <button type="button" className="fc-media-option" key={index} onClick={()=>associate(index)}>
          <BrollThumbnail key={name} src={mediaBase+encodeURIComponent(name)}/>
          <span>{index+1}. {name}
            <small>{clock(images[index].startSeconds)} · {images[index].durationSeconds} s</small>
            {start===undefined?<strong>Fora da fita</strong>:start===cue.start?<strong>Já associado aqui</strong>:null}
          </span>
        </button>:
        <div key={index}>
          <small>{clock(start!)} · {name}</small>
          <div className="fc-tools">
            <button onClick={()=>associate(index,true)}>Reutilizar</button>
            <button disabled={phrases[index].timelineLocked} onClick={()=>associate(index)}>
              {phrases[index].timelineLocked?"Tempos travados":"Mover"}
            </button>
          </div>
        </div>)}
      <button onClick={()=>setPicker(undefined)}>Cancelar</button>
    </div>}
    <label>Texto principal<textarea rows={2} maxLength={500} value={cue.text}
      onChange={e=>patch({text:e.target.value.replace(/[\r\n]+/g," ")},true)}/></label>
    {!cue.text.trim()&&<small>Preencha o texto antes de exportar. Limpar não corta o vídeo.</small>}
    <div className="fc-tools">
      <button aria-pressed={cue.simultaneousText!==undefined} onClick={()=>patch({simultaneousText:cue.simultaneousText===undefined?"":undefined})}>Texto simultâneo</button>
      <button aria-pressed={!!cue.uppercase} onClick={()=>patch({uppercase:!cue.uppercase})}>Maiúsculas</button>
      <button aria-pressed={!!cue.reverseStyle} onClick={()=>patch({reverseStyle:!cue.reverseStyle})}>Inverter cores</button>
    </div>
    {cue.simultaneousText!==undefined&&<label>Texto simultâneo<textarea rows={2} maxLength={500} value={cue.simultaneousText}
      onChange={e=>patch({simultaneousText:e.target.value.replace(/[\r\n]+/g," ")},true)}/></label>}
    {cue.reverseStyle&&<label>Cor de fundo<input type="color" value={cue.reverseBackgroundColor??"#000000"} onChange={e=>patch({reverseBackgroundColor:e.target.value},true)}/></label>}
    <div className="fc-tools" role="group" aria-label="Posição">
      {(["top","center","bottom"] as const).map((position,i)=><button key={position} aria-pressed={(cue.position??"bottom")===position}
        onClick={()=>patch({position})}>{["Superior","Centro","Inferior"][i]}</button>)}
    </div>
    <label>Fonte · {cue.fontSize??52} px<input aria-label="Tamanho da fonte" type="range" min={28} max={88}
      value={cue.fontSize??52} onPointerDown={()=>{group.current=Symbol();}} onChange={e=>patch({fontSize:Number(e.target.value)},true)}/></label>
    {cue.fontSize!==undefined&&<button onClick={()=>patch({fontSize:undefined})}>Restaurar fonte padrão</button>}
    {overlap&&<small>Há outra legenda neste intervalo. Confira os tempos ou a posição.</small>}
    <Field disabled={cue.timelineLocked} label="Início" value={clock(cue.start)} commit={start=>patch({start})}/>
    <Field disabled={cue.timelineLocked} label="Fim" value={clock(cue.end)} commit={end=>patch({end})}/>
    <Field disabled={cue.timelineLocked} label="Duração (s)" value={(cue.end-cue.start).toFixed(3)} commit={n=>patch({end:ms(cue.start+n)})}/>
    <small>Ajustar a fala mantém os cortes, as frases e os B-rolls nos tempos atuais.</small>
  </section>;
}
