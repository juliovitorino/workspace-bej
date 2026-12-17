import type {VideoProject} from "../services/videoProject";

export type Settings=NonNullable<VideoProject["silenceSettings"]>;

export function SilenceSliders({settings,change,disabled=false}:{
  settings:Settings;change:(settings:Settings)=>void;disabled?:boolean;
}){
  return <>{([["minSilence","Silêncio mínimo detectado",.2,1.5],["minCut","Tempo mínimo removível",.1,3],
    ["margin","Margem preservada por lado",.05,.6]] as const).map(([key,label,min,max])=>
    <label key={key} style={{display:"block",marginBottom:"0.8rem"}}>
      {label} · <b>{settings[key].toFixed(2)} s</b>
      <input type="range" aria-label={label} min={min} max={max} step={.05} disabled={disabled}
        value={settings[key]} onChange={event=>change({...settings,[key]:Number(event.target.value)})}
        style={{display:"block",width:"100%"}}/>
    </label>)}</>;
}

export function SilenceTools({busy,hidden,analyze,clear,toggle}:{
  busy:boolean;hidden:boolean;analyze:(force:boolean)=>void;clear:()=>void;toggle:()=>void;
}){
  const visibility=hidden?"Mostrar fita de silêncios":"Ocultar fita de silêncios";
  return <div className="fc-modes" role="group" aria-label="Fita de silêncios">
    <button disabled={busy} onClick={()=>analyze(false)}>{busy?"Aguarde…":"Analisar silêncios"}</button>
    <button disabled={busy} aria-label="Reanalisar silêncios" title="Reanalisar silêncios ignorando o cache" onClick={()=>analyze(true)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
        <path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 16-1l1 2M20 15a8.5 8.5 0 0 1-16 1l-1-2"/>
      </svg>
    </button>
    <button disabled={busy} aria-label="Limpar fita de silêncios" title="Limpar fita de silêncios e decisões individuais" onClick={clear}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>
      </svg>
    </button>
    <button aria-label={visibility} title={visibility} onClick={toggle}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
        <path d="M2 12Q12-4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>{hidden&&<path d="M2 2l20 20"/>}
      </svg>
    </button>
  </div>;
}
