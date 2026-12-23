import {CaptionStyle} from "./CaptionHighlights";
import {useRef} from "react";
import type {LinkedFade,Side} from "../../scripts/bej-transitions.mjs";
import type {Cue} from "./CueProperties";

type Style=Pick<Cue,"wordHighlight"|"highlightStyle"|"visible"|"position"|"fontSize"|"uppercase"|"reverseStyle"|"reverseBackgroundColor"|"isExample">;
const initial:LinkedFade={type:"fade",scope:"element",durationSeconds:.5,intensity:100,color:"#000000",audio:false};
export function BatchCaptions({rows,change,clear}:{rows:Cue[];change:(patch:Style|((cue:Cue)=>Pick<Cue,"transitions">),group?:symbol)=>void;clear:()=>void}){
  const group=useRef<symbol|undefined>(undefined);
  const editable=rows.filter(c=>!c.timelineLocked);
  const locked=rows.length-editable.length;
  function shared<T>(read:(c:Cue)=>T){
    const values=editable.map(read);
    return values.every(v=>v===values[0])?values[0]:undefined;
  }
  const enabled=shared(c=>!!c.wordHighlight);
  const visible=shared(c=>c.visible!==false);
  const size=shared(c=>c.fontSize??52);
  const position=shared(c=>c.position??"bottom");
  const color=shared(c=>c.reverseBackgroundColor??"#000000");
  function flag(key:"uppercase"|"reverseStyle"|"isExample",label:string){
    const value=shared(c=>!!c[key]);
    return <label>{label}
      <select value={value===undefined?"":String(value)} onChange={e=>change({[key]:e.target.value==="true"})}>
        <option disabled value="">Misto</option><option value="true">Sim</option><option value="false">Não</option>
      </select>
    </label>;
  }
  function transition(side:Side){
    const value=shared(c=>c.transitions?.[side]?.type??"none");
    const label=side==="in"?"entrada":"saída";
    const field=<K extends keyof LinkedFade>(key:K)=>shared(c=>c.transitions?.[side]?.[key]);
    function update(patch?:Partial<LinkedFade>,token?:symbol){
      change(cue=>{
        const transitions={...cue.transitions};
        if(patch)transitions[side]={...initial,...transitions[side],...patch};
        else delete transitions[side];
        return {transitions:transitions.in||transitions.out?transitions:undefined};
      },token);
    }
    return <section key={side} className="fc-properties">
      <label>Transição de {label}
        <select value={value??""} onChange={e=>update(e.target.value==="fade"?{}:undefined)}>
          <option disabled value="">Misto</option><option value="none">Nenhuma</option><option value="fade">Fade</option>
        </select>
      </label>
      {value==="fade"&&<>
        <label>Alcance
          <select value={field("scope")??""} onChange={e=>update({scope:e.target.value as LinkedFade["scope"]})}>
            <option disabled value="">Misto</option><option value="element">Somente elemento</option><option value="frame">Frame completo</option>
          </select>
        </label>
        <label>Duração (s)
          <select value={field("durationSeconds")??""} onChange={e=>update({durationSeconds:Number(e.target.value)})}>
            <option disabled value="">Misto</option>
            {Array.from({length:100},(_,i)=><option key={i} value={(i+1)/20}>{((i+1)/20).toFixed(2)}</option>)}
          </select>
        </label>
        <label>Intensidade · {field("intensity")===undefined?"Misto":field("intensity")+"%"}
          <input type="range" min="0" max="100" value={field("intensity")??100}
            onPointerDown={()=>{group.current=Symbol();}} onPointerUp={()=>{group.current=undefined;}}
            onChange={e=>update({intensity:e.target.valueAsNumber},group.current)}/>
        </label>
        <label>Cor do fade · {field("color")??"Misto"}
          <input type="color" value={field("color")??"#000000"} onClick={()=>{group.current=Symbol();}}
            onChange={e=>update({color:e.target.value},group.current)}/>
        </label>
        <label>Aplicar ao áudio
          <select value={String(field("audio")??"")} onChange={e=>update({audio:e.target.value==="true"})}>
            <option disabled value="">Misto</option><option value="true">Sim</option><option value="false">Não</option>
          </select>
        </label>
      </>}
    </section>;
  }
  return <section className="fc-properties fc-cue" aria-label="Edição coletiva de legendas">
    <strong>Legendas selecionadas · {rows.length}</strong>
    {locked>0&&<small>{locked} travada(s) · {editable.length} editável(is)</small>}
    {!!editable.length&&<>
      <label>Destaque sincronizado
        <select aria-label="Destaque das legendas" value={enabled===undefined?"":String(enabled)}
          onChange={e=>change({wordHighlight:e.target.value==="true"?"proportional":undefined})}>
          <option disabled value="">Misto</option>
          <option value="true">Ativar</option><option value="false">Desativar</option>
        </select>
      </label>
      <small>Aplicar um estilo ativa o destaque nas legendas editáveis e mantém os chunks de cada uma.</small>
      <div onFocus={()=>{group.current=Symbol();}} onBlur={()=>{group.current=undefined;}}>
        <CaptionStyle rows={editable} apply={(highlightStyle,merge)=>change({wordHighlight:"proportional",highlightStyle},merge?group.current:undefined)}/>
      </div>
      <label>Visibilidade
        <select aria-label="Visibilidade das legendas" value={visible===undefined?"":String(visible)}
          onChange={e=>change({visible:e.target.value==="false"?false:undefined})}>
          <option disabled value="">Mista</option>
          <option value="true">Exibir</option>
          <option value="false">Ocultar</option>
        </select>
      </label>
      <label>Posição
        <select aria-label="Posição das legendas" value={position??""} onChange={e=>change({position:e.target.value as Cue["position"]})}>
          <option disabled value="">Misto</option>
          <option value="top">Superior</option><option value="center">Centro</option><option value="bottom">Inferior</option>
        </select>
      </label>
      <label>Tamanho da fonte
        <select value={size??""} onChange={e=>change({fontSize:Number(e.target.value)})}>
          <option disabled value="">Misto</option>
          {Array.from({length:61},(_,i)=><option key={i} value={28+i}>{28+i} px</option>)}
        </select>
      </label>
      <button onClick={()=>change({fontSize:undefined})}>Restaurar fonte padrão</button>
      {flag("uppercase","Maiúsculas")}
      {flag("reverseStyle","Inverter cores")}
      <label>Cor de fundo · {color??"Misto"}
        <input type="color" value={color??"#000000"} onClick={()=>{group.current=Symbol();}}
          onChange={e=>change({reverseBackgroundColor:e.target.value},group.current)}/>
      </label>
      <small>A cor de fundo aparece com as cores invertidas.</small>
      {flag("isExample","Marcar como exemplo")}
      <details><summary>Transições das legendas</summary>
        {transition("in")}{transition("out")}
      </details>
    </>}
    <small>Shift + arraste para selecionar. Ctrl ou ⌘ + clique para incluir ou retirar.</small>
    <button onClick={clear}>Limpar seleção (Esc)</button>
  </section>;
}
