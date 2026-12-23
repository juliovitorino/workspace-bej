// Absolute source seconds. Offsets index the original text, including repeated words.
export function wordTimings(cue) {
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
      return {start,end,from,to:from+length(word)};
    });
  });
}
