import type {Milestones} from "./scriptWorkflow";
import {trackingRows,type HistoryState} from "./scriptTracking";

export function ScriptMilestoneTracking({marks,history}:{marks:Milestones;history:HistoryState}) {
  const rows=trackingRows(marks,history);
  return <ol className="rs-milestone-tracking" aria-label="Etapas de produção e publicação">
    {rows.map(({code,label,status,detail},index)=><li key={code} data-state={status}
      data-connected={status==="completed" && rows[index+1]?.status==="completed"}>
      <span className="rs-badge" data-code={code}>{code}</span>
      <div className="rs-tracking-detail">
        <strong>{label}</strong>
        <small>{detail}</small>
      </div>
      {status==="completed" && <svg className="rs-tracking-check" width="17" height="17" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Etapa concluída">
        <circle cx="12" cy="12" r="9"/>
        <path d="m8 12 2.6 2.6L16 9"/>
      </svg>}
    </li>)}
  </ol>;
}
