import {useLayoutEffect, useRef, useState} from "react";
import type {Script} from "./scripts";
import "./publicationCalendar.css";

const months = new Intl.DateTimeFormat("pt-BR", {month:"long", year:"numeric"});
const weekdays = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
const pad = (value:number) => String(value).padStart(2,"0");

export function PublicationCalendar({items,close,edit}:{
  items: Script[];
  close: () => void;
  edit: (item: Script) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [month,setMonth] = useState(() => new Date());
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  },[]);

  const year = month.getFullYear();
  const index = month.getMonth();
  const prefix = year+"-"+pad(index+1)+"-";
  const offset = new Date(year,index,1).getDay();
  const days = new Date(year,index+1,0).getDate();
  const move = (step:number) => setMonth(new Date(year,index+step,1));
  const now = new Date();
  const today = year===now.getFullYear() && index===now.getMonth() ? now.getDate() : 0;
  const byDate = new Map<string,Script[]>();
  for (const item of items) {
    const date = item.scheduled;
    if (!date?.startsWith(prefix)) continue;
    const group = byDate.get(date);
    if (group) group.push(item);
    else byDate.set(date,[item]);
  }

  return <dialog ref={dialog} className="rs-plan" aria-labelledby="rs-plan-title" onCancel={close}>
    <div className="rs-row">
      <h2 id="rs-plan-title">Planejamento de publicações</h2>
      <button type="button" onClick={close}>Fechar</button>
    </div>
    <div className="rs-row rs-plan-nav">
      <h3 aria-live="polite">{months.format(month)}</h3>
      <div className="rs-actions">
        <button type="button" aria-label="Mês anterior" onClick={()=>move(-1)}>‹</button>
        <button type="button" onClick={()=>setMonth(new Date())}>Hoje</button>
        <button type="button" aria-label="Próximo mês" onClick={()=>move(1)}>›</button>
      </div>
    </div>
    <div className="rs-plan-grid">
      {weekdays.map(day=><strong key={day}>{day}</strong>)}
      {Array.from({length:days},(_,i)=>{
        const day = i+1;
        const date = prefix+pad(day);
        const entries = byDate.get(date);
        return <section key={date} style={i===0?{gridColumnStart:offset+1}:undefined}
          aria-label={day+" de "+months.format(month)} aria-current={today===day?"date":undefined}>
          <time dateTime={date}>{day}</time>
          {entries?.map(item=><button type="button" key={item.id} onClick={()=>edit(item)}>{item.title}</button>)}
        </section>;
      })}
    </div>
    <p>{byDate.size ? "Selecione um título para editar o roteiro." : "Nenhuma publicação prevista neste mês."}</p>
  </dialog>;
}
