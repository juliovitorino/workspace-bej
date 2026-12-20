import {recordingId,dateFields,emptyRecording,mergeRecording,scriptFields,validateRecording,type RecordingData,type SyncScript,type SyncTake} from "./recordingSync";
import {scriptContent} from "./scripts";

export function openRecordingStore(name:"scripts"|"takes"):Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(name==="scripts"?"bej-recording-studio":"bej-recording-history",1);
    req.onupgradeneeded=()=>req.result.createObjectStore(name,{keyPath:"id",autoIncrement:name==="scripts"});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
}

// Read and reconcile inside each write transaction so that changes after preview
// are merged with current rows. Retrying after an interrupted import is safe.
async function reconcile(name:"scripts"|"takes",visit:(store:IDBObjectStore,rows:unknown[])=>void){
  const db=await openRecordingStore(name);
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(name,"readwrite");
      const store=tx.objectStore(name);
      tx.onabort=()=>reject(tx.error??Error("Não foi possível sincronizar o Recording Studio."));
      tx.oncomplete=()=>resolve();
      const req=store.getAll();
      req.onsuccess=()=>{
        try{visit(store,req.result);}
        catch(error){tx.abort();reject(error);}
      };
    });
  }finally{db.close();}
}

type StoredScript=SyncScript & {id:number;deleted?:number;versionFamily?:string};
type StoredTake=SyncTake & {id:string;scriptId?:number};
async function synchronize(incoming:RecordingData){
  const local=emptyRecording();
  const migrate=new Set<string>();
  const localIds=new Map<string,number>();
  const globalIds=new Map<number,string>();
  await reconcile("scripts",(store,rows)=>{
    for(const row of rows as StoredScript[]){
      const uid=row.uid??recordingId();
      if(!row.uid)migrate.add(uid);
      localIds.set(uid,row.id);
      globalIds.set(row.id,uid);
      if(row.deleted){local.deleted.push({uid,deleted:row.deleted,versionFamily:row.versionFamily,revision:row.revision});continue;}
      const created=row.created??row.updated;
      local.scripts.push({...scriptContent(row),uid,created,updated:row.updated,
        clocks:row.clocks??Object.fromEntries(scriptFields.map(k=>[k,row.updated]))});
    }
    const merged=mergeRecording(local,{...incoming,takes:[]});
    for(const row of [...merged.scripts,...merged.deleted]){
      const id=localIds.get(row.uid);
      if(id!==undefined){
        if(migrate.has(row.uid)||incoming.scripts.length||incoming.deleted.length)store.put({...row,id});
      }else{
        const add=store.add(row);
        add.onsuccess=()=>{localIds.set(row.uid,Number(add.result));};
      }
    }
    local.scripts=merged.scripts;
    local.deleted=merged.deleted;
  });
  await reconcile("takes",(store,rows)=>{
    const keys=new Map<string,string>();
    for(const row of rows as StoredTake[]){
      const uid=row.uid??recordingId();
      if(!row.uid||(!row.scriptUid&&row.scriptId&&globalIds.has(row.scriptId)))migrate.add(uid);
      keys.set(uid,row.id);
      local.takes.push({...row,uid,scriptUid:row.scriptUid??(row.scriptId?globalIds.get(row.scriptId):undefined),
        clocks:row.clocks??Object.fromEntries(dateFields.filter(k=>row.dates[k]!==undefined).map(k=>[k,row.started]))});
    }
    const merged=mergeRecording(local,{...emptyRecording(),takes:incoming.takes});
    for(const row of merged.takes){
      if(!migrate.has(row.uid)&&!incoming.takes.length)continue;
      const id=keys.get(row.uid)??row.uid;
      store.put({...row,id,scriptId:row.scriptUid?localIds.get(row.scriptUid):undefined});
    }
    local.takes=merged.takes;
  });
  return validateRecording(local);
}

export async function recordingSnapshot(){
  if(typeof indexedDB==="undefined")return undefined;
  const data=await synchronize(emptyRecording());
  return data.scripts.length||data.takes.length||data.deleted.length?data:undefined;
}
export async function applyRecording(data?:RecordingData){
  if(!data)return;
  await synchronize(validateRecording(data));
  window.dispatchEvent(new Event("bej-recording-synced"));
}

