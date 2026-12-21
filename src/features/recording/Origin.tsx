import {originColor,unknownOrigin,type ScriptContent} from "./scripts";

export function originStyle(item:ScriptContent) {
  const color=originColor(item);
  return {borderLeft:"4px solid "+color,backgroundImage:"linear-gradient("+color+"26,"+color+"26)"};
}

export function OriginBadge({item}:{item:ScriptContent}) {
  return <small className="rs-origin"><i aria-hidden="true" style={{backgroundColor:originColor(item)}}/>{item.modulo_origem??unknownOrigin}</small>;
}

export function OriginFilter({items,value,change}:{items:ScriptContent[];value:string;change:(value:string)=>void}) {
  const names=new Set(items.map(item=>item.modulo_origem??unknownOrigin));
  if(value)names.add(value);
  return <select value={value} onChange={e=>change(e.target.value)} aria-label="Filtrar por módulo de origem">
    <option value="">Todas as origens</option>
    {[...names].sort().map(name=><option key={name}>{name}</option>)}
  </select>;
}
