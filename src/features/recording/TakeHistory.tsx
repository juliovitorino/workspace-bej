import {missingPrerequisite} from "./scriptWorkflow";
import {openRecordingStore} from "./recordingStore";
import {recordingId,changedClocks,dateFields} from "./recordingSync";
import {listScripts} from "./library";
import {useEffect,useRef,useState} from "react";
import {referenceFrom,type Script} from "./scripts";

const fields={scheduled:"Publicação prevista",youtube:"YouTube",instagram:"Instagram",tiktok:"TikTok"};
type Dates=Partial<Record<keyof typeof fields,string>>;
export type TakeInfo={id:string;started:number;name:string;title:string;scriptId?:number;scriptUid?:string;referenceId?:string;editedAt?:number};
const suffix=/-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z(?: \(\d+\))?\.(mp4|webm)$/i;
export function takeReference(take:TakeInfo){
  if(take.referenceId)return take.referenceId;
  const legacy=take.name.replace(suffix,"");
  return referenceFrom(legacy)?legacy:undefined;
}
export function matches(take:TakeInfo,project:string){
  const ref=takeReference(take);
  if(!ref)return false;
  const uuid=referenceFrom(project);
  return ref.toLowerCase()===project.toLowerCase()||!!uuid&&referenceFrom(ref)===uuid;
}
export function belongsTo(take:TakeInfo,script:Script){
  if(take.scriptUid && script.uid)return take.scriptUid===script.uid;
  if(take.scriptId!==undefined)return take.scriptId===script.id;
  if(take.scriptUid)return false;
  const ref=script.referenceId||script.referenceUuid;
  return (script.revision??1)===1 && !!ref && matches(take,ref);
}
type Entry=TakeInfo & {dates:Dates};

