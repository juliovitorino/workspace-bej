import {createPortal} from "react-dom";
import {TeleprompterReader} from "../teleprompter/TeleprompterReader";
import {editConflict, order, stages, type Stage, matchesStages} from "./scriptWorkflow";
import {OriginBadge,OriginFilter,originStyle} from "./Origin";
import {type PracticeRecording,unknownOrigin,originColor,originColors} from "./scripts";
import {useTextCopy} from "../../components/useTextCopy";
import {RefreshScripts, PublicationCalendar, todayKey, discardReasons, VersionLabel, linkedMilestones, missingPrerequisite, MilestoneBadges} from "./PublicationCalendar";
import {RecoveryDialog} from "./RecoveryDialog";
import {TakeHistory,listTakes,belongsTo} from "./TakeHistory";
import {CameraPreview} from "./CameraPreview";
import {useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {preparePracticeRecording,addScripts, changeScript, listScripts} from "./library";
import {manualDate, referenceFrom, defaultWpm, measure, parseScripts, searchable, serialize, validScript, type Script, type ScriptContent} from "./scripts";
import "./recording.css";

function download(items: Script[], name: string, plain=false) {
  const blob=new Blob([plain?items[0].text:serialize(items)],{type:plain?"text/plain;charset=utf-8":"application/json"});
  const link=document.createElement("a");
  link.href=URL.createObjectURL(blob);
  link.download=(name.replace(/[^\p{L}\p{N} _-]+/gu,"").trim().slice(0,90)||"roteiro")+(plain?".txt":".json");
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

function Metrics({text,wpm}: ScriptContent) {
  const stats=useMemo(()=>measure(text,wpm||defaultWpm),[text,wpm]);
  return <div className="rs-metrics">
    <span>{stats.characters.toLocaleString("pt-BR")} caracteres</span>
    <span>{stats.words.toLocaleString("pt-BR")} palavras</span>
    <strong>≈ {wpm>=30 && wpm<=400 ? stats.duration : "—"}</strong>
  </div>;
}

function EyeIcon({expanded}:{expanded:boolean}) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {expanded ? <path d="M3 3l18 18M10 5.2A11 11 0 0 1 22 12a17 17 0 0 1-3 4M6 6.5A15 15 0 0 0 2 12q4 7 10 7a11 11 0 0 0 5.5-1.5M10 10a3 3 0 0 0 4 4"/>
      : <><path d="M2 12Q6 5 12 5t10 7q-4 7-10 7T2 12Z"/><circle cx="12" cy="12" r="3"/></>}
  </svg>;
}

function ReferenceIcon({paste=false}:{paste?:boolean}) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {paste?<><rect x="8" y="2" width="8" height="5" rx="2"/>
      <path d="M8 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h4M16 4h2a2 2 0 0 1 2 2v2"/>
      <rect x="12" y="11" width="10" height="11" rx="2"/></>:<path d="M5 12h14M12 5v14"/>}
  </svg>;
}

function approvalInput(time?:number){
 if(time===undefined)return "";
 const date=new Date(time);
 const local=new Date(time-date.getTimezoneOffset()*60000);
 return local.toISOString().slice(0,16);
}
function approvalTimestamp(value:string){
 if(!value)return undefined;
 const time=new Date(value).getTime();
 return Number.isFinite(time)?time:undefined;
}

