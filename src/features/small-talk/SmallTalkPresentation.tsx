import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { SmallTalkIcon } from './SmallTalkIcon';

export interface SmallTalkPresentationData {
  question: string;
  answer: string;
  number: string;
  topic: string;
}

export function SmallTalkPresentation({ data, onClose }: { data: SmallTalkPresentationData; onClose: () => void }) {
  const [fontSize, setFontSize] = useState(26);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); }
      if (event.key === 'Tab') {
        const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]') ?? []);
        if (!focusable.length) return;
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div ref={dialogRef} className="small-talk-presentation" role="dialog" aria-modal="true" aria-labelledby="small-talk-presentation-title">
      <header className="small-talk-presentation-header">
        <strong id="small-talk-presentation-title">Small Talk · Apresentação</strong>
        <div className="small-talk-presentation-toolbar" role="group" aria-label="Controles da apresentação">
          <button type="button" aria-label="Diminuir fonte" title="Diminuir fonte" disabled={fontSize <= 18} onClick={() => setFontSize(v => Math.max(18, v - 2))}>A−</button>
          <button type="button" aria-label="Aumentar fonte" title="Aumentar fonte" disabled={fontSize >= 48} onClick={() => setFontSize(v => Math.min(48, v + 2))}>A+</button>
          <button ref={closeRef} type="button" aria-label="Fechar apresentação" title="Voltar ao Small Talk" onClick={onClose}><SmallTalkIcon name="close"/></button>
        </div>
      </header>
      <main className="small-talk-presentation-scroll" tabIndex={0} aria-label="Pergunta e resposta; role para ler todo o conteúdo">
        <div className="small-talk-presentation-content" style={{ '--small-talk-presentation-font': `${fontSize}px` } as CSSProperties}>
          <p className="small-talk-presentation-topic">{data.topic}</p>
          <p className="small-talk-presentation-label">PERGUNTA {data.number}</p>
          <h2 className="small-talk-presentation-question">{data.question}</h2>
          <hr />
          <p className="small-talk-presentation-label">MINHA RESPOSTA</p>
          {data.answer.trim() ? <p className="small-talk-presentation-answer">{data.answer}</p> : <p className="small-talk-presentation-empty">Esta pergunta ainda não tem uma resposta definida.</p>}
        </div>
      </main>
    </div>, document.body
  );
}
