import { useEffect, useState } from "react";
import { PresentationStudyClock } from "./PresentationStudyClock";
import { createPortal } from "react-dom";
import { TeleprompterReader } from "../features/teleprompter/TeleprompterReader";

interface Props {
  title: string;
  paragraphs: readonly { text: string; sourceText: string }[];
  language: string;
  sourceLanguage: string;
  languageLabel: string;
  sourceLabel: string;
  onReadingChange: (playing: boolean | null) => void;
  beforeOpen: () => void;
}

export function StoryTeleprompter({
  title, paragraphs, language, sourceLanguage, languageLabel, sourceLabel, onReadingChange, beforeOpen
}: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => () => onReadingChange(null), [onReadingChange]);
  return <>
    <button type="button" className="secondary-button"
      aria-label="Abrir modo teleprompter da história" aria-haspopup="dialog"
      title="Modo Teleprompter — leitura contínua da história"
      disabled={!paragraphs.length}
      onClick={() => { beforeOpen(); onReadingChange(false); setOpen(true); }}
      style={{ borderRadius: "999px", width: "3.5rem", minWidth: "3.5rem", height: "3rem",
        minHeight: "3rem", padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="20" height="15" rx="2"/>
        <path d="M8 7h10M8 10.5h10M8 14h6M9 21h6M12 18v3"/>
        <path d="M4 8l3 2.5L4 13z" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    {open && createPortal(
      <TeleprompterReader
        profile="interpretation"
        title={title}
        paragraphs={paragraphs.map(({text, sourceText}, index) => ({
          id: String(index), text, translation: language === sourceLanguage ? undefined : sourceText
        }))}
        languages={{
          left: { code: language, label: languageLabel },
          right: { code: sourceLanguage, label: sourceLabel }
        }}
        renderClock={playing => <PresentationStudyClock active={playing} context="leitura" />}
        onPlayingChange={onReadingChange}
        onClose={() => { onReadingChange(null); setOpen(false); }}
      />,
      document.body
    )}
  </>;
}