async function historyTransaction<T>(write:boolean,run:(store:IDBObjectStore,done:(value:T)=>void)=>void){
  const db=await openRecordingStore("takes");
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
      if(!req.result)store.add({...info,uid:recordingId(),dates:{},clocks:{}});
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

// Earlier recordings can predate the reference being added to their script.
export async function projectTakes(project:string){
  const [takes,scripts]=await Promise.all([listTakes(),listScripts()]);
  const direct=takes.filter(t=>matches(t,project));
  const legacy=takes.filter(t=>!takeReference(t)&&t.scriptId!==undefined);
  if(legacy.length){
    for(const take of legacy){
      const script=scripts.find(s=>s.id===take.scriptId);
      const referenceId=script?.referenceId||script?.referenceUuid;
      if(referenceId&&matches({...take,referenceId},project))direct.push({...take,referenceId});
    }
  }
  return direct.sort((a,b)=>b.started-a.started).map(take=>{
    const row=scripts.find(script=>belongsTo(take,script));
    return row?.revision ? {...take,title:"V"+row.revision+" · "+take.title} : take;
  });
}

export async function markEdited(id:string,editedAt:number,project:string){
  const linked=(await projectTakes(project)).find(t=>t.id===id);
  if(!linked)throw Error("Tomada sem vínculo com o projeto.");
  await historyTransaction<void>(true,(store,done)=>{
    const req=store.get(id);
    req.onsuccess=()=>{
      if(!req.result)return store.transaction.abort();
      const referenceId=takeReference(req.result)||linked.referenceId;
      if(!matches({...req.result,referenceId},project))return store.transaction.abort();
      store.put({...req.result,referenceId,editedAt});done();
    };
  });
  window.dispatchEvent(new Event("bej-take-edited"));
  if(typeof BroadcastChannel==="function"){
    const channel=new BroadcastChannel("bej-take-edited");
    channel.postMessage(id);
    channel.close();
  }
}

function Publication({entry,script}:{entry:Entry;script?:Script}){
  const {scheduled,revision}=script??{};
  const [dates,setDates]=useState(entry.dates);
  const saved=useRef(entry.dates);
  const [status,setStatus]=useState("");
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  return <form data-dirty={dirty} onSubmit={async e=>{
    e.preventDefault();
    setSaving(true);
    try{
      const publishing=(["youtube","instagram","tiktok"] as const).some(key=>dates[key] && dates[key]!==saved.current[key]);
      if (script && publishing) {
        const [scripts,takes]=await Promise.all([listScripts(),listTakes()]);
        const current=scripts.find(item=>item.id===script.id);
        if (!current) throw Error("Roteiro indisponível");
        const missing=missingPrerequisite("Y",current,takes.filter(t=>belongsTo(t,current)));
        if (missing) {setStatus("Etapa obrigatória pendente: "+missing+".");return;}
      }
      await historyTransaction<void>(true,(store,done)=>{
        const req=store.get(entry.id);
        req.onsuccess=()=>{
          if(!req.result)return store.transaction.abort();
          const current=req.result;
          const next:Dates={...current.dates};
          for(const key of dateFields)if(dates[key]!==saved.current[key])next[key]=dates[key];
          const clocks=changedClocks<Dates>(current.dates,next,dateFields,current.clocks);
          store.put({...current,dates:next,clocks});done();
        };
      });
      saved.current=dates;setDirty(false);setStatus("Datas salvas.");
    }catch{setStatus("Falha ao salvar. Tente novamente.");}
    finally{setSaving(false);}
  }}>
    <h3>{revision && "V"+revision+" · "}{entry.title}</h3>
    <label>Data e hora da gravação
      <input readOnly value={new Date(entry.started).toLocaleString("pt-BR")}/>
    </label>
    {takeReference(entry)&&<small>ID de referência · {takeReference(entry)}</small>}
    <small>{entry.name}</small>
    <label>Data da edição do vídeo
      <input readOnly value={entry.editedAt?new Date(entry.editedAt).toLocaleString("pt-BR"):"Ainda não registrada"}/>
    </label>
    {script && <label>F · Facebook (registro no calendário)
      <input readOnly value={script.facebookPublishedAt!==undefined?new Date(script.facebookPublishedAt).toLocaleString("pt-BR"):"Ainda não registrado"}/>
    </label>}
    <div className="rs-dates">
      {(Object.keys(fields) as (keyof Dates)[]).map(key=><label key={key}>
        {key==="scheduled"?fields[key]:"Publicado · "+fields[key]}
        <input type="date" disabled={saving} value={dates[key]??(key==="scheduled"?scheduled??"":"")}
          onChange={e=>{setDates({...dates,[key]:e.target.value});setDirty(true);setStatus("Alterações pendentes");}}/>
      </label>)}
    </div>
    <div className="rs-actions"><button className="rs-primary" disabled={saving}>Salvar datas</button>
      <small role="status">{status}</small></div>
  </form>;
}

export function TakeHistory({script,scripts,close}:{script:Script|null;scripts:Script[];close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [refresh,setRefresh]=useState(0);
  const [notice,setNotice]=useState("");
  async function recover(name:string){
    const match=name.match(suffix);
    if(!match||!script)return setNotice("Selecione o MP4 ou WebM com o nome original baixado pelo BEJ.");
    const [,y,m,d,h,min,sec]=match;
    const started=Date.parse(y+"-"+m+"-"+d+"T"+h+":"+min+":"+sec+"Z");
    const referenceId=script.referenceId||script.referenceUuid;
    const info={id:"file:"+name,name,started,title:script.title,scriptId:script.id,scriptUid:script.uid,referenceId};
    const fromName=name.replace(suffix,"");
    if(!Number.isFinite(started)||!referenceId||!fromName||!matches(info,fromName))
      return setNotice("Confira o ID de referência do roteiro e o nome original do vídeo.");
    try{
      const rows=await listTakes();
      if(rows.some(row=>matches(row,referenceId)&&Math.floor(row.started/1000)===started/1000))
        return setNotice("Esta tomada já está registrada.");
      await registerTake(info);
      setNotice("Data recuperada do nome do arquivo.");
      setRefresh(n=>n+1);
    }catch{setNotice("Erro ao recuperar a data da tomada.");}
  }
  const [entries,setEntries]=useState<Entry[]>([]);
  const [status,setStatus]=useState("Carregando…");
  useEffect(()=>{
    const modal=dialog.current!;
    modal.showModal();
    let active=true;
    listTakes().then(rows=>{
      if(!active)return;
      const filtered=rows.filter(row=>!script||belongsTo(row,script)).sort((a,b)=>b.started-a.started);
      setEntries(filtered);
      setStatus(filtered.length?"":"Nenhuma tomada registrada. Baixe uma tomada para registrá-la.");
    }).catch(()=>setStatus("Não foi possível carregar o histórico."));
    return ()=>{active=false;modal.close();};
  },[script,refresh]);
  function dismiss(){
    if(!dialog.current?.querySelector("form[data-dirty=true]")||window.confirm("Descartar alterações de datas não salvas?"))close();
  }
  return <dialog ref={dialog} className="rs-history" aria-label="Tomadas e publicações"
    onCancel={e=>{e.preventDefault();dismiss();}}>
    <div className="rs-row"><h2>Tomadas e publicações</h2><button type="button" onClick={dismiss}>Fechar</button></div>
    <p>{script?(script.revision?"V"+script.revision+" · ":"")+script.title+" · ":""}Histórico local deste navegador. As datas servem para acompanhamento manual.</p>
    {script&&(script.referenceId||script.referenceUuid)&&<details>
      <summary>Recuperar data de um vídeo baixado</summary>
      <p>Escolha o arquivo original com o ID de referência. Apenas o nome será lido.</p>
      <input type="file" accept=".mp4,.webm" aria-label="Vídeo baixado" onChange={e=>{
        const name=e.target.files?.[0]?.name;e.target.value="";
        if(name)void recover(name);
      }}/>
      {notice&&<p role="status">{notice}</p>}
    </details>}
    {status&&<p role="status">{status}</p>}
    {entries.map(entry=>{
      const linked=script??scripts.find(item=>item.id===entry.scriptId&&belongsTo(entry,item))
        ??scripts.find(item=>belongsTo(entry,item));
      return <Publication key={entry.id} entry={entry} script={linked}/>;
    })}
  </dialog>;
}
