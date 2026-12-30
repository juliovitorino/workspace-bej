// reviewedAt: null requires explicit review, undefined preserves the legacy text-based milestone.
export type ScriptContent = { reviewedAt?:number|null; modulo_origem?:string; modulo_origem_cor?:string; revision?: number; scheduled?: string; manualRecordedOn?: string; manualEditedOn?: string; manualRecordedAt?: number; manualEditedAt?: number; approvedAt?: number; youtubePublishedAt?: number; instagramPublishedAt?: number; tiktokPublishedAt?: number; facebookPublishedAt?: number; title: string; text: string; wpm: number; referenceId?: string; referenceUuid?: string };
export type Script = ScriptContent & { id: number; uid?:string; created?: number; clocks?: Partial<Record<"text", number>>; updated: number };
export const originColors:Readonly<Record<string,string>>={
  "Small Talk":"#3B82F6", "Pílulas de Inglês":"#22C55E", "Would You Rather":"#A855F7",
  "Interpretação":"#F97316", "Frases do Dia a Dia":"#EF4444", "Manual":"#94A3B8"
};
export const unknownOrigin="Não informado";
export function originColor(item:ScriptContent) {
  return item.modulo_origem_cor ?? (item.modulo_origem && Object.hasOwn(originColors,item.modulo_origem)
    ? originColors[item.modulo_origem] : originColors.Manual);
}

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

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// A Short carries its UUID after the slug. Independent videos put it before the slug.
export function referenceFrom(value: string): string | undefined {
  const id=value.trim().toLowerCase();
  if (uuidPattern.test(id)) return id;
  if (!/^[a-z0-9_-]+$/.test(id)) return;
  const candidates=id.match(/(?:^|-)[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?=-|$)/g);
  if (candidates?.length!==1) return;
  const uuid=candidates[0].slice(-36);
  if (id.endsWith("-"+uuid) || id.startsWith("video-"+uuid+"-")) return uuid;
}

export function scriptContent({reviewedAt,modulo_origem,modulo_origem_cor,title,text,wpm,revision,scheduled,manualRecordedOn,manualEditedOn,manualRecordedAt,manualEditedAt,approvedAt,youtubePublishedAt,instagramPublishedAt,tiktokPublishedAt,facebookPublishedAt,referenceId,referenceUuid}:ScriptContent):ScriptContent {
  const id=referenceId?.trim();
  const uuid=id ? referenceFrom(id) : referenceUuid?.toLowerCase();
  return {...(modulo_origem?{modulo_origem}:{}),...(modulo_origem_cor?{modulo_origem_cor}:{}),
    title:title.trim(),text,wpm,...(reviewedAt!==undefined?{reviewedAt}:{}),...(revision?{revision}:{}),...(scheduled?{scheduled}:{}),
    ...(manualRecordedOn?{manualRecordedOn}:{}),...(manualEditedOn?{manualEditedOn}:{}),...(manualRecordedAt!==undefined?{manualRecordedAt}:{}),...(manualEditedAt!==undefined?{manualEditedAt}:{}),...(approvedAt!==undefined?{approvedAt}:{}),...(youtubePublishedAt!==undefined?{youtubePublishedAt}:{}),...(instagramPublishedAt!==undefined?{instagramPublishedAt}:{}),...(tiktokPublishedAt!==undefined?{tiktokPublishedAt}:{}),...(facebookPublishedAt!==undefined?{facebookPublishedAt}:{}),
    ...(id?{referenceId:id}:{}),...(uuid?{referenceUuid:uuid}:{})};
}

