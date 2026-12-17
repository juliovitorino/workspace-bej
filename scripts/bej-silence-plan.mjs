import {transition} from "./bej-transitions.mjs";
// Shared by the editor and the local renderer. All intervals use original media time.
export function validateSilenceReview(value){
  if(value===undefined)return;
  if(!value||typeof value.source!=="string"||!/^([a-f0-9]{64})$/.test(value.source)||
     !Array.isArray(value.decisions)||value.decisions.length>5000)throw Error("Revisão de silêncios inválida.");
  let last=0;
  const decisions=value.decisions.map((item,i)=>{
    const {start,end,action,from,to}=item??{};
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<last||end<=start||
       !["keep","remove","auto"].includes(action)||action==="auto"&&!item.transition||action==="remove"&&
       (!Number.isFinite(from)||!Number.isFinite(to)||from<start||to>end||to<=from))
      throw Error("Decisão de silêncio inválida no item "+(i+1)+".");
    last=end;
    if(action==="auto")return {start,end,action,transition:transition(item.transition)};
    return action==="keep"?{start,end,action}:{start,end,action,from,to,...(item.transition!==undefined?{transition:transition(item.transition)}:{})};
  });
  return decisions.length?{source:value.source,decisions}:undefined;
}

export function union(ranges,duration){
  const result=[];
  for(const range of ranges.slice().sort((a,b)=>a.start-b.start)){
    const start=Math.max(0,range.start),end=Math.min(duration,range.end);
    if(!(start<end))continue;
    const last=result[result.length-1];
    if(last&&last.end>=start)last.end=Math.max(last.end,end);
    else result.push({start,end});
  }
  return result;
}

function subtract(range,blocked){
  let cursor=range.start;
  const result=[];
  for(const b of blocked){
    if(b.start>=range.end)break;
    if(b.end<=cursor)continue;
    if(b.start>cursor)result.push({start:cursor,end:b.start});
    cursor=Math.max(cursor,b.end);
  }
  if(cursor<range.end)result.push({start:cursor,end:range.end});
  return result;
}

export function silencePlan(analysis,duration,settings,manual,protectedRanges,review,disabled=false){
  const blocked=union([...manual,...protectedRanges],duration);
  const pauses=union(analysis.intervals,duration);
  const decisions=review?.decisions??[];
  const byStart=new Map(decisions.map(d=>[d.start,d]));
  const matched=new Set();
  const rows=pauses.map(pause=>{
    const d=byStart.get(pause.start);
    const decision=review?.source===analysis.source&&d?.end===pause.end?d:undefined;
    if(decision)matched.add(decision);
    const requested=decision?.action==="remove"?{start:decision.from,end:decision.to}:
      {start:pause.start+settings.margin,end:pause.end-settings.margin};
    const parts=disabled||decision?.action==="keep"?[]:subtract(requested,blocked)
      .filter(r=>r.end-r.start+1e-9>=(decision?.action==="remove"?0.001:settings.minCut));
    return {pause,decision,parts};
  });
  return {rows,pending:decisions.filter(d=>!matched.has(d))};
}

// Preserve each editable mark in recording time. Merge only for playback or output.
export function validateFinalMarks(value,duration=Infinity){
  if(value===undefined)return;
  if(!value||typeof value.source!=="string"||!/^[a-f0-9]{64}$/.test(value.source)||
     !Array.isArray(value.intervals)||value.intervals.length>100)
    throw Error("Marcas de corte final inválidas (máximo de 100).");
  const intervals=value.intervals.map((item,i)=>{
    const {start,end}=item??{};
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>duration+.001)
      throw Error("Marca de corte final fora da gravação ou inválida na posição "+(i+1)+".");
    return {start,end,...(item.transition!==undefined?{transition:transition(item.transition)}:{})};
  });
  return intervals.length?{source:value.source,intervals}:undefined;
}

// The two boundaries collapse to the same instant for marks already removed.
export function projectFinalMarks(marks,removed,duration){
  const gaps=union(removed,duration);
  function elapsed(t){
    let skipped=0;
    for(const gap of gaps){
      if(t<=gap.start)break;
      if(t<gap.end)return gap.start-skipped;
      skipped+=gap.end-gap.start;
    }
    return t-skipped;
  }
  return union(marks.map(({start,end})=>({start:elapsed(start),end:elapsed(end)})),elapsed(duration));
}
