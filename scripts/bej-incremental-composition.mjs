// Incremental composition planner. Boundaries are aligned to integer seconds so
// constant-frame-rate segments can be stream-copied without re-encoding joins.
export function compositionWindows(duration,seconds=30){
 if(!Number.isFinite(duration)||duration<=0)throw Error("Duração inválida.");
 const size=Math.max(10,Math.min(120,Math.round(seconds)));
 const result=[];
 for(let start=0;start<duration-.001;start+=size){
  result.push({index:result.length,start,end:Math.min(duration,start+size)});
 }
 return result;
}
export function overlapsWindow(start,end,window){
 return Number.isFinite(start)&&Number.isFinite(end)&&start<window.end&&end>window.start;
}
export function assWindowSignature(ass,window){
 const lines=ass.split(/\r?\n/);
 const header=lines.filter(line=>!/^Dialogue:/.test(line));
 const events=lines.filter(line=>{
  if(!/^Dialogue:/.test(line))return false;
  const fields=line.split(",");
  const parse=s=>{
   const match=/^(\d+):(\d+):(\d+)\.(\d+)$/.exec(s?.trim()??"");
   return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/100:NaN;
  };
  return overlapsWindow(parse(fields[1]),parse(fields[2]),window);
 });
 return {header,events};
}
export function affectedItems(items,window,getStart=item=>item.startSeconds,getEnd=item=>item.endSeconds){
 return items.filter(item=>overlapsWindow(getStart(item),getEnd(item),window));
}
