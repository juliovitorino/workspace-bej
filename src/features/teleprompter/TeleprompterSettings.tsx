import { speedLimits } from "./teleprompter";

import type { Settings, ReaderFormat } from "./preferences";
export type Change = (patch: Partial<Settings>) => void;

export function TeleprompterSettings({format, value, change, speed, setSpeed, close, reset, saveFailed, recording}: {
  format: ReaderFormat;
  recording?: {horizontal:number; setHorizontal:(n:number)=>void};
  reset: ()=>void; saveFailed: boolean;
  value: Settings; change: Change; speed: number; setSpeed: (n:number)=>void; close: ()=>void;
}) {
  function range(label:string, key:"font"|"spacing"|"width"|"margin"|"opacity"|"line"|"speed",
    min:number,max:number,unit:string,step=1) {
    const n=key==="speed"?speed:value[key];
    return <label>{label} <output>{String(n).replace(".",",")}{unit}</output>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={n}
        onChange={e=>key==="speed"?setSpeed(e.target.valueAsNumber):change({[key]:e.target.valueAsNumber})}/>
    </label>;
  }
  return <section className="tp-settings" aria-label="Configurações de leitura">
    <header><strong>Ajustes de leitura<br/><span className="tp-format">{format} · {format==="9:16"?"Vertical":"Horizontal"}</span></strong><button type="button" onClick={close}>Concluir</button></header>
    {recording?range("Velocidade","speed",30,400," palavras/min"):range("Velocidade","speed",speedLimits.min,speedLimits.max," px/s")}
    {recording&&<label>Posição horizontal <output>{recording.horizontal}%</output>
      <input type="range" aria-label="Posição horizontal" min={0} max={100} value={recording.horizontal}
        onChange={e=>recording.setHorizontal(e.target.valueAsNumber)}/>
    </label>}
    {range("Fonte","font",16,120," px")}
    {range("Entrelinhas","spacing",1,2.5,"",0.1)}
    {range("Largura","width",30,100,"%")}
    {range("Margens laterais","margin",0,80," px")}
    <label>Alinhamento<select value={value.align} onChange={e=>change({align:e.target.value as Settings["align"]})}>
      <option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option>
    </select></label>
    <label>Cor do texto<input type="color" value={value.ink} onChange={e=>change({ink:e.target.value})}/></label>
    <label>Cor do fundo<input type="color" value={value.paper} onChange={e=>change({paper:e.target.value})}/></label>
    {range("Opacidade do fundo","opacity",0,100,"%")}
    <label>Linha-guia<input type="checkbox" checked={value.guide} onChange={e=>change({guide:e.target.checked})}/></label>
    {range("Posição de leitura","line",recording?0:10,80,"%")}
    <label>Ocultar controles ao ler<input type="checkbox" checked={value.autoHide} onChange={e=>change({autoHide:e.target.checked})}/></label>
    <p role="status">{saveFailed
      ? "Não foi possível salvar neste navegador. Os ajustes valem apenas nesta leitura."
      : `Os ajustes são salvos automaticamente neste navegador para o formato ${format}.`}</p>
    <button type="button" onClick={reset}>Restaurar ajustes</button>
  </section>;
}
