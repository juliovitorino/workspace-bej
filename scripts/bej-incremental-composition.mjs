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
 const parse=s=>{
  const match=/^(\d+):(\d+):(\d+)\.(\d+)$/.exec(s?.trim()??"");
  return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/100:NaN;
 };
 const styles=new Map(lines.filter(line=>/^Style:/.test(line)).map(line=>{
  const value=line.slice(6).trim();
  const comma=value.indexOf(",");
  return [value.slice(0,comma),value.slice(comma+1)];
 }));
 const events=lines.filter(line=>{
  if(!/^Dialogue:/.test(line))return false;
  const fields=line.split(",");
  return overlapsWindow(parse(fields[1]),parse(fields[2]),window);
 }).map(line=>{
  // Normalize style names to their effective definitions. Adding a question
  // elsewhere renumbers QuestionTitleN/QuestionBodyN but should not invalidate
  // unrelated segments.
  const fields=line.split(",");
  const style=fields[3];
  if(styles.has(style))fields[3]="style:"+styles.get(style);
  return fields.join(",");
 });
 const header=lines.filter(line=>!/^Dialogue:|^Style:/.test(line));
 return {header,events};
}
export function affectedItems(items,window,getStart=item=>item.startSeconds,getEnd=item=>item.endSeconds){
 return items.filter(item=>overlapsWindow(getStart(item),getEnd(item),window));
}
