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
