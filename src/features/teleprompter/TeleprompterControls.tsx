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
      <button type="button" aria-label="Ocultar controles" onClick={hide} title="Ocultar controles">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{verticalAlign:"middle"}}>
          <path d="M3 3l18 18M9.5 5.3A11 11 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-3 4"/>
          <path d="M6.5 6.5A17 17 0 0 0 2 12s3.5 7 10 7c2 0 3.8-.6 5.5-1.5M10 10a3 3 0 0 0 4 4"/>
        </svg>
      </button>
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
