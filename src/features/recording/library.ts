import {validScript, type Script, type ScriptContent} from "./scripts";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open("bej-recording-studio",1);
    request.onupgradeneeded = () => request.result.createObjectStore("scripts",{keyPath:"id",autoIncrement:true});
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// Read the resulting list inside the same transaction and publish it only on commit.
async function transact(write?: (store:IDBObjectStore, done:()=>void)=>void): Promise<Script[]> {
  const db = await openDatabase();
  try {
    return await new Promise<Script[]>((resolve,reject)=>{
      const tx = db.transaction("scripts",write?"readwrite":"readonly");
      const store = tx.objectStore("scripts");
      let rows: Script[];
      tx.oncomplete = () => resolve(rows.sort((a,b)=>b.updated-a.updated || b.id-a.id));
      tx.onabort = () => reject(tx.error ?? Error("Este roteiro mudou em outra aba. Reabra a biblioteca antes de continuar."));
      const read = () => {
        const request=store.getAll();
        request.onsuccess=()=>{rows=request.result;};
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
    for (const {title,text,wpm} of items) store.add({title:title.trim(),text,wpm,updated});
    done();
  });
}

export function changeScript(original:Script, value: ScriptContent | null) {
  if (value && !validScript(value)) throw Error("Confira o título, o texto e o ritmo de leitura.");
  return transact((store,done)=>{
    const check=store.get(original.id);
    check.onsuccess=()=>{
      if (check.result?.updated!==original.updated) return store.transaction.abort();
      if (value) store.put({id:original.id,title:value.title.trim(),text:value.text,wpm:value.wpm,
        updated:Math.max(Date.now(),original.updated+1)});
      else store.delete(original.id);
      done();
    };
  });
}
