import {useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {addScripts, changeScript, listScripts} from "./library";
import {defaultWpm, measure, parseScripts, searchable, serialize, validScript, type Script, type ScriptContent} from "./scripts";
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

function Editor({original,close,save}:{original?:Script;close:()=>void;save:(draft:ScriptContent)=>Promise<void>}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [title,setTitle]=useState(original?.title??"");
  const [text,setText]=useState(original?.text??"");
  const [rate,setRate]=useState(String(original?.wpm??defaultWpm));
  const draft={title,text,wpm:Number(rate)};
  const dirty=title!==(original?.title??"")||text!==(original?.text??"")||draft.wpm!==(original?.wpm??defaultWpm);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  useLayoutEffect(()=>{
    const el=modal.current!;
    el.showModal();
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
  return <dialog ref={modal} className="rs-editor" aria-labelledby="rs-heading"
    onCancel={e=>{e.preventDefault();cancel();}}>
    <form onSubmit={async e=>{
      e.preventDefault();
      if (saving || !validScript(draft)) return;
      setSaving(true);
      try {await save(draft);close();}
      catch (e) {setError(message(e));setSaving(false);}
    }}>
      <h2 id="rs-heading">{original?"Editar roteiro":"Novo roteiro"}</h2>
      <label>Título<input required autoFocus disabled={saving} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label className="rs-body">Texto do roteiro
        <textarea required disabled={saving} value={text} onChange={e=>setText(e.target.value)}
          placeholder="Escreva ou cole o roteiro completo aqui."/>
      </label>
      <div className="rs-row">
        <label className="rs-rate">Palavras por minuto
          <input type="number" min="30" max="400" required disabled={saving} value={rate} onChange={e=>setRate(e.target.value)}/>
        </label>
        <Metrics {...draft}/>
      </div>
      {error&&<div role="alert">{error}</div>}
      <div className="rs-actions">
        <button type="button" disabled={saving} onClick={cancel}>Cancelar</button>
        <button className="rs-primary" disabled={saving||!validScript(draft)}>{saving?"Salvando…":"Salvar roteiro"}</button>
      </div>
    </form>
  </dialog>;
}

function message(e:unknown){
  if(e instanceof DOMException) return e.name==="QuotaExceededError"
    ?"Espaço insuficiente neste navegador. Libere espaço e tente novamente."
    :"Não foi possível acessar o IndexedDB. Verifique as permissões do navegador.";
  return e instanceof Error?e.message:"Não foi possível concluir a operação.";
}

export function RecordingStudio(){
  const [items,setItems]=useState<Script[]>([]);
  const [editor,setEditor]=useState<Script|null|undefined>(undefined);
  const [search,setSearch]=useState("");
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const file=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    let alive=true;
    listScripts().then(rows=>{if(alive)setItems(rows);})
      .catch(e=>{if(alive)setError(message(e));})
      .finally(()=>{if(alive)setBusy(false);});
    return ()=>{alive=false;};
  },[]);
  const query=searchable(search.trim());
  const filtered=items.filter(item=>!query||searchable(item.title+" "+item.text).includes(query));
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
      <button className="rs-primary" disabled={busy} onClick={()=>setEditor(null)}>+ Novo roteiro</button>
    </div>
    <p>Os roteiros ficam neste navegador. Exporte a biblioteca para guardar uma cópia ou levá-la a outro dispositivo.</p>
    <div className="rs-tools">
      <input type="search" aria-label="Buscar roteiros" placeholder="Buscar por título ou texto" value={search} onChange={e=>setSearch(e.target.value)}/>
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
    {error&&<div role="alert">{error} <button disabled={busy} onClick={()=>run(listScripts,"Biblioteca atualizada.",false)}>Recarregar</button></div>}
    <div className="rs-status" role="status">{busy?"Carregando…":status}</div>
    {!busy&&!error&&!filtered.length&&<div className="rs-empty">{items.length?"Nenhum roteiro encontrado.":"Crie seu primeiro roteiro ou importe um arquivo."}</div>}
    <div className="rs-grid">
      {filtered.map(item=><article key={item.id}>
        <small>{new Date(item.updated).toLocaleString("pt-BR")} · {item.wpm} palavras/min</small>
        <h3>{item.title}</h3>
        <p>{item.text.slice(0,250)}</p>
        <Metrics {...item}/>
        <div className="rs-actions">
          <button disabled={busy} onClick={()=>setEditor(item)}>Editar</button>
          <button disabled={busy} onClick={()=>run(()=>addScripts([{...item,title:item.title+" (cópia)"}]),"Cópia criada.")}>Duplicar</button>
          <button disabled={busy} aria-label={"Exportar TXT de "+item.title} onClick={()=>download([item],item.title,true)}>TXT</button>
          <button disabled={busy} aria-label={"Exportar JSON de "+item.title} onClick={()=>download([item],item.title)}>JSON</button>
          <button disabled={busy} className="rs-delete" onClick={()=>{
            if(window.confirm("Excluir o roteiro “"+item.title+"” deste navegador?"))
              void run(()=>changeScript(item,null),"Roteiro excluído.",false);
          }}>Excluir</button>
        </div>
      </article>)}
    </div>
    {editor!==undefined&&<Editor original={editor??undefined} close={()=>setEditor(undefined)} save={async draft=>{
      setItems(await (editor?changeScript(editor,draft):addScripts([draft])));
      setError("");setSearch("");setStatus("Roteiro salvo.");
    }}/>}
  </section>;
}
