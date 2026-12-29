import { inspectIntention } from "./intentionPattern";
import type { MentalIntention } from "../../types/hashmap";
import type { IntentionValidationResult } from "../../services/intentionValidator";
import { IntentionPattern } from "./IntentionPatternPanel";
import { FrameworkInspector } from "./FrameworkInspector";
import { memo, useEffect, useState, useMemo } from "react";
import { analyzeEnglish, fullBlocks, type FrameworkMode } from "./english";
import { groupPhrasalVerbs } from "./phrasalVerbs";
import "./framework.css";

const marks = {
  missing: "🔴",
  valid: "🟢",
  error: "🔴",
  pending: "🔵",
  unknown: "🟣",
  hint: "🟡",
};
const labels = {
  missing: "Bloco necessário ausente",
  valid: "Reconhecido",
  error: "Revisar",
  pending: "Em construção",
  unknown: "Classificação incerta",
  hint: "Sugestão",
};
type Props = {
  text: string;
  framework: FrameworkMode;
  authorMode?: boolean;
  intention?: MentalIntention;
  catalog?: readonly MentalIntention[];
  validation?: IntentionValidationResult;
};

function usePreference(name: string) {
  const key = "bej.framework.inspector." + name;
  const [value, set] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  return [
    value,
    (next: boolean) => {
      set(next);
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* Storage unavailable */
      }
    },
  ] as const;
}
export const FrameworkAnalysis = memo(function FrameworkAnalysis({
  text,
  framework,
  authorMode = false,
  intention,
  catalog,
  validation,
}: Props) {
  const [visible, setVisible] = usePreference("visible");
  const [complete, setComplete] = usePreference("complete");
  const key = "bej.framework.open." + framework;
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) !== "0";
    } catch {
      return true;
    }
  });
  const inspecting = authorMode && visible && open;
  const action = inspecting
    ? "Ocultar blocos do framework"
    : "Mostrar blocos do framework";
  const [selected, select] = useState("");
  useEffect(() => {
    select("");
  }, [open, text]);
  const grammar = useMemo(
    () => (open && text.trim() ? analyzeEnglish(text, framework) : []),
    [open, text, framework],
  );
  const intentionResult = useMemo(
    () =>
      intention && grammar.length
        ? inspectIntention(text, intention, grammar, validation, catalog)
        : undefined,
    [intention, text, grammar, validation, catalog],
  );
  const results = intentionResult?.refined ?? grammar;
  const sentences = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((s) => s.trim());
  if (!text.trim()) return null;
  return (
    <details
      className="bej-framework"
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        setOpen(next);
        try {
          localStorage.setItem(key, next ? "1" : "0");
        } catch {
          /* Private browsing */
        }
      }}
    >
      <summary>
        {authorMode && (
          <button
            type="button"
            className="bej-eye"
            title={action}
            aria-label={action}
            aria-pressed={inspecting}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!open) {
                setOpen(true);
                setVisible(true);
              } else setVisible(!visible);
            }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="21"
              height="21"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 12Q5.8 5 12 5T22 12Q18.2 19 12 19T2 12Z" />
              <circle cx="12" cy="12" r="3.2" />
              {inspecting && <path d="M3 3L21 21" />}
            </svg>
          </button>
        )}
        🧠 Framework Analysis (experimental)
      </summary>
      {inspecting && (
        <div
          className="bej-inspector-options"
          role="group"
          aria-label="Visualização do inspetor"
        >
          <button
            type="button"
            aria-pressed={!complete}
            onClick={() => setComplete(false)}
          >
            Somente utilizados
          </button>
          <button
            type="button"
            aria-pressed={complete}
            onClick={() => setComplete(true)}
          >
            Framework completo
          </button>
        </div>
      )}
      {inspecting && intentionResult && (
        <IntentionPattern result={intentionResult} />
      )}
      {results.map(
        (
          { parts, tense, kind, framework: selectedFramework, reason },
          index,
        ) => {
          const blocks = fullBlocks(parts);
          const display = groupPhrasalVerbs(blocks, sentences[index] ?? "", catalog);
          const status = (
            ["error", "missing", "hint", "unknown", "pending"] as const
          ).find((s) => blocks.some((p) => p.status === s) || display.some(({ block }) => block.status === s));
          const messages = {
            missing: "Complete os blocos em vermelho.",
            error: "Revise os trechos em vermelho.",
            hint: "Confira os trechos em amarelo.",
            unknown:
              "Análise parcial. Há trechos que o modelo ainda não reconhece.",
            pending: "Frase em construção…",
            valid: "Nenhuma inconsistência estrutural identificada.",
          };
          return (
            <section key={index}>
              <div>
                <strong>Framework</strong> {selectedFramework}
                {framework === "Auto" && (
                  <small> · Automático{reason && " · " + reason}</small>
                )}
              </div>
              <div>
                <strong>Tempo verbal</strong> {tense || "Em análise"}
              </div>
              <div>
                <strong>Tipo</strong> {kind}
              </div>
              <strong>Blocos gramaticais · Full Framework</strong>
              <div className="bej-framework-parts">
                {display.map(({ block: p, phrasal }, n) => {
                  const id = index + "-" + n;
                  return (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={selected === id}
                      className={phrasal ? "bej-phrasal-verb" + (phrasal.issue ? " bej-phrasal-error" : "") : undefined}
                      title={p.label}
                      aria-label={
                        p.text + " · " + p.label + " · " + labels[p.status]
                      }
                      onClick={() => select(selected === id ? "" : id)}
                    >
                      {n > 0 && <span aria-hidden="true">→</span>}
                      <span aria-hidden="true">{marks[p.status]}</span>
                      <span style={{ display: "grid", textAlign: "left" }}>
                        <code>{p.label}</code>
                        {phrasal && (phrasal.separated || phrasal.issue) ? (
                          <span className="bej-phrasal-pieces">
                            {phrasal.embedded?.before && <span>{phrasal.embedded.before}</span>}
                            {phrasal.pieces.map((piece, k) => (
                              <span key={k} className={piece.role === "object" ? "bej-phrasal-object" : ""}>
                                <span>{piece.text}</span>
                                <small>{piece.role === "object" ? "Object" : piece.role === "verb" ? "Verb" : "Particle"}</small>
                              </span>
                            ))}
                            {phrasal.embedded?.after && <span>{phrasal.embedded.after}</span>}
                          </span>
                        ) : phrasal?.embedded ? (
                          <span>{phrasal.embedded.before && phrasal.embedded.before + " "}<strong className="bej-phrasal-highlight">{phrasal.embedded.match}</strong>{phrasal.embedded.after && " " + phrasal.embedded.after}</span>
                        ) : <span>{p.text}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
              {display.map(
                ({ block: p, phrasal }, n) =>
                  selected === index + "-" + n && (
                    <div key={n}>
                      <b>{p.text}</b> · {p.label} · {labels[p.status]}
                      {phrasal && (
                        <div>
                          {phrasal.pieces.map((piece, k) => (
                            <div key={k}>{piece.text} · {piece.role} · {piece.block.label} · {labels[piece.block.status]}</div>
                          ))}
                        </div>
                      )}
                      {(phrasal
                        ? [...new Map(phrasal.pieces.flatMap(piece => piece.block.source.chunkOrigins ?? []).map(origin => [origin.id, origin])).values()]
                        : p.source.chunkOrigins)?.map((origin) => (
                        <div key={origin.id}>
                          <strong>
                            {origin.active ? "Intenção atual" : "Catálogo BEJ"}
                          </strong>
                          {" · "}
                          {origin.title} · ID <code>{origin.id}</code>
                        </div>
                      ))}
                      {phrasal?.origins.map(id => (
                        <div key={id}><strong>Catálogo BEJ</strong> · ID <code>{id}</code></div>
                      ))}
                    </div>
                  ),
              )}
              <div role="status">
                {status ? marks[status] : "✅"} {messages[status ?? "valid"]}
              </div>
              {display.map(({ phrasal }, n) => phrasal?.issue && (
                <div className="bej-phrasal-feedback" key={n}>
                  <div><span aria-hidden="true">🔴 </span>{phrasal.issue.message}</div>
                  <div><strong>Sugestão:</strong> {phrasal.issue.suggestion}</div>
                </div>
              ))}
              {blocks.map(
                (p, n) =>
                  p.note &&
                  blocks.findIndex((b) => b.note === p.note) === n &&
                  p.status !== "pending" && (
                    <div key={n}>
                      <b>{p.text}</b> · {p.note}
                    </div>
                  ),
              )}
              {inspecting && (
                <FrameworkInspector
                  result={results[index]}
                  complete={complete}
                />
              )}
            </section>
          );
        },
      )}
    </details>
  );
});
