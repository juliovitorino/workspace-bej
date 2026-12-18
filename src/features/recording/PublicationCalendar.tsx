import {useLayoutEffect, useMemo, useRef, useState} from "react";
import {belongsTo, type listTakes} from "./TakeHistory";
import {referenceFrom, searchable, type Script} from "./scripts";
import "./publicationCalendar.css";

const months = new Intl.DateTimeFormat("pt-BR", {month:"long", year:"numeric"});
const weekdays = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
const pad = (value:number) => String(value).padStart(2,"0");

const stages = {all:"Planejados", draft:"Só roteiro", recorded:"Gravados", ready:"Prontos", published:"Publicados", unknown:"Sem histórico"};
type Stage = keyof typeof stages;
type Takes = Awaited<ReturnType<typeof listTakes>>;

function formatOf(item:Script) {
  const id = item.referenceId?.trim().toLowerCase();
  const uuid = id && referenceFrom(id);
  if (!uuid || id===uuid) return "Sem formato";
  return id.startsWith("video-"+uuid+"-") ? "Vídeo" : "Short";
}

function stageOf(item:Script, takes:Takes|undefined, today:string):Stage {
  if (!takes) return "unknown";
  // The library supplies takes in descending recording order.
  const linked = takes.filter(take=>belongsTo(take,item));
  if (linked.some(({dates})=>[dates?.youtube,dates?.instagram,dates?.tiktok]
    .some(date=>date && date<=today))) return "published";
  if (!linked.length) return "draft";
  return linked[0].editedAt ? "ready" : "recorded";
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
  const [stage,setStage] = useState<Stage>("all");
  const [format,setFormat] = useState("");
  const [query,setQuery] = useState("");
  const localDate = now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
  const rows = useMemo(()=>items.filter(item=>item.scheduled?.startsWith(prefix)).map(item=>({
    item, format:formatOf(item), stage:stageOf(item,historyError?undefined:takes,localDate),
    search:searchable([item.title,item.referenceId,item.referenceUuid,item.id].join(" "))
  })),[items,prefix,takes,historyError,localDate]);
  const term = searchable(query.trim());
  const matches = rows.filter(row=>(!format || row.format===format) && row.search.includes(term));
  const byDate = new Map<string,typeof rows>();
  const selected = historyError || !takes ? "all" : stage;
  for (const row of matches) {
    if (selected!=="all" && row.stage!==selected) continue;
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
      <button type="button" onClick={()=>{setQuery("");setFormat("");setStage("all");}}>Limpar filtros</button>
    </div>
    <div className="rs-plan-counts" role="group" aria-label="Filtrar por estágio">
      {(["all","draft","recorded","ready","published"] as const).map(key=>
        <button type="button" key={key} data-stage={key} aria-pressed={key===selected}
          disabled={key!=="all" && (historyError || !takes)} onClick={()=>setStage(key===selected?"all":key)}>
          {stages[key]} <b>{key==="all"?matches.length:historyError||!takes?"—":matches.filter(r=>r.stage===key).length}</b>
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
          {entries?.map(({item,stage,format})=><button data-stage={stage} type="button" key={item.id} onClick={()=>edit(item)}>
            <small>{format} · {stage==="draft"?"Roteiro":stage==="recorded"?"Gravado":stage==="ready"?"Pronto":stage==="published"?"Publicado":"Sem histórico"}</small>
            {item.title}
          </button>)}
        </section>;
      })}
    </div>
    <p>{byDate.size ? "Selecione um título para editar o roteiro." : rows.length ? "Nenhum resultado para os filtros." : "Nenhuma publicação prevista neste mês."}</p>
  </dialog>;
}
