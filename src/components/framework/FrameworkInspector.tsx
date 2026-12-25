import { fullBlocks, fullSlots } from "./english";
import { inspect, type Analysis } from "./inspection";
const status = {
  missing: "🔴 Ausente",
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
  const { groups, fromTree } = inspect(result);
  const blocks = fullBlocks(result.parts);
  const counts = { valid: 0, unknown: 0, error: 0, hint: 0, pending: 0 };
  for (const b of blocks) counts[b.status === "missing" ? "error" : b.status]++;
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
      {groups.map((group, i) => {
        const entries = blocks.filter((b) => group.parts.includes(b.source));
        if (!entries.length) return null;
        return (
          <div key={i} className="bej-clause">
            <strong>
              Oração {i + 1}
              {group.title && " · " + group.title}
              {group.tense && " · " + group.tense}
            </strong>
            <dl>
              {entries.map((p, n) => (
                <div key={n}>
                  <dt>{p.label}</dt>
                  <dd>
                    <span
                      title={status[p.status]}
                      aria-label={status[p.status]}
                    >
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
                  {fullSlots
                    .filter((s) => !entries.some((b) => b.label === s))
                    .map((s) => (
                      <code key={s}>{s} Ø</code>
                    ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
