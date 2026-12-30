import { manualDate, type Script, type ScriptContent } from "./scripts.ts";

type Takes = ReadonlyArray<{
  started: number;
  editedAt?: number;
  dates?: Partial<Record<"youtube" | "instagram" | "tiktok", string>>;
}>;

export const stages = {C:"Cadastrado", R:"Roteiro revisado", P:"Programado no calendário", G:"Gravado", E:"Editado", A:"Aprovado para upload", Y:"YouTube", I:"Instagram", T:"TikTok", F:"Facebook"};
export type Stage = keyof typeof stages;
export const order = Object.keys(stages) as Stage[];
export type Milestones = Partial<Record<Stage,string>>;
export const publicationStages = ["Y","I","T","F"] as const;

const manualMilestoneFields = {
  R:"reviewedAt", G:"manualRecordedAt", E:"manualEditedAt", A:"approvedAt",
  Y:"youtubePublishedAt", I:"instagramPublishedAt", T:"tiktokPublishedAt", F:"facebookPublishedAt"
} as const;
export type ManualStage = keyof typeof manualMilestoneFields;
export function isManualStage(code:string):code is ManualStage {
  return Object.hasOwn(manualMilestoneFields,code);
}
export function manualMilestonePatch(code:ManualStage,now:number):Partial<Pick<ScriptContent,typeof manualMilestoneFields[ManualStage]>> {
  return {[manualMilestoneFields[code]]:now};
}
export function hasPublication(marks:Milestones) {
  return publicationStages.some(code=>code in marks);
}

export function linkedMilestones(item:Script, linked:Takes, today:string) {
  const date = (time?:number)=>time!==undefined ? new Date(time).toLocaleString("pt-BR") : "";
  const result:Milestones = {C:date(item.created)};
  if (item.text.trim() && item.reviewedAt!==null)
    result.R = item.reviewedAt!==undefined ? date(item.reviewedAt) :
      item.clocks?.text ? "Texto atualizado em "+date(item.clocks.text) : "";
  if (item.scheduled) result.P = item.scheduled.split("-").reverse().join("/");
  if (item.manualRecordedOn) result.G = manualDate(item.manualRecordedOn);
  if (item.manualEditedOn) result.E = manualDate(item.manualEditedOn);
  if (item.manualRecordedAt!==undefined) result.G = date(item.manualRecordedAt);
  if (item.manualEditedAt!==undefined) result.E = date(item.manualEditedAt);
  if (item.approvedAt!==undefined) result.A = date(item.approvedAt);
  if (item.youtubePublishedAt!==undefined) result.Y = date(item.youtubePublishedAt);
  if (item.instagramPublishedAt!==undefined) result.I = date(item.instagramPublishedAt);
  if (item.tiktokPublishedAt!==undefined) result.T = date(item.tiktokPublishedAt);
  if (item.facebookPublishedAt!==undefined) result.F = date(item.facebookPublishedAt);
  if (!linked.length) return result;
  if (item.manualRecordedAt===undefined) result.G = date(linked[0].started);
  const edited = linked.reduce((last,take)=>Math.max(last,take.editedAt??0),0);
  if (edited && item.manualEditedAt===undefined) result.E = date(edited);
  for (const [key,network] of [["Y","youtube"],["I","instagram"],["T","tiktok"]] as const) {
    let latest = "";
    for (const take of linked) {
      const value = take.dates?.[network];
      if (value && value<=today && value>latest) latest = value;
    }
    if (latest && !result[key]) result[key] = latest.split("-").reverse().join("/");
  }
  return result;
}


// Validate the production workflow before accepting a manual milestone.
// Existing historical records are never rewritten by this check.
export function missingPrerequisite(code:ManualStage|"P",item:Script,linked:Takes):string|undefined {
  if (!item.text.trim()) return "R — Roteiro (preencha o texto)";
  if (code==="R") return;
  if (item.reviewedAt===null) return "R — Roteiro revisado (selecione a pílula no calendário e pressione R)";
  if (code==="P") return;
  if (!item.scheduled) return "P — Programado no calendário (defina a previsão de publicação)";
  if (code==="G") return;
  const recorded=!!(item.manualRecordedAt!==undefined || item.manualRecordedOn || linked.some(t=>t.started));
  if (!recorded) return "G — Gravado";
  if (code==="E") return;
  const edited=!!(item.manualEditedAt!==undefined || item.manualEditedOn || linked.some(t=>t.editedAt!==undefined));
  if (!edited) return "E — Editado";
  if (code==="A") return;
  if (item.approvedAt===undefined) return "A — Aprovado para upload";
}

export function editConflict(original: Script | undefined, draft: ScriptContent, linked: Takes, today: string) {
  const changed = draft.scheduled !== original?.scheduled;
  if (changed && draft.scheduled && draft.reviewedAt===null)
    return "Registre a revisão com R no calendário antes de programar a publicação.";
  if (changed && draft.scheduled && draft.scheduled < today)
    return "Escolha hoje ou uma data futura para a publicação.";
  if (draft.scheduled && !draft.text.trim() && (changed || original?.text.trim()))
    return "Conclua R — Roteiro antes de programar a publicação.";
  if (!original) return;
  const marks = linkedMilestones(original, linked, today);
  const published = hasPublication(marks);
  const produced = published || "G" in marks || "E" in marks || "A" in marks;
  if (original.text.trim() && !draft.text.trim() && produced)
    return "Não é possível remover o texto de um roteiro já produzido.";
  if (original.scheduled && !draft.scheduled && produced)
    return "Não é possível remover a programação após a gravação.";
  if (changed && original.scheduled && published)
    return "Não é possível reagendar um roteiro já publicado.";
  if (published && original.approvedAt !== undefined && draft.approvedAt === undefined)
    return "Não é possível remover a aprovação após a publicação.";
}

export function matchesStages(marks: Milestones, selected: readonly Stage[], inclusive=true) {
  // A badge may have no timestamp, particularly on imported scripts.
  return inclusive
    ? selected.every(code => code in marks)
    : order.every(code => selected.includes(code) === (code in marks));
}
