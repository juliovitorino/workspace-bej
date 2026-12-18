import type {useTeleprompter} from "./useTeleprompter";
import type {Change} from "./TeleprompterSettings";

export function TeleprompterControls({reader,font,change,jump,toggle,hide,settings,open,empty}:{
  reader:ReturnType<typeof useTeleprompter>;font:number;change:Change;jump:(n:1|-1)=>void;
  toggle:()=>void;hide:()=>void;settings:()=>void;open:boolean;empty:boolean;
}){
  const playing=reader.state==="playing";
  return <div className="tp-controls">
    <div>
      <button type="button" aria-label="Reiniciar" onClick={reader.reset}>↺</button>
      <button type="button" aria-label="Parágrafo anterior" onClick={()=>jump(-1)}>↑</button>
      <button type="button" disabled={empty} className="tp-play" onClick={toggle}>
        {playing?"Ⅱ Pausar":reader.state==="ended"?"↺ Reler":"▶︎ Ler"}
      </button>
      <button type="button" aria-label="Próximo parágrafo" onClick={()=>jump(1)}>↓</button>
      <button type="button" aria-expanded={open} onClick={settings}>Ajustes</button>
      <button type="button" aria-label="Ocultar controles" onClick={hide}>⌄</button>
    </div>
    <div aria-label="Velocidade de leitura" role="group">
      {([-5,-1,0,1,5] as const).map(step=>step===0?
        <output key={step}>{reader.speed} px/s</output>:
        <button type="button" key={step} aria-label={(step>0?"Aumentar":"Diminuir")+" velocidade em "+Math.abs(step)}
          onClick={()=>reader.adjustSpeed(step>0?1:-1,Math.abs(step)===5)}>{step>0?"+":""}{step}</button>)}
    </div>
    <div>
      <button type="button" aria-label="Diminuir fonte" onClick={()=>change({font:Math.max(16,font-2)})}>A−</button>
      <output>{font} px</output>
      <button type="button" aria-label="Aumentar fonte" onClick={()=>change({font:Math.min(120,font+2)})}>A+</button>
    </div>
  </div>;
}
