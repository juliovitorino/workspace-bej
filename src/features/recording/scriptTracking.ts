import {order, stages, type Milestones, type Stage} from "./scriptWorkflow.ts";

export type HistoryState = "ready" | "loading" | "unavailable";
const historyStages:readonly Stage[] = ["G","E","Y","I","T"];

// Use the same milestones as the collapsed card, including historical date-only
// records. A completed legacy stage may have no timestamp; never invent one.
export function trackingRows(marks:Milestones, history:HistoryState="ready") {
  return order.map(code=>{
    const completed=code in marks;
    const historyPending=!completed && history!=="ready" && historyStages.includes(code);
    const status=completed ? "completed" : historyPending ? "unknown" : "pending";
    const detail=completed ? marks[code] || "Data não registrada" :
      historyPending ? (history==="loading" ? "Carregando histórico…" : "Histórico indisponível") : "Pendente";
    return {code,label:stages[code],status,detail} as const;
  });
}
