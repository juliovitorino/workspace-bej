export type ScriptContent = { title: string; text: string; wpm: number };
export type Script = ScriptContent & { id: number; updated: number };
export const defaultWpm = 130;

export function measure(text: string, wpm: number) {
  const words = text.match(/\S+/gu)?.length ?? 0;
  const seconds = Math.ceil(words * 60 / wpm);
  return {words, characters: Array.from(text).length,
    duration: [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
      .map(n => String(n).padStart(2,"0")).join(":")};
}

export function searchable(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function validScript(value: unknown): value is ScriptContent {
  const item = value as Partial<ScriptContent> | null;
  return !!item && typeof item.title === "string" && !!item.title.trim() &&
    typeof item.text === "string" && !!item.text.trim() &&
    typeof item.wpm === "number" && Number.isInteger(item.wpm) && item.wpm >= 30 && item.wpm <= 400;
}

export function serialize(items: ScriptContent[]) {
  return JSON.stringify({format:"bej-recording", version:1,
    scripts:items.map(({title,text,wpm})=>({title,text,wpm}))}, null, 2);
}

export function parseScripts(name:string, contents:string): ScriptContent[] {
  const raw = contents.replace(/^\uFEFF/, "");
  if (/\.txt$/i.test(name) && raw.trim()) {
    return [{title:name.slice(0,-4).trim() || "Roteiro", text:raw, wpm:defaultWpm}];
  }
  if (/\.json$/i.test(name)) {
    let data;
    try { data = JSON.parse(raw); } catch { throw Error("O arquivo JSON está incompleto ou inválido."); }
    if (data?.format==="bej-recording" && data.version===1 && Array.isArray(data.scripts) &&
        data.scripts.length && data.scripts.every(validScript)) {
      return data.scripts.map(({title,text,wpm}:ScriptContent)=>({title:title.trim(),text,wpm}));
    }
  }
  throw Error("Escolha um TXT com texto ou um JSON exportado pelo Recording Studio.");
}
