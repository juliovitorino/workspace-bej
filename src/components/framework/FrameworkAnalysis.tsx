import { useEffect, useState } from "react";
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
type Props = { text: string; framework: FrameworkMode };

export function FrameworkAnalysis({ text, framework }: Props) {
  const key = "bej.framework.open." + framework;
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) !== "0";
    } catch {
      return true;
    }
  });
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
  if (!text.trim()) return null;
  const results = open && ready === text ? analyzeEnglish(text, framework) : [];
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
      <summary>🧠 Framework Analysis (experimental)</summary>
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
            </section>
          );
        },
      )}
    </details>
  );
}
