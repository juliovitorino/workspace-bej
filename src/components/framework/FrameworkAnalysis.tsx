import { inspectIntention } from "./intentionPattern";
import type { MentalIntention } from "../../types/hashmap";
import type { IntentionValidationResult } from "../../services/intentionValidator";
import { IntentionPattern } from "./IntentionPatternPanel";
import { FrameworkInspector } from "./FrameworkInspector";
import { useEffect, useState, useMemo } from "react";
import { analyzeEnglish, describePart, type FrameworkMode } from "./english";
import "./framework.css";

const marks = {
  valid: "🟢",
  error: "🔴",
  pending: "🔵",
  unknown: "🟣",
  hint: "🟡",
};
const labels = {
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
export function FrameworkAnalysis({
  text,
  framework,
  authorMode = false,
  intention,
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
  const [ready, setReady] = useState("");
  const [selected, select] = useState("");
  useEffect(() => {
    select("");
    if (!open || !text.trim()) {
      setReady("");
      return;
    }
    const id = setTimeout(() => setReady(text), 350);
    return () => clearTimeout(id);
  }, [open, text]);
  const grammar = useMemo(
    () =>
      open && ready === text && text.trim()
        ? analyzeEnglish(text, framework)
        : [],
    [open, ready, text, framework],
  );
  const intentionResult = useMemo(
    () =>
      intention && grammar.length
        ? inspectIntention(text, intention, grammar, validation)
        : undefined,
    [intention, text, grammar, validation],
  );
  const results = intentionResult?.refined ?? grammar;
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
      {intention && intentionResult && (
        <IntentionPattern
          intention={intention}
          result={intentionResult}
          inspecting={inspecting}
        />
      )}
      {results.map(
        (
          { parts, tense, kind, framework: selectedFramework, reason },
          index,
        ) => {
          const status = (
            ["error", "hint", "unknown", "pending"] as const
          ).find((s) => parts.some((p) => p.status === s));
          const messages = {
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
              <div className="bej-framework-parts">
                {parts.map((p, n) => {
                  const id = index + "-" + n;
                  return (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={selected === id}
                      title={describePart(p)}
                      aria-label={
                        p.text +
                        " · " +
                        describePart(p) +
                        " · " +
                        labels[p.status]
                      }
                      onClick={() => select(selected === id ? "" : id)}
                    >
                      <span aria-hidden="true">{marks[p.status]}</span>{" "}
                      <code>{p.text}</code>
                    </button>
                  );
                })}
              </div>
              {parts.map(
                (p, n) =>
                  selected === index + "-" + n && (
                    <div key={n}>
                      <b>{p.text}</b> · {describePart(p)} · {labels[p.status]}
                    </div>
                  ),
              )}
              <div role="status">
                {status ? marks[status] : "✅"} {messages[status ?? "valid"]}
              </div>
              {parts.map(
                (p, n) =>
                  p.note &&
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
}
