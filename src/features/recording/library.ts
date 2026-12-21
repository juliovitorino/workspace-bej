import {openRecordingStore} from "./recordingStore";
import {recordingId,changedClocks,scriptFields} from "./recordingSync";
import {smallTalkScript,originColors,family, numberVersions, defaultWpm, scriptContent, validScript, type Script, type ScriptContent} from "./scripts";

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
        request.onsuccess=()=>{rows=numberVersions(request.result.filter((row:{deleted?:number})=>!row.deleted));};
      };
      if (write) write(store,read);
      else read();
    });
  } finally { db.close(); }
}

export const listScripts = () => transact();

function insertScript(store:IDBObjectStore, item:ScriptContent, updated:number) {
  store.add({...scriptContent(item),uid:recordingId(),created:updated,updated,
    clocks:Object.fromEntries(scriptFields.map(k=>[k,updated]))});
}

export type SmallTalkRecording={referenceId:string;title:string;text:string};

export async function prepareSmallTalk(input:SmallTalkRecording,canUpgrade:(row:Script)=>boolean) {
  const answer=input.text.trim();
  const draft=scriptContent({...input,text:smallTalkScript(input.title,answer),wpm:defaultWpm,modulo_origem:"Small Talk",modulo_origem_cor:originColors["Small Talk"]});
  if (!draft.referenceId || !answer || !validScript(draft)) throw Error("Pergunta ou resposta inválida.");
  const sameQuestion=(row:Script)=>row.modulo_origem===draft.modulo_origem && row.referenceId===draft.referenceId &&
    row.title===draft.title;
  const same=(row:Script)=>sameQuestion(row) && row.text===draft.text;
  const rows=await transact((store,done)=>{
    const request=store.getAll();
    request.onsuccess=()=>{
      const current=numberVersions<Script>(request.result.filter(row=>!row.deleted));
      if (!current.some(same)) {
        // Only upgrade exact legacy templates without a linked recording.
        const legacy=current.find(row=>sameQuestion(row) &&
          (row.text===answer || row.text===draft.title+"\n\n"+answer) && canUpgrade(row) &&
          !row.manualRecordedOn && !row.manualRecordedAt && !row.manualEditedOn && !row.manualEditedAt &&
          !row.approvedAt && !row.youtubePublishedAt && !row.instagramPublishedAt && !row.tiktokPublishedAt);
        if (legacy) {
          const updated=Math.max(Date.now(),legacy.updated+1);
          const next={...legacy,text:draft.text};
          const clocks=changedClocks(scriptContent(legacy),scriptContent(next),scriptFields,legacy.clocks,updated);
          store.put({...next,updated,clocks});
          done();
          return;
        }
        const last=current.reduce((max,row)=>family(row)===family(draft)?Math.max(max,row.revision??1):max,0);
        const reserved=request.result.reduce((max,row)=>row.deleted && row.versionFamily===family(draft)
          ? Math.max(max,row.revision??0) : max,last);
        insertScript(store,{...draft,revision:reserved+1},Date.now());
      }
      done();
    };
  });
  return {rows,script:rows.find(same)};
}

export function addScripts(items: ScriptContent[]) {
  if (!items.length || !items.every(validScript)) throw Error("Há um roteiro inválido.");
  return transact((store,done)=>{
    const updated=Date.now();
    const request=store.getAll();
    request.onsuccess=()=>{
      const existing=numberVersions<Script>(request.result.filter(row=>!row.deleted));
      const incoming=items.map(item=>({...scriptContent(item),created:updated}));
      numberVersions([...existing,...incoming]);
      for (const item of incoming) insertScript(store,item,updated);
      done();
    };
  });
}

// Check and write in one transaction so simultaneous clicks in two tabs cannot duplicate the pill.
export async function saveYoutubePill(referenceId:string, intention:string, text:string, confirmed?:number) {
  const pill=scriptContent({modulo_origem:"Pílulas de Inglês",modulo_origem_cor:originColors["Pílulas de Inglês"],title:"Pílula de Inglês — "+intention.trim(),referenceId,text,wpm:defaultWpm});
  if (!pill.referenceId || !text.trim() || !validScript(pill)) throw Error("Pílula inválida.");
  let message="";
  let proposed:number|undefined;
  await transact((store,done)=>{
    const request=store.getAll();
    request.onsuccess=()=>{
      const matches=numberVersions<Script>(request.result.filter(row=>!row.deleted && family(row)===family(pill)));
      const last=matches.reduce((n,row)=>Math.max(n,row.revision??1),0);
      const reserved=request.result.reduce((n,row)=>row.deleted && row.versionFamily===family(pill)
        ? Math.max(n,row.revision??0) : n,0);
      const nextVersion=Math.max(last,reserved)+1;
      if ((!matches.length && confirmed===undefined) || confirmed===nextVersion) {
        insertScript(store,{...pill,revision:nextVersion},Date.now());
        message="Roteiro V"+nextVersion+" cadastrado na biblioteca.";
      } else if (matches.length===1 && !matches[0].text.trim() && confirmed===undefined) {
        const row=matches[0];
        const updated=Math.max(Date.now(),row.updated+1);
        const next=scriptContent({...row,text,referenceId:pill.referenceId,modulo_origem:pill.modulo_origem,modulo_origem_cor:row.modulo_origem_cor??pill.modulo_origem_cor});
        const clocks=changedClocks(scriptContent(row),next,scriptFields,row.clocks,updated);
        store.put({...row,...next,uid:row.uid??recordingId(),created:row.created??row.updated,updated,clocks});
        message="Roteiro adicionado à ideia já planejada.";
      } else proposed=nextVersion;
      done();
    };
  });
  if (proposed) return {proposed,message:""};
  window.dispatchEvent(new Event("bej-recording-synced"));
  return {message,proposed:undefined};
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
        const next=scriptContent({...value,revision:original.revision??row.revision});
        const clocks=changedClocks(scriptContent(row),next,scriptFields,row.clocks,updated);
        if(row.referenceUuid!==next.referenceUuid)clocks.referenceId=updated;
        store.put({...next,id:row.id,uid,created:row.created??row.updated,updated,clocks});
      }else store.put({id:row.id,uid,deleted:updated,versionFamily:family(original),revision:original.revision});
      done();
    };
  });
}
