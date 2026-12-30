import {numberVersions,scriptContent,validScript,type ScriptContent} from "./scripts.ts";

// crypto.randomUUID is unavailable on some LAN origins.
export function recordingId(){
  if(typeof crypto.randomUUID==="function")return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,n=>n.toString(16).padStart(2,"0")).join("");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}

export type Clocks=Record<string,number>;
export const dateFields=["scheduled","youtube","instagram","tiktok"] as const;
export const scriptFields=["reviewedAt","modulo_origem","modulo_origem_cor","title","text","wpm","scheduled","referenceId","manualRecordedOn","manualEditedOn","manualRecordedAt","manualEditedAt","approvedAt","youtubePublishedAt","instagramPublishedAt","tiktokPublishedAt","facebookPublishedAt"] as const;
type Identity={uid:string;clocks:Clocks};
export type SyncScript=Identity & ScriptContent & {created:number;updated:number};
type Tombstone={uid:string;deleted:number;versionFamily?:string;revision?:number};
export type SyncTake=Identity & {started:number;title:string;name:string;scriptUid?:string;referenceId?:string;
  editedAt?:number;dates:Partial<Record<typeof dateFields[number],string>>};
export type RecordingData={version:1;scripts:SyncScript[];takes:SyncTake[];deleted:Tombstone[]};
export const emptyRecording=():RecordingData=>({version:1,scripts:[],takes:[],deleted:[]});

export function changedClocks<T extends object>(before:T,after:T,keys:readonly (keyof T & string)[],old:Clocks={},now=Date.now()){
  const clocks={...old};
  for(const k of keys)if(before[k]!==after[k])clocks[k]=Math.max(now,(old[k]??0)+1);
  return clocks;
}

function invalid():never{throw Error("Dados inválidos do BEJ Recording Studio.");}
function uuid(s:unknown):s is string{return typeof s==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s);}
function time(n:unknown):n is number{return typeof n==="number"&&Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;}
function clocks(raw:Clocks,fields:readonly string[]){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))invalid();
  const result:Clocks={};
  for(const key of fields)if(raw[key]!==undefined){
    if(!time(raw[key]))invalid();
    result[key]=raw[key];
  }
  return result;
}
export function validateRecording(raw:unknown):RecordingData{
  const data=raw as RecordingData;
  if(!data||data.version!==1||![data.scripts,data.takes,data.deleted].every(Array.isArray))invalid();
  const ids=new Set<string>();
  for(const row of [...data.scripts,...data.takes,...data.deleted]){
    if(!row||!uuid(row.uid)||ids.has(row.uid))invalid();
    ids.add(row.uid);
  }
  const scripts=data.scripts.map(s=>{
    if(!validScript(s)||!time(s.created)||!time(s.updated)||s.created>s.updated)invalid();
    return {...scriptContent(s),uid:s.uid,created:s.created,updated:s.updated,clocks:clocks(s.clocks,scriptFields)};
  });
  const deleted=data.deleted.map(d=>{
    if(!time(d.deleted))invalid();
    if (d.versionFamily!==undefined && typeof d.versionFamily!=="string") invalid();
    if (d.revision!==undefined && (!Number.isSafeInteger(d.revision)||d.revision<1)) invalid();
    return {uid:d.uid,deleted:d.deleted,...(d.versionFamily && d.revision?{versionFamily:d.versionFamily,revision:d.revision}:{})};
  });
  const takes=data.takes.map(t=>{
    if(!time(t.started)||typeof t.title!=="string"||typeof t.name!=="string"||
      (t.scriptUid!==undefined&&!uuid(t.scriptUid))||(t.editedAt!==undefined&&!time(t.editedAt))||
      (t.referenceId!==undefined&&(typeof t.referenceId!=="string"||!t.referenceId.trim()))||
      !t.dates||typeof t.dates!=="object"||Array.isArray(t.dates))invalid();
    const dates:SyncTake["dates"]={};
    for(const k of dateFields){
      const value=t.dates[k];
      if(value===undefined)continue;
      if(value!==""&&!validScript({title:"x",text:"x",wpm:130,scheduled:value}))invalid();
      dates[k]=value;
    }
    return {uid:t.uid,started:t.started,title:t.title,name:t.name,scriptUid:t.scriptUid,referenceId:t.referenceId,
      editedAt:t.editedAt,dates,clocks:clocks(t.clocks,dateFields)};
  });
  return {version:1,scripts,takes,deleted};
}

// Equal timestamps converge even when devices read Drive files in opposite orders.
function pick<T>(a:T,b:T,ta:number,tb:number){
  return tb>ta||(ta===tb&&(JSON.stringify(b)??"")>(JSON.stringify(a)??""))?b:a;
}
function mergeScript(a:SyncScript,b:SyncScript):SyncScript{
  const value:ScriptContent={title:a.title,text:a.text,wpm:a.wpm,revision:Math.max(a.revision??0,b.revision??0)||undefined};
  const clocks:Clocks={};
  for(const key of scriptFields){
    const x=a.clocks[key]??a.created,y=b.clocks[key]??b.created;
    const get=(s:SyncScript)=>key==="referenceId"?s.referenceId??s.referenceUuid:s[key];
    Object.assign(value,{[key]:pick(get(a),get(b),x,y)});
    clocks[key]=Math.max(x,y);
  }
  return {...scriptContent(value),uid:a.uid,created:Math.min(a.created,b.created),updated:Math.max(a.updated,b.updated),clocks};
}
function mergeTake(a:SyncTake,b:SyncTake):SyncTake{
  const dates:SyncTake["dates"]={},clocks:Clocks={};
  for(const key of dateFields){
    const x=a.clocks[key]??0,y=b.clocks[key]??0;
    const date=pick(a.dates[key],b.dates[key],x,y);
    if(date!==undefined)dates[key]=date;
    if(x||y)clocks[key]=Math.max(x,y);
  }
  return {...a,dates,clocks,editedAt:Math.max(a.editedAt??0,b.editedAt??0)||undefined,
    scriptUid:pick(a.scriptUid,b.scriptUid,0,0),referenceId:pick(a.referenceId,b.referenceId,0,0)};
}
export function mergeRecording(local:RecordingData,remote:RecordingData):RecordingData{
  const left=validateRecording(local),right=validateRecording(remote);
  function union<T extends {uid:string}>(rows:T[],combine:(a:T,b:T)=>T){
    const map=new Map<string,T>();
    for(const row of rows){
      const old=map.get(row.uid);
      map.set(row.uid,old?combine(old,row):row);
    }
    return [...map.values()].sort((a,b)=>a.uid.localeCompare(b.uid));
  }
  // Deletions win over stale device snapshots. Reserve retired version numbers without retaining the script text.
  const deleted=union([...left.deleted,...right.deleted],(a,b)=>a.deleted>b.deleted?a:b);
  const removed=new Set(deleted.map(d=>d.uid));
  const scripts=union([...left.scripts,...right.scripts],mergeScript).filter(s=>!removed.has(s.uid));
  return validateRecording({version:1,scripts:numberVersions(scripts),deleted,takes:union([...left.takes,...right.takes],mergeTake)});
}
