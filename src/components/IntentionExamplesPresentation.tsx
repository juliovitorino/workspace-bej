import { useEffect, useState } from "react";
import type { Example } from "../types/hashmap";
import { PresentationStudyClock } from "./PresentationStudyClock";
import { cancelStudyAudio } from "../features/study/studyAudio";
import { useExampleAudio } from "../features/study/useExampleAudio";
import type { SourceLanguage, StudentLanguage } from "../config/languages";

type Props = {
  examples: Example[];
  language: StudentLanguage;
  sourceLanguage: SourceLanguage;
  onClose: () => void;
};

const SLIDE_SECONDS = 10;

export function IntentionExamplesPresentation({ examples, language, sourceLanguage, onClose }: Props) {
  const { play } = useExampleAudio();
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(SLIDE_SECONDS);
  const [paused, setPaused] = useState(false);
  const [large, setLarge] = useState(false);
  const current = examples[index];

  useEffect(() => {
    if (paused || !current || document.hidden) return;
    const timer = window.setInterval(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [paused, index, current]);

  useEffect(() => {
    if (remaining > 0 || paused) return;
    setIndex(value => (value + 1) % examples.length);
    setRemaining(SLIDE_SECONDS);
  }, [remaining, paused, examples.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") move(1);
      if (event.key === "ArrowLeft") move(-1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); cancelStudyAudio(); };
  }, [onClose, examples.length]);

  function move(direction: number) {
    cancelStudyAudio();
    setIndex(value => (value + direction + examples.length) % examples.length);
    setRemaining(SLIDE_SECONDS);
  }

  if (!current) return null;
  const target = current.exampleItem || current.en;
  const source = current.pt;
  const controlStyle = { border: "1px solid currentColor", borderRadius: "999px", padding: "0.55rem 0.9rem", background: "transparent", color: "inherit", cursor: "pointer" } as const;
  return (
    <div role="dialog" aria-modal="true" aria-label="Modo apresentação dos exemplos" style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#142034", color: "#f1f5ff", display: "flex", flexDirection: "column", padding: "max(1rem, env(safe-area-inset-top)) 1rem max(1rem, env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <strong>BEJ · Apresentação · Exemplos</strong>
        <button type="button" onClick={onClose} aria-label="Fechar apresentação" style={controlStyle}>✕ Fechar</button>
      </header>
      <main style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: "2rem", minHeight: 0, overflowY: "auto", textAlign: "center" }}>
        <PresentationStudyClock active={!paused} context="apresentação de exemplos" />
        <div style={{ maxWidth: "1000px", width: "100%" }}>
          <p style={{ opacity: 0.7, fontSize: "0.85rem" }}>IDIOMA ESTUDADO</p>
          <h2 lang={language} style={{ fontSize: large ? "clamp(2rem, 7vw, 4.5rem)" : "clamp(1.6rem, 5vw, 3.4rem)", lineHeight: 1.25, overflowWrap: "anywhere" }}>{target}</h2>
          <div style={{ height: 1, background: "#52627d", margin: "2rem auto", width: "70%" }} />
          <p style={{ opacity: 0.7, fontSize: "0.85rem" }}>IDIOMA DE ORIGEM</p>
          <p lang={sourceLanguage} style={{ fontSize: large ? "clamp(1.7rem, 6vw, 3.5rem)" : "clamp(1.3rem, 4vw, 2.6rem)", lineHeight: 1.3, overflowWrap: "anywhere" }}>{source}</p>
        </div>
      </main>
      <footer style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.7rem" }}>
        <span>{index + 1} / {examples.length} · {paused ? "Pausado" : remaining + "s"}</span>
        <nav aria-label="Controles da apresentação" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center" }}>
          <button type="button" style={controlStyle} onClick={() => move(-1)} aria-label="Exemplo anterior">◀</button>
          <button type="button" style={controlStyle} onClick={() => setPaused(value => !value)}>{paused ? "▶ Continuar" : "Ⅱ Pausar"}</button>
          <button type="button" style={controlStyle} onClick={() => move(1)} aria-label="Próximo exemplo">▶</button>
          <button type="button" style={controlStyle} onClick={() => setLarge(value => !value)} aria-label="Alternar tamanho da fonte">A+</button>
          <button type="button" style={controlStyle} onClick={() => { play(current, language); }} aria-label="Ouvir exemplo">Ouvir</button>
        </nav>
        <div aria-hidden="true" style={{ height: 4, background: "#344560", width: "min(100%, 550px)", borderRadius: 4 }}>
          <div style={{ height: "100%", background: "#91a9ff", width: `${(remaining / SLIDE_SECONDS) * 100}%`, transition: "width 1s linear" }} />
        </div>
      </footer>
    </div>
  );
}
