import { SmallTalkTeleprompter } from './SmallTalkTeleprompter';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PresentationStudyClock } from '../../components/PresentationStudyClock';
import { createPortal } from 'react-dom';
import { SmallTalkIcon } from './SmallTalkIcon';
import { speakStudyAudio, cancelStudyAudio } from '../study/studyAudio';

export interface SmallTalkPresentationData {
  id: string;
  question: string;
  answer: string;
  number: string;
  topic: string;
}

export interface SmallTalkPendingTopic {
  id: string;
  title: string;
  missing: number;
  total: number;
}

interface PresentationNavigation {
  count: number;
  initialIndex: number;
  getItem: (index: number) => SmallTalkPresentationData;
}

export function SmallTalkPresentation({ data, language = "en-US", onClose, navigation, onSaveAnswer, onSaveQuestion, onLoadPendingReport, onPrintCard }: { language?: string; data: SmallTalkPresentationData; onClose: () => void; navigation?: PresentationNavigation; onSaveAnswer: (id: string, answer: string | null) => void; onSaveQuestion: (id: string, question: string) => void; onPrintCard?: (id: string) => void; onLoadPendingReport?: () => Promise<SmallTalkPendingTopic[]> }) {
  const [position, setPosition] = useState(navigation?.initialIndex ?? 0);
  const [answeredOnly, setAnsweredOnly] = useState(false);
  const [pendingReportOpen, setPendingReportOpen] = useState(false);
  const [pendingReportLoading, setPendingReportLoading] = useState(false);
  const [pendingReportError, setPendingReportError] = useState('');
  const [pendingTopics, setPendingTopics] = useState<SmallTalkPendingTopic[]>([]);
  const pendingReportRequest = useRef(0);
  async function openPendingReport() {
    if (!onLoadPendingReport) return;
    setPendingReportOpen(true);
    setPendingReportLoading(true);
    setPendingReportError('');
    const request = ++pendingReportRequest.current;
    try {
      const topics = await onLoadPendingReport();
      if (request === pendingReportRequest.current) setPendingTopics(topics.filter(topic => topic.missing > 0).sort((a, b) => b.missing - a.missing || a.title.localeCompare(b.title)));
    } catch {
      if (request === pendingReportRequest.current) setPendingReportError('Não foi possível carregar as pendências. Tente novamente.');
    } finally {
      if (request === pendingReportRequest.current) setPendingReportLoading(false);
    }
  }
  function closePendingReport() {
    pendingReportRequest.current += 1;
    setPendingReportOpen(false);
  }
  const allIndices = navigation ? Array.from({ length: navigation.count }, (_, index) => index) : [0];
  const eligibleIndices = answeredOnly && navigation
    ? allIndices.filter(index => Boolean(navigation.getItem(index).answer.trim()))
    : allIndices;
  const selectedIndex = eligibleIndices.includes(position) ? position : (eligibleIndices[0] ?? -1);
  const current = navigation && selectedIndex >= 0 ? navigation.getItem(selectedIndex) : data;
  const visiblePosition = eligibleIndices.indexOf(selectedIndex);
  const noAnsweredQuestions = answeredOnly && eligibleIndices.length === 0;
  const scrollRef = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState<'question' | 'answer' | null>(null);
  const audioRef = useRef<{ kind: 'question' | 'answer'; utterance: SpeechSynthesisUtterance } | null>(null);
  function stopPresentationAudio() {
    if (audioRef.current) {
      audioRef.current.utterance.onend = null;
      audioRef.current.utterance.onerror = null;
      audioRef.current = null;
      cancelStudyAudio();
    }
    setPlaying(null);
  }
  function toggleAudio(kind: 'question' | 'answer') {
    if (audioRef.current?.kind === kind) { stopPresentationAudio(); return; }
    stopPresentationAudio();
    const text = kind === 'question' ? current.question.trim() : current.answer.trim();
    if (!text) return;
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setFeedback('A reprodução de áudio não está disponível neste navegador.'); return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.95;
      const voice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith('en-us'));
      if (voice) utterance.voice = voice;
      utterance.onend = () => { if (audioRef.current?.utterance === utterance) { audioRef.current = null; setPlaying(null); } };
      utterance.onerror = () => { if (audioRef.current?.utterance === utterance) { audioRef.current = null; setPlaying(null); setFeedback('Não foi possível reproduzir o áudio.'); } };
      audioRef.current = { kind, utterance };
      setPlaying(kind);
      speakStudyAudio(utterance);
    } catch {
      audioRef.current = null; setPlaying(null);
      setFeedback('Não foi possível iniciar a reprodução de áudio.');
    }
  }
  const [editing, setEditing] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(false);
  const [questionDraft, setQuestionDraft] = useState('');
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState('');
  const [copied, setCopied] = useState(false);
  const [answerCopied, setAnswerCopied] = useState(false);
  const [pendingReplacement, setPendingReplacement] = useState<{ id: string; text: string } | null>(null);
  const undoAnswersRef = useRef<Record<string, string>>({});
  const [, setUndoRevision] = useState(0);
  const [pasteSuccess, setPasteSuccess] = useState(false);
  const activeItemRef = useRef<string | null>(null);
  const currentItemRef = useRef(current.id);
  currentItemRef.current = current.id;
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function clearFeedbackTimer() { if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current); feedbackTimer.current = null; }
  function resetEditor() {
    activeItemRef.current = null;
    setEditing(false); setEditingQuestion(false); setQuestionDraft(''); setDraft(''); setFeedback(''); setCopied(false); setAnswerCopied(false); setPasteSuccess(false);
    setPendingReplacement(null);
    clearFeedbackTimer();
  }
  function startQuestionEditor() {
    if (editing) return;
    stopPresentationAudio();
    activeItemRef.current = current.id;
    setQuestionDraft(current.question);
    setFeedback('');
    setEditingQuestion(true);
  }
  function saveQuestionEditor() {
    if (!questionDraft.trim()) { setFeedback('Digite uma pergunta antes de salvar.'); return; }
    try { onSaveQuestion(current.id, questionDraft.trim()); resetEditor(); }
    catch { setFeedback('Não foi possível salvar a pergunta. Verifique o armazenamento local.'); }
  }
  function startEditor() {
    if (editingQuestion) return;
    stopPresentationAudio();
    activeItemRef.current = current.id;
    setDraft(current.answer);
    setFeedback('');
    setEditing(true);
  }
  function saveEditor() {
    if (!draft.trim()) { setFeedback('Digite uma resposta antes de salvar.'); return; }
    try { onSaveAnswer(current.id, draft.trim()); resetEditor(); }
    catch { setFeedback('Não foi possível salvar. Verifique o armazenamento local.'); }
  }
  async function copyQuestion() {
    const text = current.question;
    if (!text.trim()) return;
    let success = false;
    try { await navigator.clipboard.writeText(text); success = true; } catch { /* fallback */ }
    if (!success) {
      const field = document.createElement('textarea');
      field.value = text; field.readOnly = true; field.style.position = 'fixed'; field.style.opacity = '0';
      document.body.appendChild(field);
      try { field.focus(); field.select(); success = document.execCommand('copy'); } catch { /* blocked */ }
      finally { field.remove(); }
    }
    setFeedback(success ? 'Pergunta copiada!' : 'Não foi possível copiar. Verifique a permissão do navegador.');
    if (success) {
      setCopied(true); clearFeedbackTimer();
      feedbackTimer.current = setTimeout(() => { setCopied(false); setFeedback(''); }, 2000);
    }
  }
  async function copyAnswer() {
    const text = current.answer;
    if (!text.trim()) return;
    const copiedItemId = current.id;
    let success = false;
    try { await navigator.clipboard.writeText(text); success = true; } catch { /* Safari fallback */ }
    if (!success) {
      const field = document.createElement('textarea');
      field.value = text; field.readOnly = true; field.style.position = 'fixed'; field.style.opacity = '0';
      document.body.appendChild(field);
      try { field.focus(); field.select(); success = document.execCommand('copy'); } catch { /* blocked */ }
      finally { field.remove(); }
    }
    if (copiedItemId !== currentItemRef.current) return;
    setFeedback(success ? 'Resposta copiada!' : 'Não foi possível copiar. Verifique a permissão do navegador.');
    if (success) {
      setAnswerCopied(true); clearFeedbackTimer();
      feedbackTimer.current = setTimeout(() => { setAnswerCopied(false); setFeedback(''); }, 2000);
    }
  }
  async function requestPasteReplacement() {
    if (editing || editingQuestion) return;
    const itemId = current.id;
    if (!navigator.clipboard?.readText) {
      setFeedback('Não foi possível acessar a área de transferência. Verifique a permissão do navegador.');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (currentItemRef.current !== itemId) return;
      if (!text.trim()) { setFeedback('A área de transferência está vazia.'); return; }
      setFeedback('');
      setPendingReplacement({ id: itemId, text });
    } catch {
      if (currentItemRef.current === itemId) setFeedback('Não foi possível ler a área de transferência. Verifique a permissão do navegador.');
    }
  }
  function confirmPasteReplacement() {
    if (!pendingReplacement || pendingReplacement.id !== current.id) { setPendingReplacement(null); return; }
    const previousAnswer = current.answer;
    try {
      onSaveAnswer(current.id, pendingReplacement.text);
      undoAnswersRef.current[current.id] = previousAnswer;
      setUndoRevision(value => value + 1);
      setPendingReplacement(null);
      setFeedback('Resposta substituída e salva!');
    } catch {
      setPendingReplacement(null);
      setFeedback('Não foi possível salvar a nova resposta. Nenhuma alteração foi aplicada.');
    }
  }
  function undoAnswerReplacement() {
    if (!Object.prototype.hasOwnProperty.call(undoAnswersRef.current, current.id)) return;
    const previousAnswer = undoAnswersRef.current[current.id];
    try {
      onSaveAnswer(current.id, previousAnswer || null);
      delete undoAnswersRef.current[current.id];
      setUndoRevision(value => value + 1);
      setFeedback('Resposta anterior restaurada!');
    } catch {
      setFeedback('Não foi possível desfazer a substituição.');
    }
  }
  async function pasteAnswer() {
    const id = activeItemRef.current;
    if (!id) return;
    if (!navigator.clipboard?.readText) {
      setFeedback('Use Colar do teclado para inserir a resposta neste navegador.'); return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (activeItemRef.current !== id) return;
      if (!text) { setFeedback('A área de transferência está vazia.'); return; }
      if (editingQuestion) setQuestionDraft(text); else setDraft(text);
      setFeedback(editingQuestion ? 'Pergunta colada!' : 'Resposta colada!'); setPasteSuccess(true);
      clearFeedbackTimer();
      feedbackTimer.current = setTimeout(() => { setPasteSuccess(false); setFeedback(''); }, 2000);
    } catch {
      if (activeItemRef.current === id) setFeedback('Permita acesso à área de transferência ou cole manualmente no campo.');
    }
  }
  function toggleAnsweredOnly() {
    if (((editing && draft !== current.answer) || (editingQuestion && questionDraft !== current.question)) &&
      !window.confirm('Descartar as alterações não salvas?')) return;
    stopPresentationAudio(); resetEditor();
    setAnsweredOnly(value => !value);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }
  function requestNavigate(offset: number) {
    if (((editing && draft !== current.answer) || (editingQuestion && questionDraft !== current.question)) && !window.confirm('Descartar as alterações não salvas?')) return;
    stopPresentationAudio(); resetEditor(); navigate(offset);
  }
  const [reading, setReading] = useState(false);
  const readingRef = useRef(false);
  const savedScroll = useRef(0);
  const session = useRef('');
  const returning = useRef(false);
  function pushLevel(level: 'presentation' | 'reader') {
    history.pushState({ ...history.state, bejSmallTalk: session.current, bejSmallTalkLevel: level }, '');
  }
  function showReader(push = true) {
    if (readingRef.current || returning.current) return;
    stopPresentationAudio();
    savedScroll.current = scrollRef.current?.scrollTop ?? 0;
    if (push) pushLevel('reader');
    readingRef.current = true;
    setReading(true);
  }
  function closeReader() {
    if (returning.current || !readingRef.current) return;
    returning.current = true;
    history.back();
  }
  function requestClose() {
    if (pendingReportOpen) { closePendingReport(); return; }
    if (((editing && draft !== current.answer) || (editingQuestion && questionDraft !== current.question)) && !window.confirm('Descartar as alterações não salvas?')) return;
    if (returning.current || readingRef.current) return;
    if (history.state?.bejSmallTalk === session.current) {
      returning.current = true;
      history.back();
      return;
    }
    stopPresentationAudio(); resetEditor(); onClose();
  }
  useEffect(() => () => {
    pendingReportRequest.current += 1;
    if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
    if (audioRef.current) { audioRef.current = null; cancelStudyAudio(); }
  }, []);
  function navigate(offset: number) {
    if (!navigation) return;
    const next = visiblePosition + offset;
    if (next < 0 || next >= eligibleIndices.length) return;
    setPosition(eligibleIndices[next]);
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
  onCloseRef.current = requestClose;

  // Keep the presentation mounted. Both browser Back and the reader's close
  // button go through the same popstate path, one history entry at a time.
  const onHistory = useRef(() => {});
  onHistory.current = () => {
    const explicitClose = returning.current;
    const own = history.state?.bejSmallTalk === session.current;
    returning.current = false;
    if (own && history.state.bejSmallTalkLevel === 'reader') { showReader(false); return; }
    if (readingRef.current) {
      if (!own) pushLevel('presentation');
      readingRef.current = false;
      setReading(false);
      return;
    }
    if (!own) {
      if (pendingReportOpen) { closePendingReport(); pushLevel('presentation'); return; }
      if (!explicitClose && ((editing && draft !== current.answer) || (editingQuestion && questionDraft !== current.question)) &&
          !window.confirm('Descartar as alterações não salvas?')) {
        pushLevel('presentation');
        return;
      }
      stopPresentationAudio(); resetEditor(); onClose();
    }
  };
  useEffect(() => {
    if (!session.current) {
      session.current = Date.now().toString(36) + Math.random().toString(36);
      pushLevel('presentation');
    }
    const pop = () => onHistory.current();
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    if (reading || !scrollRef.current) return;
    scrollRef.current.scrollTop = savedScroll.current;
  }, [reading]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (readingRef.current || event.defaultPrevented || (event.repeat && event.key === 'Escape')) return;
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
          {onLoadPendingReport && <button type="button" onClick={() => void openPendingReport()} aria-label="Relatório de respostas pendentes por tópico" title="Pendências por tópico"><SmallTalkIcon name="clipboard-report"/></button>}
          <button type="button" onClick={toggleAnsweredOnly} aria-pressed={answeredOnly} aria-label="Somente perguntas respondidas" title={answeredOnly ? 'Filtro ativado: somente respondidas' : 'Filtro desativado: todas as perguntas'} className={answeredOnly ? 'small-talk-presentation-filter-active' : undefined}><SmallTalkIcon name={answeredOnly ? 'answered-only' : 'all-questions'}/></button>
          <button type="button" onClick={openGoogleTranslate} disabled={!current.question.trim() && !current.answer.trim()} aria-label="Traduzir pergunta e resposta no Google Tradutor" title="Abrir Google Tradutor"><SmallTalkIcon name="translate"/></button>
          {onPrintCard && <button type="button" onClick={() => onPrintCard(current.id)} disabled={!current.question.trim()} aria-label="Imprimir esta pergunta e resposta" title="Imprimir apenas este card (A4)"><SmallTalkIcon name="printer"/></button>}
          {!noAnsweredQuestions && <SmallTalkTeleprompter
            question={editingQuestion ? questionDraft : current.question}
            answer={editing ? draft : current.answer} language={language}
            presentation={{ open: reading, show: () => showReader(), close: closeReader }} />}
          <button type="button" aria-label="Diminuir fonte" title="Diminuir fonte" disabled={fontSize <= 18} onClick={() => setFontSize(v => Math.max(18, v - 2))}>A−</button>
          <button type="button" aria-label="Aumentar fonte" title="Aumentar fonte" disabled={fontSize >= 48} onClick={() => setFontSize(v => Math.min(48, v + 2))}>A+</button>
          <button ref={closeRef} type="button" aria-label="Fechar apresentação" title="Voltar ao Small Talk" onClick={requestClose}><SmallTalkIcon name="close"/></button>
        </div>
      </header>
      <main ref={scrollRef} className="small-talk-presentation-scroll" tabIndex={0} aria-label="Pergunta e resposta; role para ler todo o conteúdo">
        <div className="small-talk-presentation-content" style={{ '--small-talk-presentation-font': `${fontSize}px` } as CSSProperties}>
          <div className="bej-presentation-clock-position"><PresentationStudyClock enlargeOnTap /></div>
          <p className="small-talk-presentation-topic">{current.topic}</p>
          {noAnsweredQuestions && <p className="small-talk-presentation-empty" role="status">Nenhuma pergunta com resposta neste tópico. Desative o filtro para visualizar todas as perguntas.</p>}
          {!noAnsweredQuestions && <>
          <div className="small-talk-presentation-label-row">
            <p className="small-talk-presentation-label">PERGUNTA {current.number}</p>
            <div className="small-talk-presentation-label-actions">
              <button type="button" className="small-talk-presentation-action" onClick={() => toggleAudio('question')} disabled={!current.question.trim()} aria-label={playing === 'question' ? 'Parar áudio da pergunta' : 'Ouvir pergunta'} title={playing === 'question' ? 'Parar áudio da pergunta' : 'Ouvir pergunta'}><SmallTalkIcon name={playing === 'question' ? 'stop' : 'volume'}/></button>
              <button type="button" className="small-talk-presentation-action" onClick={copyQuestion} aria-label="Copiar pergunta" title="Copiar pergunta"><SmallTalkIcon name={copied ? 'check' : 'copy'}/></button>
              {!editingQuestion && <button type="button" className="small-talk-presentation-action" onClick={startQuestionEditor} aria-label="Editar pergunta" title="Editar pergunta"><SmallTalkIcon name="edit"/></button>}
            </div>
          </div>
          {editingQuestion ? <div className="small-talk-presentation-editor">
            <textarea aria-label="Editar pergunta" value={questionDraft} onChange={event => { setQuestionDraft(event.target.value); setFeedback(''); }} rows={4} autoFocus spellCheck lang="en-US" style={{ fontSize: 'var(--small-talk-presentation-font)' }}/>
            <div className="small-talk-presentation-editor-actions">
              <button type="button" onClick={pasteAnswer}><SmallTalkIcon name={pasteSuccess ? 'check' : 'paste'}/> Colar</button>
              <button type="button" onClick={resetEditor}>Cancelar</button>
              <button type="button" onClick={saveQuestionEditor}><SmallTalkIcon name="check"/> Salvar pergunta</button>
            </div>
          </div> : <h2 className="small-talk-presentation-question">{current.question}</h2>}
          <hr />
          <div className="small-talk-presentation-label-row">
            <p className="small-talk-presentation-label">MINHA RESPOSTA</p>
            {!editing && <div className="small-talk-presentation-label-actions">
              <button type="button" className="small-talk-presentation-action" onClick={() => toggleAudio('answer')} disabled={!current.answer.trim()} aria-label={playing === 'answer' ? 'Parar áudio da resposta' : 'Ouvir resposta'} title={playing === 'answer' ? 'Parar áudio da resposta' : 'Ouvir resposta'}><SmallTalkIcon name={playing === 'answer' ? 'stop' : 'volume'}/></button>
              <button type="button" className="small-talk-presentation-action" onClick={() => { void copyAnswer(); }} disabled={!current.answer.trim()} aria-label="Copiar minha resposta" title="Copiar minha resposta"><SmallTalkIcon name={answerCopied ? 'check' : 'copy'}/></button>
              <button type="button" className="small-talk-presentation-action" onClick={() => { void requestPasteReplacement(); }} disabled={editingQuestion} aria-label="Colar e substituir minha resposta" title="Colar e substituir minha resposta"><SmallTalkIcon name="paste"/></button>
              {Object.prototype.hasOwnProperty.call(undoAnswersRef.current, current.id) && <button type="button" className="small-talk-presentation-action" onClick={undoAnswerReplacement} aria-label="Desfazer última substituição da resposta" title="Desfazer última substituição"><SmallTalkIcon name="restart"/></button>}
              <button type="button" className="small-talk-presentation-action" onClick={startEditor} disabled={editingQuestion} aria-label="Editar resposta" title="Editar resposta"><SmallTalkIcon name="edit"/></button>
            </div>}
          </div>
          {editing ? <div className="small-talk-presentation-editor">
            <textarea aria-label="Editar minha resposta" value={draft} onChange={event => { setDraft(event.target.value); setFeedback(''); }} rows={7} autoFocus style={{ fontSize: 'var(--small-talk-presentation-font)' }}/>
            <div className="small-talk-presentation-editor-actions">
              <button type="button" onClick={pasteAnswer}><SmallTalkIcon name={pasteSuccess ? 'check' : 'paste'}/> Colar</button>
              <button type="button" onClick={resetEditor}>Cancelar</button>
              <button type="button" onClick={saveEditor}><SmallTalkIcon name="check"/> Salvar</button>
            </div>
          </div> : current.answer.trim() ? <p className="small-talk-presentation-answer">{current.answer}</p> : <p className="small-talk-presentation-empty">Esta pergunta ainda não tem uma resposta definida.</p>}
          {feedback && <p className="small-talk-presentation-feedback" role="status">{feedback}</p>}
          </>}
        </div>
      </main>
      {pendingReplacement && pendingReplacement.id === current.id && <div className="small-talk-paste-confirm-backdrop">
        <section className="small-talk-paste-confirm" onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); setPendingReplacement(null); } }} role="alertdialog" aria-modal="true" aria-labelledby="small-talk-paste-confirm-title" aria-describedby="small-talk-paste-confirm-description">
          <h2 id="small-talk-paste-confirm-title">Substituir minha resposta?</h2>
          <p id="small-talk-paste-confirm-description">O texto da área de transferência substituirá integralmente a resposta atual desta pergunta e será salvo imediatamente.</p>
          <div className="small-talk-paste-confirm-actions">
            <button type="button" autoFocus onClick={() => setPendingReplacement(null)}>Cancelar</button>
            <button type="button" onClick={confirmPasteReplacement}>Confirmar substituição</button>
          </div>
        </section>
      </div>}
      {pendingReportOpen && <div className="small-talk-pending-report-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closePendingReport(); }}>
        <section className="small-talk-pending-report" role="dialog" aria-modal="true" aria-labelledby="small-talk-pending-report-title">
          <header className="small-talk-pending-report-header">
            <h2 id="small-talk-pending-report-title">Pendências do Small Talk</h2>
            <button type="button" onClick={closePendingReport} aria-label="Fechar relatório" title="Fechar relatório"><SmallTalkIcon name="close"/></button>
          </header>
          <p>Somente tópicos com respostas pendentes · Faltam / Total</p>
          {pendingReportLoading ? <p role="status">Carregando pendências de todos os tópicos...</p> :
            pendingReportError ? <p role="alert">{pendingReportError}</p> :
            pendingTopics.length === 0 ? <p role="status">Parabéns! Todos os tópicos possuem respostas.</p> :
            <>
              <ul className="small-talk-pending-report-list">
                {pendingTopics.map(topic => <li key={topic.id}><span>{topic.title}</span><strong>{topic.missing} / {topic.total}</strong></li>)}
              </ul>
              <p className="small-talk-pending-report-total">Total de respostas pendentes: <strong>{pendingTopics.reduce((sum, topic) => sum + topic.missing, 0)}</strong></p>
            </>}
        </section>
      </div>}
      {navigation && <nav className="small-talk-presentation-navigation" aria-label="Navegação entre perguntas">
        <button type="button" onClick={() => requestNavigate(-1)} disabled={visiblePosition <= 0} aria-label="Pergunta anterior" title="Previous">
          <SmallTalkIcon name="arrow-left"/> <span>Previous</span>
        </button>
        <span className="small-talk-presentation-position" aria-live="polite">{noAnsweredQuestions ? 0 : visiblePosition + 1} / {eligibleIndices.length}</span>
        <button type="button" onClick={() => requestNavigate(1)} disabled={visiblePosition < 0 || visiblePosition >= eligibleIndices.length - 1} aria-label="Próxima pergunta" title="Next">
          <span>Next</span> <SmallTalkIcon name="arrow-right"/>
        </button>
      </nav>}
    </div>, document.body
  );
}
