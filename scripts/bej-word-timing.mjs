// Absolute source seconds. Offsets index the original text, including repeated words.
export function individualWords(cue) {
  if (cue.wordHighlight !== "proportional") return [];
  const {text, start, end} = cue;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return [];
  const words = [];
  let total = 0;
  for (const match of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’‑-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu)) {
    const word = match[0];
    total += word.match(/[\p{L}\p{N}]/gu).length;
    words.push({word, offset:match.index, cumulative:total});
  }
  let next = start;
  return words.map(({word, offset, cumulative}) => {
    const from = next;
    next = cumulative === total ? end : start + (end - start) * (cumulative / total);
    return {word, offset, start:from, end:next};
  });
}

export const defaultStyle = Object.freeze({
  kind:"marker", color:"#111111", background:"#ffdb36", opacity:100, scale:100, radius:0
});

export function validateStyle(s) {
  if (!s || !["marker","color","underline"].includes(s.kind) ||
      ![s.color,s.background].every(v=>typeof v==="string" && /^#[a-f0-9]{6}$/i.test(v)) ||
      ![[s.opacity,0,100],[s.scale,80,120],[s.radius,0,24]].every(([v,min,max])=>Number.isInteger(v)&&v>=min&&v<=max))
    throw Error("Estilo de destaque inválido");
  const {kind,color,background,opacity,scale,radius}=s;
  return {kind,color,background,opacity,scale,radius};
}

// Breaks are the zero-based indices of words that begin a new chunk.
// An empty list groups the whole caption. Missing breaks mean word-by-word.
export function highlightFields(cue) {
  const fields={};
  if(cue.highlightStyle!==undefined)fields.highlightStyle=validateStyle(cue.highlightStyle);
  if(cue.chunkBreaks!==undefined){
    const b=cue.chunkBreaks;
    if(!Array.isArray(b)||b.length>500||!b.every((v,i)=>Number.isInteger(v)&&v>0&&v<500&&(!i||b[i-1]<v)))
      throw Error("Divisões de chunks inválidas");
    fields.chunkBreaks=b;
  }
  return fields;
}

export function wordTimings(cue) {
  const words=individualWords(cue);
  if(!cue.chunkBreaks || !words.length)return words;
  const starts=new Set(cue.chunkBreaks);
  const groups=[];
  for(let i=0;i<words.length;i++){
    const w=words[i];
    if(!i||starts.has(i))groups.push({...w});
    else {
      const group=groups.at(-1);
      group.end=w.end;
      group.word=cue.text.slice(group.offset,w.offset+w.word.length);
    }
  }
  return groups;
}

// Both preview layouts reflow whitespace and may split long words across rows.
// Use UTF-16 offsets in the displayed text without whitespace for both layouts.
export function activeWordRange(cue, timings, time) {
  const active = timings?.find(t => t.start <= time && time < t.end);
  if (!active) return undefined;
  const length = text => (cue.uppercase ? text.toUpperCase() : text).replace(/\s/g, "").length;
  const from = length(cue.text.slice(0, active.offset));
  return {from, to:from + length(active.word)};
}

// Python indexes Unicode code points, unlike JavaScript's UTF-16 string offsets.
export function captionWordPlan(cues) {
  if (!cues.some(c => c.visible !== false && c.wordHighlight === "proportional")) return undefined;
  return cues.map(cue => {
    if (cue.visible === false || !cue.wordHighlight) return null;
    const length = text => Array.from((cue.uppercase ? text.toUpperCase() : text).replace(/\s/g, "")).length;
    return wordTimings(cue).map(({start,end,word,offset}) => {
      const from = length(cue.text.slice(0,offset));
      return {start,end,from,to:from+length(word),...(cue.highlightStyle?{style:validateStyle(cue.highlightStyle)}:{})};
    });
  });
}
