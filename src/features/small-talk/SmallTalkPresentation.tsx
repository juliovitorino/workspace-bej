import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { SmallTalkIcon } from './SmallTalkIcon';

export interface SmallTalkPresentationData {
  question: string;
  answer: string;
  number: string;
  topic: string;
}

interface PresentationNavigation {
  count: number;
  initialIndex: number;
  getItem: (index: number) => SmallTalkPresentationData;
}

export function SmallTalkPresentation({ data, onClose, navigation }: { data: SmallTalkPresentationData; onClose: () => void; navigation?: PresentationNavigation }) {
  const [position, setPosition] = useState(navigation?.initialIndex ?? 0);
  const current = navigation ? navigation.getItem(position) : data;
  const scrollRef = useRef<HTMLElement>(null);
  function navigate(offset: number) {
    if (!navigation) return;
    const next = position + offset;
    if (next < 0 || next >= navigation.count) return;
    setPosition(next);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }
  function openGoogleTranslate() {
    const text = [current.question.trim(), current.answer.trim()].filter(Boolean).join('\n\n');
    if (!text) return;
    const url = new URL('https://translate.google.com/');
    url.searchParams.set('sl', 'en');
    url.searchParams.set('tl', 'pt');
    url.searchParams.set('text', text);
    url.searchParams.set('op', 'translate');
    // Open synchronously from the click to preserve Safari's user gesture.
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
  }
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
          <button type="button" onClick={openGoogleTranslate} disabled={!current.question.trim() && !current.answer.trim()} aria-label="Traduzir pergunta e resposta no Google Tradutor" title="Abrir Google Tradutor"><SmallTalkIcon name="translate"/></button>
          <button type="button" aria-label="Diminuir fonte" title="Diminuir fonte" disabled={fontSize <= 18} onClick={() => setFontSize(v => Math.max(18, v - 2))}>A−</button>
          <button type="button" aria-label="Aumentar fonte" title="Aumentar fonte" disabled={fontSize >= 48} onClick={() => setFontSize(v => Math.min(48, v + 2))}>A+</button>
          <button ref={closeRef} type="button" aria-label="Fechar apresentação" title="Voltar ao Small Talk" onClick={onClose}><SmallTalkIcon name="close"/></button>
        </div>
      </header>
      <main ref={scrollRef} className="small-talk-presentation-scroll" tabIndex={0} aria-label="Pergunta e resposta; role para ler todo o conteúdo">
        <div className="small-talk-presentation-content" style={{ '--small-talk-presentation-font': `${fontSize}px` } as CSSProperties}>
          <p className="small-talk-presentation-topic">{current.topic}</p>
          <p className="small-talk-presentation-label">PERGUNTA {current.number}</p>
          <h2 className="small-talk-presentation-question">{current.question}</h2>
          <hr />
          <p className="small-talk-presentation-label">MINHA RESPOSTA</p>
          {current.answer.trim() ? <p className="small-talk-presentation-answer">{current.answer}</p> : <p className="small-talk-presentation-empty">Esta pergunta ainda não tem uma resposta definida.</p>}
        </div>
      </main>
      {navigation && <nav className="small-talk-presentation-navigation" aria-label="Navegação entre perguntas">
        <button type="button" onClick={() => navigate(-1)} disabled={position === 0} aria-label="Pergunta anterior" title="Previous">
          <SmallTalkIcon name="arrow-left"/> <span>Previous</span>
        </button>
        <span className="small-talk-presentation-position" aria-live="polite">{position + 1} / {navigation.count}</span>
        <button type="button" onClick={() => navigate(1)} disabled={position >= navigation.count - 1} aria-label="Próxima pergunta" title="Next">
          <span>Next</span> <SmallTalkIcon name="arrow-right"/>
        </button>
      </nav>}
    </div>, document.body
  );
}
