// Shared 1080 × 1920 ASS coordinates. Reserve padding for outlines and opaque boxes.
export function safeMargins(area){
  const {leftPercent=5,rightPercent=20,topPercent=10,bottomPercent=25}=area??{};
  const values=[leftPercent,rightPercent,topPercent,bottomPercent];
  if(values.some((v,i)=>!Number.isFinite(v)||v<(i===3?10:0)||v>[30,40,30,40][i]))
    throw Error("Margens de legenda inválidas.");
  return {leftPercent,rightPercent,topPercent,bottomPercent};
}

// Approximate bold Arial advances in ems with headroom for font substitution.
function advance(c){
  if("ilI.,'!:;| ".includes(c))return .32;
  if("frt()[]-".includes(c))return .42;
  if("mwMW@%".includes(c))return 1;
  if(/[a-z0-9à-ÿ]/.test(c))return .61;
  return /[A-Z]/.test(c)?.78:1.1;
}
function wrap(text,size,width,secondary){
  const rows=[];
  let parts=[],used=0;
  function flush(){
    if(parts.length)rows.push({parts,size,secondary});
    parts=[];used=0;
  }
  text.trim().split(/\s+/u).forEach((word,index)=>{
    const letters=Array.from(word);
    if(used+size*(advance(" ")+letters.reduce((n,c)=>n+advance(c),0))>width)flush();
    if(parts.length)used+=size*advance(" ");
    let fragment="";
    for(const c of letters){
      if(used+size*advance(c)>width){
        parts.push([index,fragment]);flush();fragment="";
      }
      fragment+=c;used+=size*advance(c);
    }
    if(fragment)parts.push([index,fragment]);
  });
  flush();
  return rows;
}
export function captionRows(cue,area){
  const m=safeMargins(area);
  const width=10.8*(100-m.leftPercent-m.rightPercent)-32;
  const x=Math.round(5.4*(100+m.leftPercent-m.rightPercent));
  const top=19.2*m.topPercent+16,bottom=19.2*(100-m.bottomPercent)-16;
  const gap=cue.reverseStyle?26:6;
  let rows,height;
  // Only shrink if the full stack cannot fit vertically.
  for(let scale=100;scale>=1;scale--){
    rows=[...wrap(cue.uppercase?cue.text.toUpperCase():cue.text,Math.ceil((cue.fontSize??52)*scale/100),width,false),
      ...wrap(cue.simultaneousText??"",Math.ceil(46*scale/100),width,true)];
    height=rows.reduce((h,row)=>h+row.size*1.12+gap,0)-gap;
    if(height<=bottom-top)break;
  }
  let y=cue.position==="top"?top:cue.position==="center"?(top+bottom-height)/2:bottom-height;
  return rows.map(row=>{
    const center=Math.round(y+row.size*.56);
    y+=row.size*1.12+gap;
    return {...row,x,y:center};
  });
}
