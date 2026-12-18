import {useEffect,useRef,useState} from "react";
import type {Script} from "./scripts";

const fields={scheduled:"Publicação prevista",youtube:"YouTube",instagram:"Instagram",tiktok:"TikTok"};
type Dates=Partial<Record<keyof typeof fields,string>>;
export type TakeInfo={id:string;started:number;name:string;title:string;scriptId?:number;referenceId?:string;editedAt?:number};
type Entry=TakeInfo & {dates:Dates};

async function historyTransaction<T>(write:boolean,run:(store:IDBObjectStore,done:(value:T)=>void)=>void){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open("bej-recording-history",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("takes",{keyPath:"id"});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction("takes",write?"readwrite":"readonly");
      let result:T;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error);
      run(tx.objectStore("takes"),value=>{result=value;});
    });
  }finally{db.close();}
}

// A second download must preserve the original dates.
export function registerTake(info:TakeInfo){
  return historyTransaction<void>(true,(store,done)=>{
    const req=store.get(info.id);
    req.onsuccess=()=>{
      if(!req.result)store.add({...info,dates:{}});
      done();
    };
  });
}

export function listTakes(){
  return historyTransaction<Entry[]>(false,(store,done)=>{
    const req=store.getAll();
    req.onsuccess=()=>done(req.result);
  });
}

export function markEdited(id:string,editedAt:number){
  return historyTransaction<void>(true,(store,done)=>{
    const req=store.get(id);
    req.onsuccess=()=>{
      if(!req.result)return store.transaction.abort();
      store.put({...req.result,editedAt});done();
    };
  });
}

function Publication({entry}:{entry:Entry}){
  const [dates,setDates]=useState(entry.dates);
  const [status,setStatus]=useState("");
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  return <form data-dirty={dirty} onSubmit={async e=>{
    e.preventDefault();
    setSaving(true);
    try{
      await historyTransaction<void>(true,(store,done)=>{
        const req=store.get(entry.id);
        req.onsuccess=()=>{
          if(!req.result)return store.transaction.abort();
          store.put({...req.result,dates});done();
        };
      });
      setDirty(false);setStatus("Datas salvas.");
    }catch{setStatus("Falha ao salvar. Tente novamente.");}
    finally{setSaving(false);}
  }}>
    <h3>{entry.title}</h3>
    <strong>Gravado em {new Date(entry.started).toLocaleString("pt-BR")}</strong>
    <small>{entry.name}</small>
    <label>Data da edição do vídeo
      <input readOnly value={entry.editedAt?new Date(entry.editedAt).toLocaleString("pt-BR"):"Ainda não registrada"}/>
    </label>
    <div className="rs-dates">
      {(Object.keys(fields) as (keyof Dates)[]).map(key=><label key={key}>
        {key==="scheduled"?fields[key]:"Publicado · "+fields[key]}
        <input type="date" disabled={saving} value={dates[key]??""}
          onChange={e=>{setDates({...dates,[key]:e.target.value});setDirty(true);setStatus("Alterações pendentes");}}/>
      </label>)}
    </div>
    <div className="rs-actions"><button className="rs-primary" disabled={saving}>Salvar datas</button>
      <small role="status">{status}</small></div>
  </form>;
}

export function TakeHistory({script,close}:{script:Script|null;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [entries,setEntries]=useState<Entry[]>([]);
  const [status,setStatus]=useState("Carregando…");
  useEffect(()=>{
    const modal=dialog.current!;
    modal.showModal();
    let active=true;
    listTakes().then(rows=>{
      if(!active)return;
      const filtered=rows.filter(row=>!script||row.scriptId===script.id).sort((a,b)=>b.started-a.started);
      setEntries(filtered);
      setStatus(filtered.length?"":"Nenhuma tomada registrada. Baixe uma tomada para registrá-la.");
    }).catch(()=>setStatus("Não foi possível carregar o histórico."));
    return ()=>{active=false;modal.close();};
  },[script]);
  function dismiss(){
    if(!dialog.current?.querySelector("form[data-dirty=true]")||window.confirm("Descartar alterações de datas não salvas?"))close();
  }
  return <dialog ref={dialog} className="rs-history" aria-label="Tomadas e publicações"
    onCancel={e=>{e.preventDefault();dismiss();}}>
    <div className="rs-row"><h2>Tomadas e publicações</h2><button type="button" onClick={dismiss}>Fechar</button></div>
    <p>{script?script.title+" · ":""}Histórico local deste navegador. As datas servem para acompanhamento manual.</p>
    {status&&<p role="status">{status}</p>}
    {entries.map(entry=><Publication key={entry.id} entry={entry}/>)}
  </dialog>;
}