function Editor({original,close,save,focusReference,preparing}:{preparing:boolean;focusReference:boolean;original?:Script;close:()=>void;save:(draft:ScriptContent)=>Promise<void>}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [title,setTitle]=useState(original?.title??"");
  const [text,setText]=useState(original?.text??"");
  const [rehearsing,setRehearsing]=useState(false);
  const [scheduled,setScheduled]=useState(original?.scheduled??"");
  const [approved,setApproved]=useState(approvalInput(original?.approvedAt));
  const [rate,setRate]=useState(String(original?.wpm??defaultWpm));
  const [reference,setReference]=useState(original?.referenceId??original?.referenceUuid??"");
  const [expanded,setExpanded]=useState(focusReference||!!reference);
  const input=useRef<HTMLInputElement>(null);
  const [pasteHint,setPasteHint]=useState("");
  const referenceUuid=referenceFrom(reference);
  const [origin,setOrigin]=useState(original ? original.modulo_origem??"" : "Manual");
  const [color,setColor]=useState(original ? originColor(original) : originColors.Manual);
  const draft={reviewedAt:original?.reviewedAt,modulo_origem:origin||undefined,modulo_origem_cor:color,manualRecordedOn:original?.manualRecordedOn,manualEditedOn:original?.manualEditedOn,
    manualRecordedAt:original?.manualRecordedAt,manualEditedAt:original?.manualEditedAt,
    youtubePublishedAt:original?.youtubePublishedAt,instagramPublishedAt:original?.instagramPublishedAt,tiktokPublishedAt:original?.tiktokPublishedAt,facebookPublishedAt:original?.facebookPublishedAt,
    title,text:text.trim()?text:"",scheduled:scheduled||undefined,approvedAt:approvalTimestamp(approved),wpm:Number(rate),referenceUuid,referenceId:reference.trim()||undefined};
  function updateReference(value:string){
    setReference(value);
    setPasteHint("");
  }
  async function paste(){
    const field=input.current;
    try {
      const value=await navigator.clipboard.readText();
      if(!field || field!==input.current)return;
      if(value.trim()) updateReference(value.trim().replace(/[\r\n]+/g," "));
      else setPasteHint("A área de transferência está vazia.");
    } catch {
      setPasteHint("Cole diretamente no campo usando Ctrl+V ou mantenha o dedo pressionado.");
    }
    field?.focus();
  }
  const body=useRef<HTMLTextAreaElement>(null);
  const [bodyHint,setBodyHint]=useState("");
  const {copyText,copyDialog}=useTextCopy(original?.uid,"pt-BR");
  async function copyScript(){
    setBodyHint("");
    const copied=await copyText(text);
    if(copied && body.current?.value===text) setBodyHint("Roteiro copiado!");
  }
  async function pasteScript(){
    const field=body.current;
    if(!field)return;
    try {
      const value=(await navigator.clipboard.readText()).replace(/\r\n?/g,"\n");
      if(field!==body.current || field.disabled)return;
      field.focus();
      if(!value){
        setBodyHint("A área de transferência não contém texto.");
        return;
      }
      const start=field.selectionStart;
      field.setRangeText(value,start,field.selectionEnd,"end");
      setText(field.value);
      setBodyHint("");
    } catch {
      if(field!==body.current)return;
      field.focus();
      setBodyHint("Cole diretamente no campo com Ctrl+V, ⌘V ou um toque prolongado.");
    }
  }
  const dirty=approved!==approvalInput(original?.approvedAt)||scheduled!==(original?.scheduled??"")||reference!==(original?.referenceId??original?.referenceUuid??"")||title!==(original?.title??"")||text!==(original?.text??"")||draft.wpm!==(original?.wpm??defaultWpm);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  useLayoutEffect(()=>{
    const el=modal.current!;
    el.showModal();
    if(focusReference)input.current?.focus();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault(); e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  function cancel(){
    if (!saving && (!dirty || window.confirm("Descartar as alterações deste roteiro?"))) close();
  }
  return <><dialog ref={modal} className="rs-editor" aria-labelledby="rs-heading"
    onCancel={e=>{e.preventDefault();cancel();}}>
    <form onSubmit={async e=>{
      e.preventDefault();
      if (saving || !validScript(draft)) return;
      setSaving(true);
      setError("");
      try {
        const checking = original && (draft.scheduled!==original.scheduled ||
          draft.approvedAt!==original.approvedAt || !draft.text.trim());
        const linked = checking ? (await listTakes()).filter(t=>belongsTo(t,original)) : [];
        const conflict=editConflict(original,draft,linked,todayKey(new Date()));
        if (conflict) {setError(conflict);return;}
        if (draft.approvedAt!==undefined && draft.approvedAt!==original?.approvedAt) {
          if (!original) {setError("Cadastre o roteiro e conclua R, P, G e E antes de aprovar.");return;}
          const missing=missingPrerequisite("A",{...original,...draft},linked);
          if (missing) {setError("Não é possível aprovar para upload. Etapa obrigatória pendente: "+missing+".");return;}
        }
        await save(draft);
        close();
      } catch (e) {setError(message(e));}
      finally {setSaving(false);}
    }}>
      <h2 id="rs-heading">{original?"Editar roteiro":"Novo roteiro"}</h2>
      <div className="rs-actions">
        <label>Módulo de origem<select disabled={saving} value={origin} onChange={e=>{
          setOrigin(e.target.value);
          setColor(originColors[e.target.value]??originColors.Manual);
        }}>
          <option value="">{unknownOrigin}</option>
          {[...new Set([...Object.keys(originColors),...(origin?[origin]:[])])].map(name=><option key={name}>{name}</option>)}
        </select></label>
        <label>Cor no calendário<input type="color" disabled={saving} value={color} onChange={e=>setColor(e.target.value)}/></label>
      </div>
      <label>Título<input required autoFocus disabled={saving} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      {preparing && <small>Defina a previsão e salve para abrir a câmera. Sem data, o roteiro permanece na biblioteca.</small>}
      <label>P · Programado no calendário — previsão de publicação
        {draft.reviewedAt===null && <small>Revisão pendente. Em Planejamento, selecione a pílula em “Programar roteiros sem data” e pressione R.</small>}
        <input type="date" max="9999-12-31" value={scheduled} disabled={saving || ((!text.trim() || draft.reviewedAt===null) && !scheduled)} onChange={e=>setScheduled(e.target.value)}/>
      </label>
      <fieldset className="rs-approval">
        <legend>A · Aprovado para upload</legend>
        <label>Data e hora da aprovação
          <input type="datetime-local" value={approved} disabled={saving}
            onChange={e=>setApproved(e.target.value)}/>
        </label>
        <div className="rs-actions">
          <button type="button" disabled={saving} onClick={()=>setApproved(approvalInput(Date.now()))}>Aprovar agora</button>
          <button type="button" disabled={saving||!approved} onClick={()=>setApproved("")}>Remover aprovação</button>
        </div>
        <small>Registro manual de que você assistiu e aprovou o vídeo para upload. Não publica automaticamente.</small>
      </fieldset>
      {!expanded?<button className="rs-link" type="button" disabled={saving}
        onClick={()=>setExpanded(true)}><ReferenceIcon/> Adicionar ID de referência</button>:
        <div>
          <label htmlFor="rs-reference">ID de referência (opcional)</label>
          <div className="rs-ref">
            <input id="rs-reference" ref={input} autoFocus={!focusReference&&!original?.referenceUuid&&!original?.referenceId}
              value={reference} onChange={e=>updateReference(e.target.value)} disabled={saving}
              autoComplete="off" spellCheck={false} placeholder="Ex.: ainda-bem-que"
              aria-describedby="rs-reference-help"/>
            <button type="button" disabled={saving} title="Colar ID" aria-label="Colar ID" onClick={paste}><ReferenceIcon paste/></button>
            <button type="button" disabled={saving} onClick={()=>{updateReference("");setExpanded(false);}}>Remover</button>
          </div>
          <small id="rs-reference-help" role="status">{pasteHint||"Aceita texto livre, UUID ou ID completo da produção."}</small>
        </div>}
      <div className="rs-body">
        <div className="rs-caption">
          <label htmlFor="rs-script-text">Texto do roteiro</label>
          <button type="button" disabled={saving || !text.trim()} title="Ensaiar no teleprompter"
            aria-label="Ensaiar no teleprompter" aria-haspopup="dialog" onClick={()=>setRehearsing(true)}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="3" width="20" height="15" rx="2"/>
              <path d="M8 7h10M8 10.5h10M8 14h6M9 21h6M12 18v3"/>
              <path d="M4 8.5v4l2-2z" fill="currentColor"/>
            </svg>
          </button>
          <button type="button" disabled={saving||!text.trim()} title="Copiar texto do roteiro" aria-label="Copiar texto do roteiro"
            onClick={copyScript}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
          </button>
          <button type="button" disabled={saving} title="Colar texto do roteiro" aria-label="Colar texto do roteiro"
            onClick={pasteScript}><ReferenceIcon paste/></button>
        </div>
        {bodyHint&&<small role="status">{bodyHint}</small>}
        <textarea id="rs-script-text" ref={body} disabled={saving} value={text}
          onChange={e=>{setText(e.target.value);setBodyHint("");}}
          placeholder="Deixe em branco para salvar apenas a ideia."/>
      </div>
      <div className="rs-row">
        <label className="rs-rate">Palavras por minuto
          <input type="number" min="30" max="400" required disabled={saving} value={rate} onChange={e=>setRate(e.target.value)}/>
        </label>
        <Metrics {...draft}/>
      </div>
      {error&&<div role="alert">{error}</div>}
      <div className="rs-actions">
        <button type="button" disabled={saving} onClick={cancel}>Cancelar</button>
        <button className="rs-primary" disabled={saving||!validScript(draft)}>{saving?"Salvando…":preparing && scheduled && text.trim()?"Salvar e preparar gravação":text.trim()?"Salvar roteiro":"Salvar ideia"}</button>
      </div>
    </form>
  </dialog>{copyDialog}
    {rehearsing && createPortal(
      <TeleprompterReader profile="rehearsal" title={"Ensaio · "+(title.trim()||"Roteiro")}
        paragraphs={text.split(/\r?\n/).map((line,i)=>({id:String(i),text:line||"\u00a0"}))}
        onClose={()=>setRehearsing(false)}/>,document.body)}
  </>;
}

function message(e:unknown){
  if(e instanceof DOMException) return e.name==="QuotaExceededError"
    ?"Espaço insuficiente neste navegador. Libere espaço e tente novamente."
    :"Não foi possível acessar o IndexedDB. Verifique as permissões do navegador.";
  return e instanceof Error?e.message:"Não foi possível concluir a operação.";
}

function StageFilter({value,change,inclusive,setInclusive}:{inclusive:boolean;setInclusive:(next:boolean)=>void;value:Stage[];change:(next:Stage[])=>void}) {
  const menu=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    function outside(event:PointerEvent) {
      if(menu.current && !menu.current.contains(event.target as Node)) menu.current.open=false;
    }
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[]);
  return <details className="rs-stage-filter" ref={menu}
    onBlur={event=>{
      if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open=false;
    }}
    onKeyDown={event=>{
      if(event.key==="Escape") {
        event.currentTarget.open=false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }}>
    <summary>{value.length ? (inclusive?"Inclui · ":"Exatos · ")+order.filter(code=>value.includes(code)).join(", ") : inclusive?"Todos os estados":"Nenhum estado"}</summary>
    <div role="group" aria-label="Indicadores do cartão">
      <label><input type="checkbox" checked={inclusive} onChange={event=>setInclusive(event.target.checked)}/>Todos</label>
      <small>{inclusive?"Permite outros estados":"Somente os marcados"}</small>
      {order.map(code=><label key={code}>
        <input type="checkbox" checked={value.includes(code)} onChange={event=>
          change(event.target.checked ? [...value,code] : value.filter(item=>item!==code))}/>
        {code} · {stages[code]}
      </label>)}
    </div>
  </details>;
}

export function RecordingStudio({initial}:{initial?:PracticeRecording}){
  const [origin,setOrigin]=useState("");
  const [recovery,setRecovery]=useState(false);
  const [planning,setPlanning]=useState<boolean|number>(false);
  const [history,setHistory]=useState<Script|null|undefined>();
  const [shortcut,setShortcut]=useState(!!initial);
  const [prepareAfterSave,setPrepareAfterSave]=useState(false);
  const [preview,setPreview]=useState<Script|null|undefined>();
  const [takes,setTakes]=useState<Awaited<ReturnType<typeof listTakes>>>();
  const [historyError,setHistoryError]=useState(false);
  useEffect(()=>{
    if(preview!==undefined||history!==undefined||recovery)return;
    let active=true;
    function refresh(){
      void listTakes().then(rows=>{
        if(active){setTakes(rows.sort((a,b)=>b.started-a.started));setHistoryError(false);}
      }).catch(()=>{if(active)setHistoryError(true);});
    }
    refresh();
    function synced(){
      refresh();
      void listScripts().then(rows=>{if(active)setItems(rows);}).catch(e=>{if(active)setError(message(e));});
    }
    window.addEventListener("bej-recording-synced",synced);
    window.addEventListener("focus",refresh);
    window.addEventListener("bej-take-edited",refresh);
    const channel=typeof BroadcastChannel==="function"?new BroadcastChannel("bej-take-edited"):null;
    if(channel)channel.onmessage=refresh;
    return ()=>{
      active=false;
      window.removeEventListener("bej-recording-synced",synced);
      window.removeEventListener("focus",refresh);
      window.removeEventListener("bej-take-edited",refresh);
      channel?.close();
    };
  },[preview,history,recovery]);
  const [items,setItems]=useState<Script[]>([]);
  const [editor,setEditor]=useState<Script|null|undefined>(undefined);
  const [focusReference,setFocusReference]=useState(false);
  const [search,setSearch]=useState("");
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const file=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    let alive=true;
    async function load() {
      if(initial) {
        const history=await listTakes().catch(()=>undefined);
        if(!alive)return;
        const {rows,script}=await preparePracticeRecording(initial,row=>!!history && !history.some(t=>belongsTo(t,row)));
        if(alive){
          setItems(rows);
          if(script && !script.scheduled) {setPrepareAfterSave(true);setEditor(script);}
          else setPreview(script);
        }
      } else {
        const rows=await listScripts();
        if(alive)setItems(rows);
      }
    }
    load()
      .catch(e=>{if(alive)setError(message(e));})
      .finally(()=>{if(alive)setBusy(false);});
    return ()=>{alive=false;};
  },[initial]);
  const query=searchable(search.trim());
  const today=todayKey(new Date());
  const [inclusive,setInclusive]=useState(true);
  const [stageFilter,setStageFilter]=useState<Stage[]>([]);
  const [onlyDiscard,setOnlyDiscard]=useState(false);
  const reasons=useMemo(()=>discardReasons(items,historyError?undefined:takes,today),[items,takes,historyError,today]);
  const filtered=items.filter(item=>{
    if (!stageFilter.length) return inclusive;
    const marks=linkedMilestones(item,historyError?[]:(takes??[]).filter(t=>belongsTo(t,item)),today);
    return matchesStages(marks,stageFilter,inclusive);
  }).filter(item=>!origin||(item.modulo_origem??unknownOrigin)===origin).filter(item=>!onlyDiscard||reasons.has(item.id)).filter(item=>!query||searchable(item.referenceId??"").includes(query)||item.referenceUuid?.includes(referenceFrom(query)??query)||searchable(item.title+" "+item.text).includes(query));
  const [expandedIds,setExpandedIds]=useState(()=>new Set<number>());
  const allOpen=filtered.length>0 && filtered.every(item=>expandedIds.has(item.id));
  const toggleLabel=allOpen?"Recolher todos os roteiros visíveis":"Expandir todos os roteiros visíveis";
  function showDetails(rows:Script[],open:boolean) {
    setExpandedIds(current=>{
      const next=new Set(current);
      for (const row of rows) {
        if (open) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });
  }
  async function reload(){
    const [rows,historyRows]=await Promise.all([listScripts(),listTakes()]);
    setItems(rows);
    setTakes(historyRows.sort((a,b)=>b.started-a.started));
    setHistoryError(false);
    setError("");
    return rows;
  }
  async function run(action:()=>Promise<Script[]>,notice:string,clear=true){
    setBusy(true);setStatus("");setError("");
    try {
      setItems(await action());
      if(clear)setSearch("");
      setStatus(notice);
    } catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  return <section className="rs-library" aria-label="Recording Studio">
    <div className="rs-row">
      <div><div className="rs-brand">BEJ Recording Studio</div><h2>Biblioteca de roteiros</h2></div>
      <div className="rs-actions">
        <button type="button" onClick={()=>setRecovery(true)}>Gravações temporárias</button>
        <button type="button" onClick={()=>setHistory(null)}>Tomadas e publicações</button>
        <button type="button" onClick={()=>setPreview(null)}>Testar câmera e microfone</button>
        <button type="button" className="rs-caption" aria-haspopup="dialog" disabled={busy} onClick={()=>setPlanning(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="3"/>
            <path d="M7 3v4m10-4v4M3 10h18M8 14h1m4 0h1m-6 3h1"/>
          </svg>
          Planejamento
        </button>
        <button className="rs-primary" disabled={busy} onClick={()=>setEditor(null)}>+ Novo roteiro</button>
      </div>
    </div>
    <p>Os roteiros ficam neste navegador. Exporte a biblioteca para guardar uma cópia ou levá-la a outro dispositivo.</p>
    <div className="rs-tools">
      <OriginFilter items={items} value={origin} change={setOrigin}/>
      <StageFilter inclusive={inclusive} setInclusive={setInclusive} value={stageFilter} change={setStageFilter}/>
      <div className="rs-search-row">
        <input type="search" aria-label="Buscar roteiros" placeholder="Buscar por título, texto ou ID" value={search} onChange={e=>setSearch(e.target.value)}/>
        <button type="button" className="rs-eye" disabled={!filtered.length} aria-label={toggleLabel}
          title={toggleLabel} aria-expanded={allOpen} onClick={()=>showDetails(filtered,!allOpen)}>
          <EyeIcon expanded={allOpen}/>
        </button>
        <RefreshScripts disabled={busy} refresh={()=>run(reload,"Biblioteca atualizada.",false)}/>
      </div>
      <input hidden type="file" ref={file} accept=".txt,.json" onChange={async e=>{
        const selected=e.target.files?.[0];
        e.target.value="";
        if(!selected)return;
        try {
          const entries=parseScripts(selected.name,await selected.text());
          if(window.confirm("Adicionar "+entries.length+" roteiro(s) como novas cópias? Os atuais serão mantidos."))
            await run(()=>addScripts(entries),"Importação concluída.");
        } catch(e){setError(message(e));setStatus("");}
      }}/>
      <button disabled={busy} onClick={()=>file.current?.click()}>Importar TXT ou JSON</button>
      <button disabled={busy||!items.length} onClick={()=>download(items,"BEJ-Roteiros")}>Exportar biblioteca</button>
    </div>
    {(reasons.size>0 || onlyDiscard) && <label className="rs-discard-filter">
      <input type="checkbox" checked={onlyDiscard} onChange={e=>setOnlyDiscard(e.target.checked)}/>
      Somente versões descartáveis ({reasons.size})
    </label>}
    {error&&<div role="alert">{error} <button disabled={busy} onClick={()=>run(reload,"Biblioteca atualizada.",false)}>Recarregar</button></div>}
    <div className="rs-status" role="status">{busy?"Carregando…":status}</div>
    {!busy&&!error&&!filtered.length&&<div className="rs-empty">{items.length?"Nenhum roteiro encontrado.":"Crie seu primeiro roteiro ou importe um arquivo."}</div>}
    <div className="rs-grid">
      {filtered.map(item=>{
        const linked=(takes??[]).filter(row=>belongsTo(row,item));
        const latest=linked[0];
        const edited=linked.reduce((date,row)=>Math.max(date,row.editedAt??0),0);
        const open=expandedIds.has(item.id);
        const label=open?"Ocultar detalhes":"Mostrar detalhes";
        const duration=item.text.trim()?measure(item.text,item.wpm).duration.replace(/^00:/,""):"";
        return <article style={originStyle(item)} key={item.id} data-open={open}>
          <div className="rs-script-heading">
            <div className="rs-script-title">
              {reasons.has(item.id) ?
                <button type="button" className="rs-reason" aria-label={"Por que V"+item.revision+" é descartável?"}
                  onClick={()=>window.alert("Versão descartável. "+reasons.get(item.id))}>
                  <VersionLabel item={item} reason={reasons.get(item.id)}/>
                </button> : <VersionLabel item={item}/>}
              <OriginBadge item={item}/>
              <h3 title={item.title}>{item.title}</h3>
            </div>
            <button type="button" className="rs-eye" aria-label={label+" de "+item.title}
              title={label} aria-expanded={open} aria-controls={"rs-details-"+item.id}
              onClick={()=>showDetails([item],!open)}>
              <EyeIcon expanded={open}/>
            </button>
          </div>
          {!open && <div className="rs-summary">
            <small>{item.scheduled ? <time dateTime={item.scheduled}>Prevista em {item.scheduled.split("-").reverse().join("/")}</time> : "Sem data"}
              {duration ? " · ≈ "+duration : " · Ideia"}</small>
            <MilestoneBadges marks={linkedMilestones(item,historyError?[]:linked,today)}/>
          </div>}
          <div className="rs-details" id={"rs-details-"+item.id} aria-hidden={!open}>
            <div className="rs-details-body">
              <MilestoneBadges marks={linkedMilestones(item,historyError?[]:linked,today)}/>
              <small>Roteiro atualizado em {new Date(item.updated).toLocaleString("pt-BR")} · {item.wpm} palavras/min</small>
              <button className="rs-link" disabled={busy} title="ID de referência"
                  aria-label={((item.referenceId||item.referenceUuid)?"Editar":"Adicionar")+" ID de referência de "+item.title}
                  onClick={()=>{setFocusReference(true);setEditor(item);}}>
                  {(item.referenceId||item.referenceUuid)?<span>ID · {item.referenceId??item.referenceUuid}</span>:<><ReferenceIcon/> ID</>}
                </button>
              <p>{item.text.trim() ? item.text.slice(0,250) : "Ideia cadastrada · roteiro pendente"}</p>
              {item.reviewedAt!==undefined && <strong>R · Roteiro revisado · {item.reviewedAt===null?"Pendente":new Date(item.reviewedAt).toLocaleString("pt-BR")}</strong>}
              <Metrics {...item}/>
              {item.scheduled&&<strong>P · Publicação prevista · {item.scheduled.split("-").reverse().join("/")}</strong>}
              <strong>Última gravação · {historyError?"Histórico indisponível":latest?new Date(latest.started).toLocaleString("pt-BR"):item.manualRecordedAt!==undefined?new Date(item.manualRecordedAt).toLocaleString("pt-BR"):manualDate(item.manualRecordedOn)}</strong>
              <strong>Última edição do vídeo · {historyError?"Histórico indisponível":edited?new Date(edited).toLocaleString("pt-BR"):item.manualEditedAt!==undefined?new Date(item.manualEditedAt).toLocaleString("pt-BR"):manualDate(item.manualEditedOn)}</strong>
              <strong>A · Aprovado para upload · {item.approvedAt!==undefined?new Date(item.approvedAt).toLocaleString("pt-BR"):"Pendente"}</strong>
              <strong>Y · YouTube · {item.youtubePublishedAt!==undefined?new Date(item.youtubePublishedAt).toLocaleString("pt-BR"):"Pendente"}</strong>
              <strong>I · Instagram · {item.instagramPublishedAt!==undefined?new Date(item.instagramPublishedAt).toLocaleString("pt-BR"):"Pendente"}</strong>
              <strong>T · TikTok · {item.tiktokPublishedAt!==undefined?new Date(item.tiktokPublishedAt).toLocaleString("pt-BR"):"Pendente"}</strong>
              <strong>F · Facebook · {item.facebookPublishedAt!==undefined?new Date(item.facebookPublishedAt).toLocaleString("pt-BR"):"Pendente"}</strong>
              <button type="button" className="rs-primary" disabled={busy || !item.text.trim()} onClick={()=>{
                if(item.reviewedAt===null) {setPlanning(item.id);return;}
                if(!item.scheduled) {setShortcut(false);setPrepareAfterSave(true);setEditor(item);}
                else {setShortcut(false);setPreview(item);}
              }}>{item.reviewedAt===null?"Revisar no calendário":item.scheduled?"Preparar gravação":"Programar antes de gravar"}</button>
              <button type="button" onClick={()=>setHistory(item)}>Histórico de tomadas</button>
              <div className="rs-actions">
                <button disabled={busy} onClick={()=>setEditor(item)}>Editar</button>
                <button disabled={busy} onClick={()=>run(()=>addScripts([{...item,manualRecordedOn:undefined,manualEditedOn:undefined,manualRecordedAt:undefined,manualEditedAt:undefined,approvedAt:undefined,youtubePublishedAt:undefined,instagramPublishedAt:undefined,tiktokPublishedAt:undefined,facebookPublishedAt:undefined,title:item.title+" (cópia)"}]),"Cópia criada.")}>Duplicar</button>
                <button disabled={busy||!item.text.trim()} aria-label={"Exportar TXT de "+item.title} onClick={()=>download([item],item.title,true)}>TXT</button>
                <button disabled={busy} aria-label={"Exportar JSON de "+item.title} onClick={()=>download([item],item.title)}>JSON</button>
                <button disabled={busy} className="rs-delete" onClick={()=>{
                  if(window.confirm("Excluir o roteiro "+(item.revision?"V"+item.revision+" ":"")+"“"+item.title+"” deste navegador?"))
                    void run(()=>changeScript(item,null),"Roteiro excluído.",false);
                }}>Excluir</button>
              </div>
            </div>
          </div>
      </article>;})}
    </div>
    {recovery&&<RecoveryDialog close={()=>setRecovery(false)}/>}
    {history!==undefined&&<TakeHistory scripts={items} script={history} close={()=>setHistory(undefined)}/>}
    {preview!==undefined&&<CameraPreview autoPreview={shortcut && !!preview} script={preview??undefined} close={()=>{setShortcut(false);setPreview(undefined);}}/>}
    {planning!==false&&<PublicationCalendar reviewId={typeof planning==="number"?planning:undefined} reload={async()=>{await reload();}} takes={takes} historyError={historyError} items={items} close={()=>setPlanning(false)} edit={setEditor}
      refreshHistory={setTakes}
      updateItem={async (item,patch)=>setItems(await changeScript(item,{...item,...patch}))}/>}
    {editor!==undefined&&<Editor preparing={prepareAfterSave} focusReference={focusReference} original={editor??undefined} close={()=>{setEditor(undefined);setFocusReference(false);setPrepareAfterSave(false);}} save={async draft=>{
      const rows=await (editor?changeScript(editor,draft):addScripts([draft]));
      setItems(rows);
      if(prepareAfterSave && editor && draft.scheduled && draft.text.trim())setPreview(rows.find(row=>row.id===editor.id));
      setError("");setSearch("");setStatus("Roteiro salvo.");
    }}/>}
  </section>;
}