export function validScript(value: unknown): value is ScriptContent {
  const item = value as Partial<ScriptContent> | null;
  return !!item &&
    (item.modulo_origem===undefined || (typeof item.modulo_origem==="string" && !!item.modulo_origem.trim())) &&
    (item.modulo_origem_cor===undefined || (typeof item.modulo_origem_cor==="string" && /^#[0-9a-f]{6}$/i.test(item.modulo_origem_cor))) && (item.revision===undefined || (Number.isSafeInteger(item.revision) && item.revision>0)) && typeof item.title === "string" && !!item.title.trim() &&
    typeof item.text === "string" && (item.text==="" || !!item.text.trim()) &&
    [item.scheduled,item.manualRecordedOn,item.manualEditedOn].every(day=>day===undefined ||
      (typeof day==="string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
        new Date(day).toISOString().slice(0,10)===day)) &&
    [item.reviewedAt??undefined,item.manualRecordedAt,item.manualEditedAt,item.approvedAt,item.youtubePublishedAt,item.instagramPublishedAt,item.tiktokPublishedAt,item.facebookPublishedAt].every(value=>value===undefined || (typeof value==="number" && Number.isSafeInteger(value) && value>=0 && value<=8640000000000000)) &&
    (item.referenceUuid===undefined || (typeof item.referenceUuid==="string" && uuidPattern.test(item.referenceUuid))) &&
    (item.referenceId===undefined || (typeof item.referenceId==="string" &&
      !!item.referenceId.trim() && (item.referenceUuid===undefined ||
      referenceFrom(item.referenceId)===item.referenceUuid?.toLowerCase()))) &&
    typeof item.wpm === "number" && Number.isInteger(item.wpm) && item.wpm >= 30 && item.wpm <= 400;
}

export function serialize(items: ScriptContent[]) {
  return JSON.stringify({format:"bej-recording", version:1,
    scripts:items.map(scriptContent)}, null, 2);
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
      return data.scripts.map(scriptContent);
    }
  }
  throw Error("Escolha um TXT com texto ou um JSON exportado pelo Recording Studio.");
}


export function manualDate(day?:string) {
  return day ? day.split("-").reverse().join("/")+" (manual)" : "Sem registro";
}

export function family(item:Pick<ScriptContent,"referenceId"|"referenceUuid">) {
  const id=item.referenceId?.trim().toLowerCase();
  return item.referenceUuid?.toLowerCase() || (id && (referenceFrom(id) || id));
}

// On a sync collision keep both UIDs. Reserve existing numbers before assigning new ones.
export function numberVersions<T extends ScriptContent & {uid?:string;created?:number}>(items:T[]) {
  const groups=new Map<string,T[]>();
  for (const item of items) {
    const key=family(item);
    if (!key) continue;
    const group=groups.get(key)??[];
    group.push(item);
    groups.set(key,group);
  }
  for (const group of groups.values()) {
    const used=new Set<number>();
    let last=group.reduce((n,row)=>Math.max(n,row.revision??1),1);
    group.sort((a,b)=>(a.created??0)-(b.created??0) || ((a.uid??"")<(b.uid??"")?-1:(a.uid??"")>(b.uid??"")?1:0));
    for (const row of group) {
      const n=row.revision??1;
      row.revision=used.has(n)?++last:n;
      used.add(row.revision);
    }
  }
  return items;
}

const socialClosing=[
  "E me acompanhe também no YouTube, Instagram e TikTok, no arroba Brazilian English Journey.",
  "Se você gostou desse conteúdo, deixa aquele like e vamos evoluir juntos no inglês!"
];

export function isPracticeShort(origin?:string) {
  return origin==="Small Talk" || origin==="Would You Rather";
}

export function smallTalkScript(question:string,answer:string) {
  const title=question.trim();
  return [
    title,
    answer.trim(),
    "E aí, agora é sua vez de responder esse Small Talk!",
    title,
    "Deixe sua resposta em inglês aqui nos comentários!",
    ...socialClosing
  ].join("\n\n");
}

export type PracticeRecording={referenceId:string;title:string;text:string;option?:"A"|"B";language?:string};

export function practiceScript(input:PracticeRecording):ScriptContent {
  const question=input.title.trim();
  const answer=input.text.trim();
  const origin=input.option?"Would You Rather":"Small Talk";
  const language=input.language??"en-US";
  const target=({"en-US":"inglês","es-ES":"espanhol","fr-FR":"francês","pt-BR":"português"} as Record<string,string>)[language];
  const text=input.option ? [
    question,
    answer,
    "E aí, agora é sua vez de jogar o Would You Rather Game!",
    question,
    "Qual opção você escolheria? A ou B?",
    "Deixe sua resposta em "+target+" aqui nos comentários e me diga o porquê!",
    ...socialClosing
  ].join("\n\n") : smallTalkScript(question,answer);
  if(!question || !answer || !input.referenceId.trim())throw Error("Pergunta ou resposta inválida.");
  return scriptContent({
    title:input.option ? question+" — Opção "+input.option : question,
    referenceId:input.option ? input.referenceId+"-"+input.option : input.referenceId,
    text,wpm:defaultWpm,modulo_origem:origin,modulo_origem_cor:originColors[origin]
  });
}
