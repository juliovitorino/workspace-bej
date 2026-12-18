import {useLayoutEffect, useMemo, useRef, useState} from "react";
import {belongsTo, type listTakes} from "./TakeHistory";
import {referenceFrom, searchable, type Script} from "./scripts";
import "./publicationCalendar.css";

const months = new Intl.DateTimeFormat("pt-BR", {month:"long", year:"numeric"});
const weekdays = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
const pad = (value:number) => String(value).padStart(2,"0");

const stages = {P:"Planejado", R:"Roteiro", G:"Gravado", E:"Editado", Y:"YouTube", I:"Instagram", T:"TikTok"};
type Stage = keyof typeof stages;
const order = Object.keys(stages) as Stage[];
type Milestones = Partial<Record<Stage,string>>;

function Badge({code,detail}:{code:Stage;detail?:string}) {
  const label = [stages[code],detail].filter(Boolean).join(" · ");
  return <span className="rs-badge" data-code={code} title={label} aria-label={label} role="img">{code}</span>;
}

type Takes = Awaited<ReturnType<typeof listTakes>>;

function formatOf(item:Script) {
  const id = item.referenceId?.trim().toLowerCase();
  const uuid = id && referenceFrom(id);
  if (!uuid || id===uuid) return "Sem formato";
  return id.startsWith("video-"+uuid+"-") ? "Vídeo" : "Short";
}

function milestones(item:Script, takes:Takes|undefined, today:string) {
  const date = (time?:number)=>time ? new Date(time).toLocaleString("pt-BR") : "";
  const result:Milestones = {P:date(item.created)};
  if (item.text.trim()) result.R = item.clocks?.text ? "Texto atualizado em "+date(item.clocks.text) : "";
  const linked = takes?.filter(take=>belongsTo(take,item)) ?? [];
  if (!linked.length) return result;
  result.G = date(linked[0].started);
  const edited = linked.reduce((last,take)=>Math.max(last,take.editedAt??0),0);
  if (edited) result.E = date(edited);
  for (const [key,network] of [["Y","youtube"],["I","instagram"],["T","tiktok"]] as const) {
    let latest = "";
    for (const take of linked) {
      const value = take.dates?.[network];
      if (value && value<=today && value>latest) latest = value;
    }
    if (latest) result[key] = latest.split("-").reverse().join("/");
  }
  return result;
}

export function PublicationCalendar({items,takes,historyError,close,edit}:{
  takes: Takes | undefined;
  historyError: boolean;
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
  const [stage,setStage] = useState<Stage>("P");
  const [format,setFormat] = useState("");
  const [query,setQuery] = useState("");
  const localDate = now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
  const rows = useMemo(()=>items.filter(item=>item.scheduled?.startsWith(prefix)).map(item=>({
    item, format:formatOf(item), marks:milestones(item,historyError?undefined:takes,localDate),
    search:searchable([item.title,item.referenceId,item.referenceUuid,item.id].join(" "))
  })),[items,prefix,takes,historyError,localDate]);
  const term = searchable(query.trim());
  const matches = rows.filter(row=>(!format || row.format===format) && row.search.includes(term));
  const byDate = new Map<string,typeof rows>();
  const unavailable = (key:Stage)=>key!=="P" && key!=="R" && (historyError || !takes);
  const selected = unavailable(stage) ? "P" : stage;
  for (const row of matches) {
    if (!(selected in row.marks)) continue;
    const date = row.item.scheduled!;
    const group = byDate.get(date);
    if (group) group.push(row);
    else byDate.set(date,[row]);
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
    <div className="rs-actions rs-plan-filter">
      <input type="search" placeholder="Buscar por título ou ID" aria-label="Buscar por título ou ID" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Formato" value={format} onChange={e=>setFormat(e.target.value)}>
        <option value="">Todos os formatos</option>
        <option value="Short">Shorts · 9:16</option>
        <option value="Vídeo">Vídeos · 16:9</option>
        <option>Sem formato</option>
      </select>
      <button type="button" onClick={()=>{setQuery("");setFormat("");setStage("P");}}>Limpar filtros</button>
    </div>
    <div className="rs-plan-counts" role="group" aria-label="Filtrar por estágio">
      {order.map(key=>
        <button type="button" key={key} aria-pressed={key===selected}
          disabled={unavailable(key)} onClick={()=>setStage(key===selected?"P":key)}>
          <Badge code={key}/> {stages[key]} <b>{unavailable(key)?"—":matches.filter(r=>key in r.marks).length}</b>
        </button>)}
    </div>
    {historyError || !takes ? <p role="status">{historyError?"Histórico indisponível":"Carregando histórico…"}</p> : null}
    <div className="rs-plan-grid">
      {weekdays.map(day=><strong key={day}>{day}</strong>)}
      {Array.from({length:days},(_,i)=>{
        const day = i+1;
        const date = prefix+pad(day);
        const entries = byDate.get(date);
        return <section key={date} style={i===0?{gridColumnStart:offset+1}:undefined}
          aria-label={day+" de "+months.format(month)} aria-current={today===day?"date":undefined}>
          <time dateTime={date}>{day}</time>
          {entries?.map(({item,marks,format})=><button type="button" key={item.id} onClick={()=>edit(item)}>
            <small>{format}</small>
            {item.title}
            <span className="rs-badges">
              {order.map(code=>code in marks && <Badge key={code} code={code} detail={marks[code]}/>)}
            </span>
          </button>)}
        </section>;
      })}
    </div>
    <p>{byDate.size ? "Selecione um título para editar o roteiro." : rows.length ? "Nenhum resultado para os filtros." : "Nenhuma publicação prevista neste mês."}</p>
  </dialog>;
}
