import type { MentalIntention } from "../../types/hashmap";

import type { inspectIntention } from "./intentionPattern";
import { describePart } from "./english";

const messages = {
  found: "✅ Padrão identificado",
  pending: "🔵 Padrão em construção",
  review: "🟡 Confira o padrão da intenção",
  unknown: "🟣 Forma verbal incerta",
  missing: "🟡 Padrão solicitado não identificado",
  unavailable: "Validação automática indisponível",
};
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
  intention,
  result: r,
  inspecting,
}: {
  intention: MentalIntention;
  result: ReturnType<typeof inspectIntention>;
  inspecting: boolean;
}) {
  const grammarIssue = r.relatedParts.some((p) => p.status === "error");
  return (
    <div className="bej-intention-pattern">
      <strong>🎯 Intention Pattern</strong> · {intention.intention}
      {r.pattern && (
        <div>
          <code>{r.pattern}</code>
        </div>
      )}
      <div role="status">
        {messages[r.state]}
        {r.note && <div>{r.note}</div>}
      </div>
      {r.matched && (
        <div>
          Trecho identificado · <mark>{r.matched}</mark>
        </div>
      )}
      {grammarIssue && (
        <small>Há uma correção gramatical no trecho identificado.</small>
      )}
      {r.state === "missing" && (
        <small>Uma formulação diferente pode expressar a mesma ideia.</small>
      )}
      {inspecting && (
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
      )}
    </div>
  );
}
