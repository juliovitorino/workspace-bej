import {OriginBadge,OriginFilter,originStyle} from "./Origin";
import {isPracticeShort,unknownOrigin,originColor} from "./scripts";
import {useLayoutEffect, useMemo, useRef, useState} from "react";
import {belongsTo, listTakes} from "./TakeHistory";
import {family, referenceFrom, searchable, type Script} from "./scripts";
import {listScripts} from "./library";
import "./publicationCalendar.css";

const months = new Intl.DateTimeFormat("pt-BR", {month:"long", year:"numeric"});
const weekdays = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
const pad = (value:number) => String(value).padStart(2,"0");

import { stages, order, type Stage, type Milestones, linkedMilestones, missingPrerequisite } from "./scriptWorkflow";
export { linkedMilestones, missingPrerequisite } from "./scriptWorkflow";

export function RefreshScripts({disabled,refresh}:{disabled:boolean;refresh:()=>void}) {
  return <button type="button" className="rs-eye" title="Recarregar roteiros" aria-label="Recarregar roteiros" disabled={disabled} onClick={refresh}>
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M20 15a8.5 8.5 0 0 1-14 3l-3-4"/>
    </svg>
  </button>;
}

function Badge({code,detail}:{code:Stage;detail?:string}) {
  const label = [stages[code],detail].filter(Boolean).join(" · ");
  return <span className="rs-badge" data-code={code} title={label} aria-label={label} role="img">{code}</span>;
}

type Takes = Awaited<ReturnType<typeof listTakes>>;

function formatOf(item:Script) {
  if(isPracticeShort(item.modulo_origem))return "Short";
  const id = item.referenceId?.trim().toLowerCase();
  const uuid = id && referenceFrom(id);
  if (!uuid || id===uuid) return "Sem formato";
  return id.startsWith("video-"+uuid+"-") ? "Vídeo" : "Short";
}

export function MilestoneBadges({marks}:{marks:Milestones}) {
  return <span className="rs-badges">
    {order.map(code=>code in marks && <Badge key={code} code={code} detail={marks[code]}/>)}
  </span>;
}

function milestones(item:Script, takes:Takes|undefined, today:string) {
  return linkedMilestones(item,takes?.filter(take=>belongsTo(take,item)) ?? [],today);
}

function published(marks:Milestones) {
  return !!(marks.Y || marks.I || marks.T);
}

// Include unscheduled versions and other months, even when the calendar is filtered.
export function discardReasons(items:Script[],takes:Takes|undefined,today:string) {
  const reasons=new Map<number,string>();
  if (!takes) return reasons;
  const publishedByFamily=new Map<string,string>();
  const publishedIds=new Set<number>();
  for (const item of items) {
    const key=family(item);
    if (!key) continue;
    const marks=milestones(item,takes,today);
    if (!published(marks)) continue;
    publishedIds.add(item.id);
    const networks=(["Y","I","T"] as const).filter(code=>marks[code]).map(code=>stages[code]);
    publishedByFamily.set(key,"V"+(item.revision??1)+" já publicada em "+networks.join(", ")+".");
  }
  for (const item of items) {
    const reason=publishedByFamily.get(family(item)??"");
    if (reason && !publishedIds.has(item.id)) reasons.set(item.id,reason);
  }
  return reasons;
}

export function VersionLabel({item,reason}:{item:Script;reason?:string}) {
  if (!family(item)) return null;
  return <span className="rs-versions">
    <span className="rs-version">V{item.revision??1}</span>
    {reason && <span className="rs-discard" title={"Descartável · "+reason}
      aria-label={"Descartável · "+reason} role="img">D</span>}
  </span>;
}

export function todayKey(now:Date) {
  return now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
}

