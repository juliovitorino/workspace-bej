import { describePart } from "./english";
import { inspect, unusedSlots, type Analysis } from "./inspection";
const status = {
  valid: "🟢 Reconhecido",
  unknown: "🟣 Desconhecido",
  pending: "🔵 Em construção",
  hint: "🟡 Sugestão",
  error: "🔴 Inconsistência",
};

export function FrameworkInspector({
  result,
  complete,
}: {
  result: Analysis;
  complete: boolean;
}) {
  const { groups, counts, fromTree } = inspect(result);
  return (
    <div className="bej-inspection">
      <strong>Framework Inspector</strong>
      <div>
        {result.attempts.join(" → ")} · {result.framework} utilizado
      </div>
      <small>
        {groups.length} {groups.length === 1 ? "oração" : "orações"} ·{" "}
        {fromTree ? "Árvore sintática" : "Agrupamento estimado pelos blocos"}
      </small>
      <div className="bej-counts">
        <span>Reconhecidos {counts.valid}</span>
        <span>Desconhecidos {counts.unknown}</span>
        <span>Inconsistências {counts.error}</span>
        {counts.hint > 0 && <span>Sugestões {counts.hint}</span>}
        {counts.pending > 0 && <span>Em construção {counts.pending}</span>}
      </div>
      {groups.map((group, i) => (
        <div key={i} className="bej-clause">
          <strong>
            Oração {i + 1}
            {group.title && " · " + group.title}
            {group.tense && " · " + group.tense}
          </strong>
          <dl>
            {group.parts.map((p, n) => (
              <div key={n}>
                <dt>{p.slot ?? describePart(p)}</dt>
                <dd>
                  <span title={status[p.status]} aria-label={status[p.status]}>
                    {status[p.status].split(" ")[0]}
                  </span>{" "}
                  {p.text}
                </dd>
              </div>
            ))}
          </dl>
          {complete && (
            <div className="bej-empty">
              <small>Ø · Blocos sem identificação nesta oração</small>
              <div>
                {unusedSlots(group.parts, result.framework).map((s) => (
                  <code key={s}>{s} Ø</code>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
