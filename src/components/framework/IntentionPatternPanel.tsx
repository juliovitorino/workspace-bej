import type { inspectIntention } from "./intentionPattern";
import { describePart } from "./english";

const icons = {
  hit: "🟢",
  missing: "🔴",
  wrong: "🟡",
  pending: "🔵",
  unknown: "🟣",
};
const ruleLabel = {
  found: "Atendida",
  missing: "Não atendida",
  unavailable: "Indisponível",
  empty: "Sem texto",
};

export function IntentionPattern({
  result: r,
}: {
  result: ReturnType<typeof inspectIntention>;
}) {
  return (
    <div className="bej-clause">
      <div>
        <strong>Regra do catálogo</strong> · {ruleLabel[r.rule.status]}
      </div>
      {r.rule.matchedPattern && <code>{r.rule.matchedPattern}</code>}
      {r.complement && <div>Continuação · {r.complement}</div>}
      {r.required > 0 && (
        <>
          <div>
            Blocos identificados · {r.hits}/{r.required}
          </div>
          <dl>
            {r.rows.map((row, i) => (
              <div key={i}>
                <dt>{row.expected}</dt>
                <dd>
                  {icons[row.state]} {row.actual || "Ø"}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {r.relatedParts.length > 0 && (
        <div>
          Blocos gramaticais no trecho ·{" "}
          {r.relatedParts.map(describePart).join(" → ")}
        </div>
      )}
    </div>
  );
}
