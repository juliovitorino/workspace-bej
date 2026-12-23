import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { PresentationStudyClock } from '../../components/PresentationStudyClock';
import { TeleprompterReader } from '../teleprompter/TeleprompterReader';

interface Props {
  presentation?: { open: boolean; show: () => void; close: () => void };
  question: string;
  answer: string;
  language: string;
  onStudyState?: (active: boolean, mode: 'manual') => void;
}

export function SmallTalkTeleprompter({ question, answer, language, onStudyState, presentation }: Props) {
  const [standalone, setOpen] = useState(false);
  const open = presentation?.open ?? standalone;
  const [playing, setPlaying] = useState(false);
  const paragraphs = useMemo(() => [
    { id: 'question', text: question.trim() },
    ...answer.split(/\r?\n/).map(text => text.trim()).filter(Boolean)
      .map((text, index) => ({ id: 'answer-' + index, text }))
  ].filter(p => p.text), [question, answer]);

  useEffect(() => {
    if (!open || !playing) return;
    onStudyState?.(true, 'manual');
    return () => onStudyState?.(false, 'manual');
  }, [open, playing, onStudyState]);

  const label = answer.trim() ? 'Ler pergunta e resposta no teleprompter' : 'Ler pergunta no teleprompter';
  const lang = { code: language, label: language };
  return <>
    <button type="button" className="small-talk-icon-button" aria-haspopup="dialog"
      aria-label={label} title={label} disabled={!paragraphs.length} onClick={presentation?.show ?? (() => setOpen(true))}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="20" height="15" rx="2"/>
        <path d="M8 7h10M8 10.5h10M8 14h6M9 21h6M12 18v3"/>
        <path d="M4 8l3 2.5L4 13z" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    {open && createPortal(
      <TeleprompterReader profile="small-talk" title="Small Talk · Teleprompter"
        paragraphs={paragraphs} languages={{ left: lang, right: lang }}
        renderClock={active => <PresentationStudyClock active={active} context="leitura" />}
        onPlayingChange={setPlaying}
        onClose={() => { setPlaying(false); if (presentation) presentation.close(); else setOpen(false); }} />,
      document.body
    )}
  </>;
}