export function PublicationCalendar({reviewId,items,takes,historyError,close,edit,updateItem,refreshHistory,reload}:{
  reviewId?:number;
  reload:()=>Promise<void>;
  updateItem: (item:Script,patch:Partial<Pick<Script,"reviewedAt"|"scheduled"|"manualRecordedOn"|"manualEditedOn"|"manualRecordedAt"|"manualEditedAt"|"approvedAt"|"youtubePublishedAt"|"instagramPublishedAt"|"tiktokPublishedAt">>)=>Promise<void>;
  refreshHistory: (takes:Takes)=>void;
  takes: Takes | undefined;
  historyError: boolean;
  items: Script[];
  close: () => void;
  edit: (item: Script) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initialDate]=useState(()=>items.find(item=>item.id===reviewId)?.scheduled);
  const [month,setMonth] = useState(() => initialDate ? new Date(initialDate+"T12:00:00") : new Date());
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (reviewId!==undefined) element.querySelector<HTMLElement>(initialDate
      ? '.rs-plan-grid button[aria-pressed="true"]' : ".rs-unscheduled select")?.focus();
    return () => element.close();
  },[reviewId,initialDate]);

  const year = month.getFullYear();
  const index = month.getMonth();
  const prefix = year+"-"+pad(index+1)+"-";
  const offset = new Date(year,index,1).getDay();
  const days = new Date(year,index+1,0).getDate();
  const move = (step:number) => setMonth(new Date(year,index+step,1));
  const now = new Date();
  const today = year===now.getFullYear() && index===now.getMonth() ? now.getDate() : 0;
  const [stage,setStage] = useState<Stage>("C");
  const [origin,setOrigin]=useState("");
  const [gantt,setGantt]=useState(false);
  const [format,setFormat] = useState("");
  const [query,setQuery] = useState("");
  const localDate = todayKey(now);
  const reasons=useMemo(()=>discardReasons(items,historyError?undefined:takes,localDate),
    [items,historyError,takes,localDate]);
  const rows = useMemo(()=>items.filter(item=>item.scheduled?.startsWith(prefix)).map(item=>({
    item, format:formatOf(item), marks:milestones(item,historyError?undefined:takes,localDate),
    search:searchable([item.title,item.referenceId,item.referenceUuid,item.id].join(" "))
  })),[items,prefix,takes,historyError,localDate]);
  const term = searchable(query.trim());
  const matches = rows.filter(row=>(!origin || (row.item.modulo_origem??unknownOrigin)===origin) && (!format || row.format===format) && row.search.includes(term));
  const byDate = new Map<string,typeof rows>();
  const unavailable = (key:Stage)=>(key==="R" || key==="G" || key==="E") && (historyError || !takes);
  const selected = unavailable(stage) ? "C" : stage;
  for (const row of matches) {
    if (!(selected in row.marks)) continue;
    const date = row.item.scheduled!;
    const group = byDate.get(date);
    if (group) group.push(row);
    else byDate.set(date,[row]);
  }

  const visible=[...byDate.keys()].sort().flatMap(date=>byDate.get(date)!);
  const legend=new Map(visible.map(({item})=>[JSON.stringify([item.modulo_origem,originColor(item)]),item]));
  const focusScheduled = useRef(false);
  const [activeId,setActiveId] = useState<number|null>(initialDate ? reviewId??null : null);
  const active=visible.find(row=>row.item.id===activeId)?.item;
  const [drag,setDrag] = useState<Script|null>(null);
  const [target,setTarget] = useState("");
  const [saving,setSaving] = useState(false);
  useLayoutEffect(()=>{
    if (focusScheduled.current && !saving) {
      focusScheduled.current=false;
      dialog.current?.querySelector<HTMLButtonElement>('.rs-plan-grid button[aria-pressed="true"]')?.focus();
    }
  },[saving]);
  const [pendingId,setPendingId]=useState(String(reviewId??""));
  const [pendingDate,setPendingDate]=useState("");
  const unscheduled=items.filter(item=>!item.scheduled && !published(milestones(item,takes,localDate)) &&
    (!origin || (item.modulo_origem??unknownOrigin)===origin) && (!format || formatOf(item)===format) &&
    searchable([item.title,item.referenceId,item.referenceUuid,item.id].join(" ")).includes(term));
  const selectedScript=unscheduled.find(row=>String(row.id)===pendingId);
  const [notice,setNotice] = useState("");
  const canMove = (marks:Milestones)=>!!takes && !historyError && !saving && !published(marks);
  function cancelDrag() {
    setDrag(null);
    setTarget("");
  }
  function touchDate(x:number,y:number) {
    return document.elementFromPoint(x,y)?.closest<HTMLElement>(".rs-plan-grid section")?.dataset.date ?? "";
  }
  async function drop(date:string, item=drag) {
    cancelDrag();
    if (!item || !date || item.scheduled===date || saving || historyError || !takes) return;
    if (date<todayKey(new Date())) {
      setNotice("Escolha hoje ou uma data futura. A data original foi mantida.");
      return;
    }
    setSaving(true);
    setNotice("Verificando publicações…");
    try {
      // Another tab may have registered a publication since the calendar opened.
      const current = await listTakes();
      refreshHistory(current.sort((a,b)=>b.started-a.started));
      const today = todayKey(new Date());
      if (date<today) {
        setNotice("Escolha hoje ou uma data futura. A data original foi mantida.");
        return;
      }
      if (published(milestones(item,current,today))) {
        setNotice("Este conteúdo já foi publicado. A data foi mantida.");
        return;
      }
      const missing=missingPrerequisite("P",item,[]);
      if (missing) {setNotice("Não é possível programar. Etapa pendente: "+missing+".");return;}
      await updateItem(item,{scheduled:date});
      if (!item.scheduled) {
        focusScheduled.current=true;
        setPendingId("");setPendingDate("");setStage("P");setActiveId(item.id);setGantt(false);
        setMonth(new Date(date+"T12:00:00"));
      }
      setNotice((item.scheduled?"Publicação reagendada para ":"Publicação programada para ")+date.split("-").reverse().join("/")+".");
    } catch {
      setNotice("Não foi possível reagendar. Atualize a biblioteca e tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  // Serialize shortcuts so consecutive marks see the previous write.
  const pending = useRef(Promise.resolve());
  async function initialize(id:number,code:"R"|"G"|"E"|"A"|"Y"|"I"|"T") {
    if (saving || drag) return;
    const label = code==="R" ? "Revisão" : code==="G" ? "Gravação" : code==="E" ? "Edição" : code==="A" ? "Aprovação para upload" : stages[code];
    try {
      const [scripts,current] = await Promise.all([listScripts(),listTakes()]);
      const item = scripts.find(row=>row.id===id);
      if (!item) throw Error("Roteiro indisponível");
      refreshHistory(current.slice().sort((a,b)=>b.started-a.started));
      const now = Date.now();
      const today = todayKey(new Date(now));
      const existing = code==="R" ? (item.reviewedAt!=null ? new Date(item.reviewedAt).toLocaleString("pt-BR") : "") : (code==="G" && item.manualRecordedOn && item.manualRecordedAt===undefined && !current.some(t=>belongsTo(t,item))) ||
        (code==="E" && item.manualEditedOn && item.manualEditedAt===undefined && !current.some(t=>belongsTo(t,item)&&t.editedAt))
        ? "" : milestones(item,current,today)[code];
      if (existing) {
        setNotice(label+" já registrada em "+existing+".");
        return;
      }
      const missing=missingPrerequisite(code,item,current.filter(t=>belongsTo(t,item)));
      if (missing) {
        setNotice("Não é possível registrar "+label+". Etapa obrigatória pendente: "+missing+".");
        return;
      }
      const patch = code==="R" ? {reviewedAt:now} : code==="G" ? {manualRecordedAt:now} : code==="E" ? {manualEditedAt:now} : code==="A" ? {approvedAt:now} : code==="Y" ? {youtubePublishedAt:now} : code==="I" ? {instagramPublishedAt:now} : {tiktokPublishedAt:now};
      await updateItem(item,patch);
      setNotice(label+" registrada em "+new Date(now).toLocaleString("pt-BR")+" · "+item.title);
    } catch {
      setNotice("Não foi possível registrar a data. Reabra a biblioteca e tente novamente.");

    }
  }

  return <dialog ref={dialog} className="rs-plan" aria-labelledby="rs-plan-title" onCancel={close}>
    <div className="rs-row">
      <h2 id="rs-plan-title">Planejamento de publicações</h2>
      <div className="rs-actions">
        <RefreshScripts disabled={saving} refresh={async()=>{
          setSaving(true);
          try { await reload(); setNotice("Biblioteca atualizada."); }
          catch { setNotice("Não foi possível atualizar a biblioteca."); }
          finally {setSaving(false);}
        }}/>
        <button type="button" onClick={close}>Fechar</button>
      </div>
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
      <OriginFilter items={items} value={origin} change={setOrigin}/>
      <button type="button" aria-pressed={gantt} onClick={()=>setGantt(!gantt)}>{gantt?"Ver calendário":"Ver Gantt"}</button>
      <select aria-label="Formato" value={format} onChange={e=>setFormat(e.target.value)}>
        <option value="">Todos os formatos</option>
        <option value="Short">Shorts · 9:16</option>
        <option value="Vídeo">Vídeos · 16:9</option>
        <option>Sem formato</option>
      </select>
      <button type="button" onClick={()=>{setOrigin("");setQuery("");setFormat("");setStage("C");}}>Limpar filtros</button>
    </div>
    {unscheduled.length>0 && <details className="rs-unscheduled" open={reviewId!==undefined && !initialDate}>
      <summary>Programar roteiros sem data ({unscheduled.length})</summary>
      <div className="rs-actions rs-plan-filter">
        <select aria-label="Roteiro sem data" value={pendingId} onChange={e=>setPendingId(e.target.value)}>
          <option value="">Escolha um roteiro</option>
          {unscheduled.map(item=><option key={item.id} value={item.id}>{item.revision?"V"+item.revision+" · ":""}{item.title}</option>)}
        </select>
        {selectedScript && <button type="button" onClick={()=>edit(selectedScript)}>Editar</button>}
        <input type="date" aria-label="Previsão de publicação" min={localDate} max="9999-12-31" value={pendingDate} onChange={e=>setPendingDate(e.target.value)}/>
        <button type="button" disabled={saving || !takes || historyError || !selectedScript || !pendingDate || pendingDate<localDate}
          onClick={()=>{if(selectedScript)void drop(pendingDate,selectedScript);}}>Programar</button>
      </div>
    </details>}
    <div className="rs-plan-counts" role="group" aria-label="Filtrar por estágio">
      {order.map(key=>
        <button type="button" key={key} aria-pressed={key===selected}
          disabled={unavailable(key)} onClick={()=>setStage(key===selected?"C":key)}>
          <Badge code={key}/> {stages[key]} <b>{unavailable(key)?"—":matches.filter(r=>key in r.marks).length}</b>
        </button>)}
    </div>
    {historyError || !takes ? <p role="status">{historyError?"Histórico indisponível":"Carregando histórico…"}</p> : null}
    <div className="rs-actions" aria-label="Legenda de origens">
      {[...legend].map(([key,item])=><OriginBadge key={key} item={item}/>)}
    </div>
    {gantt ? <>
      <p>Da criação até a publicação prevista, limitado ao mês exibido. Clique no título para editar.</p>
      <div className="rs-timeline">
        <div style={{gridTemplateColumns:"minmax(150px, 220px) repeat("+days+", minmax(26px, 1fr))"}}>
          <strong>Roteiro</strong>
          {Array.from({length:days},(_,i)=><strong key={i}>{i+1}</strong>)}
          {visible.map(({item,marks},i)=>{
            const end=Number(item.scheduled!.slice(-2));
            const created=item.created?todayKey(new Date(item.created)):item.scheduled!;
            const start=created.startsWith(prefix)?Math.min(end,Number(created.slice(-2))):created<prefix?1:end;
            return <div key={item.id} style={{display:"contents"}}>
              <button type="button" disabled={saving} style={{gridRow:i+2,gridColumn:1,...originStyle(item)}} onClick={()=>edit(item)}>
                {item.title}<MilestoneBadges marks={marks}/>
              </button>
              <span title={item.title+" · "+item.scheduled} style={{gridRow:i+2,gridColumn:(start+1)+" / "+(end+2),...originStyle(item),borderRight:"5px solid "+originColor(item)}}>{end}</span>
            </div>;
          })}
        </div>
      </div>
    </> : <>
    <p role={notice.startsWith("Não é possível") || notice.startsWith("Não foi possível") ? "alert" : "status"} className={"rs-plan-notice"+(notice.startsWith("Não é possível") || notice.startsWith("Não foi possível") ? " rs-plan-notice--alert" : "")}>{notice || "Arraste para hoje ou uma data futura. Um clique seleciona, dois abrem. A sequência é C → P → R → G → E → A → Y/I/T. Pressione R para registrar a revisão, G para gravação, E para edição e A para aprovação. Y, I e T registram a publicação com data e hora atuais. Publicações com Y, I ou T ficam bloqueadas para arraste."}</p>
    {active && <div className="rs-actions">
      <strong>{active.title}</strong>
      <button type="button" onClick={()=>edit(active)}>Editar</button>
      <button type="button" disabled={saving || active.reviewedAt!=null || !active.text.trim()}
        onClick={()=>{pending.current=pending.current.then(()=>initialize(active.id,"R"));}}>
        {active.reviewedAt!=null?"R · Revisado":"R · Marcar como revisado"}
      </button>
    </div>}
    <div className="rs-plan-grid">
      {weekdays.map(day=><strong key={day}>{day}</strong>)}
      {Array.from({length:days},(_,i)=>{
        const day = i+1;
        const date = prefix+pad(day);
        const entries = byDate.get(date);
        return <section key={date} data-date={date} data-target={target===date && date>=localDate && drag?.scheduled!==date}
          onDragOver={event=>{
            if (!drag) return;
            event.preventDefault();
            event.dataTransfer.dropEffect=date<todayKey(new Date())?"none":"move";
            setTarget(date);
          }}
          onDragLeave={event=>{if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setTarget("");}}
          onDrop={event=>{event.preventDefault();void drop(date);}}
          style={i===0?{gridColumnStart:offset+1}:undefined}
          aria-label={day+" de "+months.format(month)} aria-current={today===day?"date":undefined}>
          <time dateTime={date}>{day}</time>
          {entries?.map(({item,marks,format})=><button type="button" key={item.id} disabled={saving}
            style={originStyle(item)}
            draggable={canMove(marks)}
            aria-pressed={activeId===item.id}
            aria-keyshortcuts="R G E A Y I T Enter"
            title={published(marks)?"Já publicado · clique duas vezes para editar":"Clique duas vezes para editar"}
            onDoubleClick={()=>edit(item)}
            onKeyDown={event=>{
              if (event.altKey || event.metaKey || event.ctrlKey || event.repeat || event.nativeEvent.isComposing) return;
              const key = event.key.toUpperCase();
              if (key==="ENTER") {
                event.preventDefault();
                edit(item);
              } else if (activeId===item.id && (key==="R" || key==="G" || key==="E" || key==="A" || key==="Y" || key==="I" || key==="T")) {
                event.preventDefault();
                pending.current = pending.current.then(()=>initialize(item.id,key));
              }
            }}
            onDragStart={event=>{
              if (!canMove(marks)) return event.preventDefault();
              event.dataTransfer.effectAllowed="move";
              event.dataTransfer.setData("text/plain",item.title);
              setDrag(item);
            }}
            onDragEnd={cancelDrag}
            onClick={event=>{
              const reason=reasons.get(item.id);
              if (reason && (event.target as Element).closest(".rs-discard")) setNotice("Descartável · "+reason);
              event.currentTarget.focus({preventScroll:true});
              setActiveId(item.id);
            }}>
            {canMove(marks) && <span className="rs-move" aria-hidden="true"
              onClick={event=>event.stopPropagation()}
              onPointerDown={event=>{
                if (event.pointerType==="mouse") return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag(item);
              }}
              onPointerMove={event=>{
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  setTarget(touchDate(event.clientX,event.clientY));
              }}
              onPointerCancel={cancelDrag}
              onPointerUp={event=>{if (event.currentTarget.hasPointerCapture(event.pointerId))
                void drop(touchDate(event.clientX,event.clientY));}}>✥</span>}
            <VersionLabel item={item} reason={reasons.get(item.id)}/>
            <small>{format}</small>
            {item.title}
            <MilestoneBadges marks={marks}/>
          </button>)}
        </section>;
      })}
    </div>
    </>}
    {!byDate.size && <p>{rows.length ? "Nenhum resultado para os filtros." : "Nenhuma publicação prevista neste mês."}</p>}
  </dialog>;
}
