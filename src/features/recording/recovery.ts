import type {TakeInfo} from "./TakeHistory";

export type Copy={info:TakeInfo;type:string;count:number;bytes:number;updated:number;complete:boolean};
const reserve=32*1024*1024;
export function sizeLabel(bytes:number){
  return (bytes/1048576).toLocaleString("pt-BR",{maximumFractionDigits:1})+" MB";
}
export async function available(){
  try{
    const estimate=await navigator.storage?.estimate?.();
    if(estimate?.quota!==undefined&&estimate.usage!==undefined)
      return Math.max(0,estimate.quota-estimate.usage);
  }catch{ /* Some browsers only enforce quota when writing. */ }
  return undefined;
}

// Video bytes live outside the databases used for backup and synchronization.
async function transaction<T>(write:boolean,run:(copies:IDBObjectStore,parts:IDBObjectStore,done:(value:T)=>void)=>void){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open("bej-recording-recovery",1);
    req.onupgradeneeded=()=>{
      req.result.createObjectStore("copies");
      req.result.createObjectStore("parts");
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(["copies","parts"],write?"readwrite":"readonly");
      let result:T;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error??Error("Cópia temporária indisponível."));
      run(tx.objectStore("copies"),tx.objectStore("parts"),value=>{result=value;});
    });
  }finally{db.close();}
}

export function listCopies(){
  return transaction<Copy[]>(false,(copies,_,done)=>{
    const req=copies.getAll();
    req.onsuccess=()=>done(req.result.sort((a:Copy,b:Copy)=>b.updated-a.updated));
  });
}
const range=(id:string)=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
export function readCopy(copy:Copy){
  return transaction<Blob>(false,(_,parts,done)=>{
    const req=parts.getAll(IDBKeyRange.bound([copy.info.id,0],[copy.info.id,copy.count-1]));
    req.onsuccess=()=>{
      const blob=new Blob(req.result,{type:copy.type});
      if(req.result.length!==copy.count||blob.size!==copy.bytes)return parts.transaction.abort();
      done(blob);
    };
  });
}
export function removeCopy(copy:Copy){
  return transaction<void>(true,(copies,parts,done)=>{
    const id=copy.info.id;
    const req=copies.get(id);
    req.onsuccess=()=>{
      if(req.result&&req.result.count!==copy.count)return copies.transaction.abort();
      copies.delete(id);parts.delete(range(id));done();
    };
  });
}

// Serialize writes. A failed chunk leaves the previously committed prefix intact.
export function recoveryWriter(infoFor:(type:string)=>TakeInfo,notify:(message:string)=>void){
  let chain=Promise.resolve();
  let copy:Copy|undefined;
  let failed=false;
  let remaining:number|undefined;
  const fail=()=>{
    failed=true;
    notify("Cópia temporária incompleta. Ao parar, baixe o vídeo antes de sair.");
  };
  function append(chunk:Blob){
    if(failed)return;
    chain=chain.then(async()=>{
      if(failed)return;
      if(!copy){
        remaining=await available();
        copy={info:infoFor(chunk.type),type:chunk.type,count:0,bytes:0,updated:Date.now(),complete:false};
      }
      if(remaining!==undefined){
        remaining-=chunk.size;
        if(remaining<reserve)throw Error("Pouco espaço");
      }
      const previous=copy;
      const next={...previous,count:previous.count+1,bytes:previous.bytes+chunk.size,updated:Date.now()};
      const bytes=await chunk.arrayBuffer();
      await transaction<void>(true,(copies,parts,done)=>{
        const id=previous.info.id;
        const req=copies.get(id);
        req.onsuccess=()=>{
          if((req.result?.count??0)!==previous.count)return copies.transaction.abort();
          parts.add(bytes,[id,previous.count]);copies.put(next,id);done();
        };
      });
      copy=next;
      notify("Cópia local · "+sizeLabel(next.bytes));
    }).catch(fail);
  }
  async function finish(interrupted:boolean){
    await chain;
    if(failed||!copy)return;
    const last=copy;
    if(!interrupted){
      try{
        await transaction<void>(true,(copies,_,done)=>{
          const req=copies.get(last.info.id);
          req.onsuccess=()=>{
            if(req.result?.count!==last.count)return copies.transaction.abort();
            copies.put({...last,complete:true},last.info.id);done();
          };
        });
      }catch{fail();return;}
    }
    notify(interrupted?"Cópia parcial em Gravações temporárias.":"Cópia salva em Gravações temporárias.");
  }
  return {append,finish};
}
