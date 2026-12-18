import {openRecordingStore} from "./recordingStore";
import {recordingId,changedClocks,scriptFields} from "./recordingSync";
import {scriptContent, validScript, type Script, type ScriptContent} from "./scripts";

// Read the resulting list inside the same transaction and publish it only on commit.
async function transact(write?: (store:IDBObjectStore, done:()=>void)=>void): Promise<Script[]> {
  const db = await openRecordingStore("scripts");
  try {
    return await new Promise<Script[]>((resolve,reject)=>{
      const tx = db.transaction("scripts",write?"readwrite":"readonly");
      const store = tx.objectStore("scripts");
      let rows: Script[];
      tx.oncomplete = () => resolve(rows.sort((a,b)=>b.updated-a.updated || b.id-a.id));
      tx.onabort = () => reject(tx.error ?? Error("Este roteiro mudou em outra aba. Reabra a biblioteca antes de continuar."));
      const read = () => {
        const request=store.getAll();
        request.onsuccess=()=>{rows=request.result.filter((row:{deleted?:number})=>!row.deleted);};
      };
      if (write) write(store,read);
      else read();
    });
  } finally { db.close(); }
}

export const listScripts = () => transact();

export function addScripts(items: ScriptContent[]) {
  if (!items.length || !items.every(validScript)) throw Error("Há um roteiro inválido.");
  return transact((store,done)=>{
    const updated=Date.now();
    for (const item of items) store.add({...scriptContent(item),uid:recordingId(),created:updated,updated,clocks:Object.fromEntries(scriptFields.map(k=>[k,updated]))});
    done();
  });
}

export function changeScript(original:Script, value: ScriptContent | null) {
  if (value && !validScript(value)) throw Error("Confira o título, o texto e o ritmo de leitura.");
  return transact((store,done)=>{
    const check=store.get(original.id);
    check.onsuccess=()=>{
      if (check.result?.updated!==original.updated) return store.transaction.abort();
      const row=check.result;
      const uid=row.uid??recordingId();
      const updated=Math.max(Date.now(),row.updated+1);
      if(value){
        const next=scriptContent(value);
        const clocks=changedClocks(scriptContent(row),next,scriptFields,row.clocks,updated);
        if(row.referenceUuid!==next.referenceUuid)clocks.referenceId=updated;
        store.put({...next,id:row.id,uid,created:row.created??row.updated,updated,clocks});
      }else store.put({id:row.id,uid,deleted:updated});
      done();
    };
  });
}
