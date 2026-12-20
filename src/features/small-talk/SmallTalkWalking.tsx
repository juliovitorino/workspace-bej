import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import type { SmallTalkItem, SmallTalkWalkingSettings } from '../../types/smallTalk';
import { SmallTalkIcon } from './SmallTalkIcon';
import { PresentationStudyClock } from '../../components/PresentationStudyClock';
import { SmallTalkPresentation, type SmallTalkPresentationData, type SmallTalkPendingTopic } from './SmallTalkPresentation';
import { getSmallTalkActiveAnswer, readAnswerOverrides, saveAnswerOverride } from './smallTalkAnswerOverrides';
import { readQuestionOverrides, saveQuestionOverride } from './smallTalkQuestionOverrides';
import { speakStudyAudio } from '../study/studyAudio';
import { MAX_WALKING_REPEATS, SMALL_TALK_WALKING_PROGRESS_KEY, saveLocalJson, readLocalJson } from './smallTalkPreferences';

interface Props {
  items: SmallTalkItem[];
  questionNumbers: Record<string, number>;
  topicTitles: Record<string, string>;
  settings: SmallTalkWalkingSettings;
  onRepeatCountChange: (count: number) => boolean;
  onExit: () => void;
  onComplete?: (hadSkippedQuestions: boolean) => void;
  onStudyState?: (active: boolean, mode: 'manual' | 'walking') => void;
  onWalkingChange?: (active: boolean) => void;
  onAnswerSaved?: () => void;
  onLoadPendingReport?: () => Promise<SmallTalkPendingTopic[]>;
}

type Phase = 'idle' | 'question' | 'thinking' | 'answer' | 'between' | 'paused' | 'complete' | 'error';
interface Progress { itemId: string; repetition: number; completed: number; updatedAt: string }

function speakNow(text: string, onEnd: () => void, onError: () => void): () => void {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    onError(); return () => undefined;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.95;
  const voice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith('en-us'));
  if (voice) utterance.voice = voice;
  utterance.onend = onEnd;
  utterance.onerror = onError;
  speakStudyAudio(utterance);
  return () => { utterance.onend = utterance.onerror = null; window.speechSynthesis.cancel(); };
}

export function SmallTalkWalking({ items, questionNumbers, topicTitles, settings, onRepeatCountChange, onExit, onComplete, onStudyState, onWalkingChange, onAnswerSaved, onLoadPendingReport }: Props) {
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [index, setIndex] = useState(0);
  const [repetition, setRepetition] = useState(0);
  // Keep the current audio and timers alive. Only the next transition reads the new limit.
  const repeatLimit = useRef(settings.repeatCount);
  useLayoutEffect(() => { repeatLimit.current = settings.repeatCount; }, [settings.repeatCount]);
  const [repeatSaveFailed, setRepeatSaveFailed] = useState(false);
  const nextRepeatCount = settings.repeatCount % MAX_WALKING_REPEATS + 1;
  const repeatLabel = `Repetições por pergunta: ${settings.repeatCount}. Alterar para ${nextRepeatCount}`;
  const [completed, setCompleted] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState('');
  const [hasOriginal, setHasOriginal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [presentation, setPresentation] = useState<SmallTalkPresentationData | null>(null);
  const [presentationStartIndex, setPresentationStartIndex] = useState(0);
  const [answerDraft, setAnswerDraft] = useState('');
  const [editError, setEditError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [pasteMessage, setPasteMessage] = useState('');
  const [pendingHelpVisible, setPendingHelpVisible] = useState(false);
  const [answerReveal, setAnswerReveal] = useState<{ id: string; visible: boolean }>({ id: '', visible: false });
  const [answerFontSize, setAnswerFontSize] = useState(20);
  const pendingHelpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const [thinkingRemainingMs, setThinkingRemainingMs] = useState<number | null>(null);
  const thinkingDeadline = useRef<number | null>(null);
  const thinkingRemainingRef = useRef<number | null>(null);
  const resumeThinking = useRef(false);
  const skipped = useRef(0);
  const completionAnnounced = useRef(false);
  const cancelCurrent = useRef<() => void>(() => undefined);
  const wakeLock = useRef<{ release(): Promise<void> } | null>(null);
  const current = items[index];
  const topicHeadingRef = useRef<HTMLHeadingElement>(null);
  const expandedAnswerRef = useRef<HTMLDivElement>(null);
  const answerRevealRef = useRef(answerReveal);
  answerRevealRef.current = answerReveal;

  function scrollToWalkingTarget(target: HTMLElement | null) {
    if (!target) return;
    target.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start'
    });
  }

  function dismissPendingHelp() {
    if (pendingHelpTimer.current !== null) clearTimeout(pendingHelpTimer.current);
    pendingHelpTimer.current = null;
    setPendingHelpVisible(false);
  }

  function showPendingHelp() {
    if (pendingHelpTimer.current !== null) clearTimeout(pendingHelpTimer.current);
    setPendingHelpVisible(true);
    pendingHelpTimer.current = setTimeout(() => {
      pendingHelpTimer.current = null;
      setPendingHelpVisible(false);
    }, 4000);
  }

  useEffect(() => {
    dismissPendingHelp();
    return () => {
      if (pendingHelpTimer.current !== null) clearTimeout(pendingHelpTimer.current);
      pendingHelpTimer.current = null;
    };
  }, [current?.id]);

  useEffect(() => {
    if (!started || !current) return;
    // Show the topic and spoken question at the start of every repetition.
    const frame = window.requestAnimationFrame(() => {
      scrollToWalkingTarget(topicHeadingRef.current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [started, current?.id, repetition]);

  function stopAudio() { generation.current++; cancelCurrent.current(); cancelCurrent.current = () => undefined; window.speechSynthesis?.cancel(); }

  useEffect(() => {
    onWalkingChange?.(true);
    return () => { stopAudio(); onStudyState?.(false, 'walking'); onWalkingChange?.(false); void wakeLock.current?.release().catch(() => undefined); };
  }, []);

  useEffect(() => {
    if (!settings.keepScreenAwake || !started || paused) return;
    let done = false;
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
    void nav.wakeLock?.request('screen').then(lock => { if (done) void lock.release(); else wakeLock.current = lock; }).catch(() => undefined);
    return () => { done = true; void wakeLock.current?.release().catch(() => undefined); wakeLock.current = null; };
  }, [settings.keepScreenAwake, started, paused]);

  useEffect(() => {
    onStudyState?.(started && !paused && phase !== 'complete' && phase !== 'error', 'walking');
  }, [started, paused, phase]);

  useEffect(() => {
    if (!current) { setPhase('complete'); return; }
    try {
      const local = getSmallTalkActiveAnswer(current.id, window.localStorage);
      const overrides = readAnswerOverrides(window.localStorage);
      const active = Object.prototype.hasOwnProperty.call(overrides, current.id)
        ? overrides[current.id].text ?? '' : current.answer?.text || local;
      setHasOriginal(!!active);
    }
    catch { setHasOriginal(false); }
  }, [current?.id]);

  useEffect(() => {
    if (!started || paused || !current || phase === 'complete' || phase === 'error') return;
    let cancelled = false;
    const myGeneration = ++generation.current;
    const live = () => !cancelled && myGeneration === generation.current;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wait = (ms: number, then: () => void) => {
      timer = setTimeout(() => { if (live()) then(); }, ms);
    };
    const speak = (text: string, onEnd: () => void, onError: () => void) => {
      const start = () => { cancelCurrent.current = speakNow(text, onEnd, onError); };
      if (settings.speechDelayMs > 0) wait(settings.speechDelayMs, start);
      else start();
    };
    const startThinking = (then: () => void) => {
      const duration = resumeThinking.current && thinkingRemainingRef.current !== null
        ? thinkingRemainingRef.current
        : Math.max(0, settings.pauseAfterQuestionSeconds * 1000);
      resumeThinking.current = false;
      thinkingRemainingRef.current = duration;
      thinkingDeadline.current = Date.now() + duration;
      setThinkingRemainingMs(duration);
      setPhase('thinking');
      wait(duration, () => {
        thinkingDeadline.current = null;
        thinkingRemainingRef.current = null;
        setThinkingRemainingMs(null);
        then();
      });
    };
    const next = () => {
      if (!live()) return;
      if (repetition + 1 < repeatLimit.current) setRepetition(repetition + 1);
      else {
        setCompleted(completed + 1);
        setRepetition(0);
        if (index + 1 < items.length) setIndex(index + 1);
        else setPhase('complete');
      }
    };
    const playAnswer = () => {
      if (!live()) return;
      let original: string[] = [];
      try {
        const local = getSmallTalkActiveAnswer(current.id, window.localStorage);
        const overrides = readAnswerOverrides(window.localStorage);
        const active = Object.prototype.hasOwnProperty.call(overrides, current.id)
          ? overrides[current.id].text ?? '' : current.answer?.text || local;
        original = [active].filter(Boolean);
      }
      catch { /* original opcional quando storage indisponível */ }
      if (!settings.playDefaultAnswer || !original.length) {
        setPhase('between'); wait(settings.pauseBetweenRepetitionsSeconds * 1000, next); return;
      }
      setPhase('answer');
      speak(original.join(' '), () => {
        if (live()) { setPhase('between'); wait(settings.pauseBetweenRepetitionsSeconds * 1000, next); }
      }, () => { if (live()) { setError('Não foi possível reproduzir a resposta.'); setPhase('error'); } });
    };
    if (resumeThinking.current) {
      startThinking(playAnswer);
    } else {
      thinkingDeadline.current = null;
      thinkingRemainingRef.current = null;
      setThinkingRemainingMs(null);
      setPhase('question');
      speak(current.question?.text ?? '', () => {
        if (!live()) return;
        startThinking(playAnswer);
        // Wait for the question's actual speech-end event, not a fixed delay.
        // Only reveal/scroll when the learner has chosen to keep an answer open.
        if (answerRevealRef.current.visible) {
          window.requestAnimationFrame(() => {
            if (live() && !paused && expandedAnswerRef.current) scrollToWalkingTarget(expandedAnswerRef.current);
          });
        }
      }, () => { if (live()) { setError('Falha na síntese de voz. Verifique o áudio do navegador.'); setPhase('error'); } });
    }
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      cancelCurrent.current();
      cancelCurrent.current = () => undefined;
      window.speechSynthesis?.cancel();
    };
  }, [started, paused, index, repetition, settings.playDefaultAnswer, settings.pauseAfterQuestionSeconds, settings.pauseBetweenRepetitionsSeconds, settings.speechDelayMs]);

  useEffect(() => {
    if (!started || paused || phase !== 'thinking' || thinkingDeadline.current === null) return;
    const update = () => setThinkingRemainingMs(Math.max(0, (thinkingDeadline.current ?? Date.now()) - Date.now()));
    update();
    const interval = window.setInterval(update, 100);
    return () => window.clearInterval(interval);
  }, [started, paused, phase, index, repetition]);

  useEffect(() => {
    if (!started || !current) return;
    try { saveLocalJson(SMALL_TALK_WALKING_PROGRESS_KEY, { itemId: current.id, repetition, completed, updatedAt: new Date().toISOString() } satisfies Progress); }
    catch { /* não bloquear a caminhada */ }
  }, [started, current?.id, repetition, completed]);

  useEffect(() => {
    if (!started || phase !== "complete" || completed !== items.length || items.length === 0 || completionAnnounced.current) return;
    // One celebration per finished session, even if questions were skipped.
    // The guard prevents duplicate events when the parent rerenders.
    completionAnnounced.current = true;
    onComplete?.(skipped.current > 0);
  }, [started, phase, completed, items.length, onComplete]);

  function activeAnswer() {
    if (!current) return '';
    const overrides = readAnswerOverrides(window.localStorage);
    return Object.prototype.hasOwnProperty.call(overrides, current.id)
      ? overrides[current.id].text ?? ''
      : current.answer?.text || getSmallTalkActiveAnswer(current.id, window.localStorage);
  }
  function openAnswerEditor() {
    if (!paused || !current) return;
    try {
      setAnswerDraft(activeAnswer());
      setEditError('');
      setPasteMessage('');
      setEditing(true);
    } catch { setEditError('Não foi possível carregar a resposta.'); }
  }
  function saveAnswerEditor() {
    if (!current) return;
    if (!answerDraft.trim()) { setEditError('Digite uma resposta antes de salvar.'); return; }
    try {
      saveAnswerOverride(current.id, answerDraft.trim(), current.answer?.text, window.localStorage);
      setHasOriginal(true);
      dismissPendingHelp();
      setEditing(false);
      setEditError('');
      onAnswerSaved?.();
    } catch { setEditError('Não foi possível salvar a resposta no armazenamento local.'); }
  }
  async function copyQuestion() {
    if (!current?.question?.text) return;
    try {
      await navigator.clipboard.writeText(current.question.text);
      setCopyMessage('Pergunta copiada!');
    } catch { setCopyMessage('Não foi possível copiar. Verifique a permissão do navegador.'); }
  }
  function presentationItemAt(position: number): SmallTalkPresentationData {
    const item = items[position];
    const overrides = readAnswerOverrides(window.localStorage);
    const answer = Object.prototype.hasOwnProperty.call(overrides, item.id)
      ? overrides[item.id].text ?? ''
      : item.answer?.text || getSmallTalkActiveAnswer(item.id, window.localStorage);
    return {
      id: item.id,
      question: readQuestionOverrides(window.localStorage)[item.id]?.text ?? item.question?.text ?? '',
      answer,
      number: String(questionNumbers[item.id] ?? '—'),
      topic: topicTitles[item.id] || item.source?.section || 'Small Talk'
    };
  }
  function openPresentation() {
    if (!current || editing) return;
    // Stop current speech/timers before opening. Closing does not resume the
    // exercise automatically, preserving the current question and repetition.
    if (!paused && phase === 'thinking' && thinkingDeadline.current !== null) {
      const remaining = Math.max(0, thinkingDeadline.current - Date.now());
      thinkingRemainingRef.current = remaining;
      setThinkingRemainingMs(remaining);
      resumeThinking.current = true;
    }
    stopAudio();
    setPaused(true);
    setPhase('paused');
    setPresentationStartIndex(index);
    setPresentation(presentationItemAt(index));
  }
  function openGoogleTranslate() {
    if (!current?.question?.text?.trim()) return;
    let answer = '';
    try { answer = activeAnswer().trim(); } catch { /* Translate the question even if storage is unavailable. */ }
    const text = [current.question.text.trim(), answer].filter(Boolean).join('\n\n');
    const url = new URL('https://translate.google.com/');
    url.searchParams.set('sl', 'en');
    url.searchParams.set('tl', 'pt');
    url.searchParams.set('text', text);
    url.searchParams.set('op', 'translate');
    // Synchronous user gesture keeps Safari's new-tab permission intact.
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
  }
  async function pasteAnswer() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { setPasteMessage('A área de transferência está vazia.'); return; }
      setAnswerDraft(text);
      setPasteMessage('Texto colado.');
    } catch { setPasteMessage('Use a opção Colar do teclado para inserir o texto.'); }
  }
  function clearThinkingCountdown() {
    resumeThinking.current = false;
    thinkingDeadline.current = null;
    thinkingRemainingRef.current = null;
    setThinkingRemainingMs(null);
  }
  function restart() { clearThinkingCountdown(); setEditing(false); skipped.current = 0; completionAnnounced.current = false; stopAudio(); setStarted(false); setPaused(false); setIndex(0); setRepetition(0); setCompleted(0); setError(''); setPhase('idle'); }
  function skip() { if (editing) return; clearThinkingCountdown(); skipped.current += 1; stopAudio(); setRepetition(0); setCompleted(v => v + 1); if (index === items.length - 1) setPhase('complete'); else setIndex(v => v + 1); }
  function togglePause() {
    if (editing) return;
    if (!paused && phase === 'thinking' && thinkingDeadline.current !== null) {
      const remaining = Math.max(0, thinkingDeadline.current - Date.now());
      thinkingRemainingRef.current = remaining;
      setThinkingRemainingMs(remaining);
      resumeThinking.current = true;
    }
    stopAudio();
    setPaused(value => !value);
    setPhase('paused');
    setCopyMessage('');
  }
  const remainingSeconds = Math.ceil((thinkingRemainingMs ?? 0) / 1000);
  const remainingLabel = `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const previous = readLocalJson<Progress | null>(SMALL_TALK_WALKING_PROGRESS_KEY, null);
  // Keep the learner's expanded-answer preference across automatic question changes.
  const answerVisible = !!current && answerReveal.visible;
  let revealedAnswer = '';
  if (answerVisible) {
    try { revealedAnswer = activeAnswer().trim(); } catch { /* Storage unavailable: do not disrupt walking. */ }
  }

  return <section className="small-talk-walk" aria-label="Small Talk — modo caminhada">
    <header><h2>🚶 Small Talk — Modo Caminhada</h2><p>Responda em voz alta. Nenhum áudio da sua voz é gravado.</p></header>
    <p><strong>{completed} / {items.length}</strong> perguntas · Repetição <strong>{Math.min(repetition + 1, settings.repeatCount)} / {settings.repeatCount}</strong></p>
    {started && <div className="small-talk-walk-study-clock"><PresentationStudyClock active={!paused && phase !== "complete" && phase !== "error"} context="caminhada" enlargeOnTap /></div>}
    {current && <h2 ref={topicHeadingRef} className="small-talk-walk-topic">{topicTitles[current.id] || current.source?.section || "Small Talk"}</h2>}
    <h3>{current ? <><span className="small-talk-print-number" aria-label={`Pergunta ${questionNumbers[current.id] ?? '?'} no material impresso`}>{questionNumbers[current.id] ?? '?'}. </span>{current.question?.text}{!hasOriginal && <button type="button" className="small-talk-answer-indicator is-pending small-talk-walk-answer-indicator" onClick={showPendingHelp} aria-label="Esta pergunta está sem resposta. Toque para saber mais" aria-expanded={pendingHelpVisible} aria-controls="small-talk-walk-pending-help" title="Sem resposta">!</button>}</> : 'Treino concluído!'}</h3>
    {pendingHelpVisible && !hasOriginal && current && <p id="small-talk-walk-pending-help" className="small-talk-walk-pending-help" role="status">Esta pergunta ainda não tem uma resposta definida.</p>}
    <p role="status">{phase === 'question' ? '🔊 Pergunta' : phase === 'thinking' ? '🎤 Sua vez de responder em voz alta' : phase === 'answer' ? '🔊 Resposta ativa' : phase === 'between' ? 'Próxima repetição' : phase === 'paused' ? 'Pausado' : phase === 'complete' ? 'Sessão concluída' : phase === 'error' ? 'Erro de áudio' : 'Pronto para começar'}</p>
    {started && current && (phase === 'thinking' || (paused && resumeThinking.current)) && thinkingRemainingMs !== null && <div className="small-talk-walk-countdown" role="timer" aria-label={`Tempo restante para responder: ${Math.ceil(thinkingRemainingMs / 1000)} segundos`}>
      <div className="small-talk-walk-countdown-heading"><span>🎤 Tempo para responder</span><strong>{remainingLabel}</strong></div>
      <div className="small-talk-walk-countdown-track" role="progressbar" aria-label="Tempo restante" aria-valuemin={0} aria-valuemax={Math.max(1, settings.pauseAfterQuestionSeconds)} aria-valuenow={Math.ceil(thinkingRemainingMs / 1000)}>
        <div className="small-talk-walk-countdown-fill" style={{ width: `${Math.min(100, Math.max(0, thinkingRemainingMs / Math.max(1, settings.pauseAfterQuestionSeconds * 1000) * 100))}%` }}/>
      </div>
    </div>}
    {settings.playDefaultAnswer && !hasOriginal && <p className="warning-banner">Esta pergunta não possui resposta ativa; será feita apenas a pausa para resposta espontânea.</p>}
    {error && <p role="alert">{error}</p>}
    {!started && phase !== 'complete' && <button className="primary-button" type="button" onClick={() => { setStarted(true); setPhase('question'); }}><SmallTalkIcon name="play"/> Iniciar</button>}
    {started && phase !== 'complete' && <div className="small-talk-actions small-talk-walk-controls" role="group" aria-label="Controles do modo caminhada">
      <button type="button" className="secondary-button small-talk-walk-icon-button"
        aria-label={repeatLabel} title={repeatLabel}
        onClick={() => setRepeatSaveFailed(!onRepeatCountChange(nextRepeatCount))}>
        <svg aria-hidden="true" viewBox="0 0 32 32" width="30" height="30" style={{ width: 30, height: 30 }}>
          <path d="M4 15v-3a6 6 0 0 1 6-6h15m-4-4 4 4-4 4M28 17v3a6 6 0 0 1-6 6H7m4 4-4-4 4-4"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <text x="16" y="21" textAnchor="middle" fill="currentColor" fontSize="14" fontWeight="bold">{settings.repeatCount}</text>
        </svg>
      </button>
      {!answerVisible && <>
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={togglePause} disabled={editing} aria-label={paused ? 'Continuar' : 'Pausar'} title={paused ? 'Continuar' : 'Pausar'}><SmallTalkIcon name={paused ? 'play' : 'pause'}/></button>
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={skip} disabled={editing} aria-label="Pular pergunta" title="Pular pergunta"><SmallTalkIcon name="skip"/></button>
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={restart} disabled={editing} aria-label="Recomeçar" title="Recomeçar"><SmallTalkIcon name="restart"/></button>
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={() => { void copyQuestion(); }} aria-label="Copiar pergunta atual" title="Copiar pergunta atual"><SmallTalkIcon name="copy"/></button>
      {paused && <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={openAnswerEditor} disabled={editing} aria-label="Editar resposta atual" title="Editar resposta atual"><SmallTalkIcon name="edit"/></button>}
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={openPresentation} disabled={editing} aria-label="Apresentar pergunta e resposta em tela ampliada" title="Apresentar pergunta e resposta"><SmallTalkIcon name="presentation"/></button>
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={openGoogleTranslate} aria-label="Traduzir pergunta e resposta no Google Tradutor" title="Abrir Google Tradutor"><SmallTalkIcon name="translate"/></button>
      </>}
      {answerVisible && <>
        <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={() => setAnswerFontSize(value => Math.max(14, value - 2))} disabled={answerFontSize <= 14} aria-label="Diminuir fonte da resposta" title="Diminuir fonte da resposta"><SmallTalkIcon name="font-decrease"/></button>
        <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={() => setAnswerFontSize(value => Math.min(42, value + 2))} disabled={answerFontSize >= 42} aria-label="Aumentar fonte da resposta" title="Aumentar fonte da resposta"><SmallTalkIcon name="font-increase"/></button>
      </>}
      <button type="button" className="secondary-button small-talk-walk-icon-button" onClick={() => { if (!current || !hasOriginal) return; setAnswerReveal(previous => ({ id: current.id, visible: !previous.visible })); }} disabled={!hasOriginal} aria-pressed={answerVisible} aria-controls="small-talk-walk-revealed-answer" aria-label={answerVisible ? "Ocultar resposta cadastrada" : "Mostrar resposta cadastrada"} title={!hasOriginal ? "Sem resposta cadastrada" : answerVisible ? "Ocultar resposta" : "Mostrar resposta"}><SmallTalkIcon name={answerVisible ? "eye-off" : "eye"}/></button>
    </div>}
    {answerVisible && revealedAnswer && <div ref={expandedAnswerRef} id="small-talk-walk-revealed-answer" className="small-talk-walk-revealed-answer" aria-label="Minha resposta cadastrada"><strong>Minha resposta</strong><p style={{ fontSize: `${answerFontSize}px` }}>{revealedAnswer}</p></div>}
    {repeatSaveFailed && <p role="alert">A alteração vale para esta sessão, mas não foi salva no dispositivo.</p>}
    {copyMessage && <p role="status" className="small-talk-walk-feedback">{copyMessage}</p>}
    {editing && paused && <div className="small-talk-walk-editor">
      <label htmlFor="small-talk-walk-answer">Editar resposta da pergunta atual</label>
      <textarea id="small-talk-walk-answer" rows={6} value={answerDraft} onChange={event => setAnswerDraft(event.currentTarget.value)} autoFocus />
      <div className="small-talk-actions">
        <button type="button" className="secondary-button" onClick={() => { void pasteAnswer(); }}><SmallTalkIcon name="paste"/> Colar</button>
        <button type="button" className="secondary-button" onClick={() => { setEditing(false); setEditError(''); }}>Cancelar</button>
        <button type="button" className="primary-button" onClick={saveAnswerEditor}><SmallTalkIcon name="check"/> Salvar</button>
      </div>
      {pasteMessage && <p role="status">{pasteMessage}</p>}
      {editError && <p role="alert">{editError}</p>}
    </div>}
    {phase === 'complete' && <p>Você praticou {completed} perguntas nesta sessão.</p>}
    {!started && previous && <p className="settings-dialog-help">Última posição registrada: {previous.completed} perguntas concluídas. Este MVP recomeça do início por segurança.</p>}
    <button type="button" className="secondary-button" onClick={() => { stopAudio(); onExit(); }}>Voltar ao Small Talk</button>
    {presentation && <SmallTalkPresentation onLoadPendingReport={onLoadPendingReport} data={presentation} onClose={() => setPresentation(null)} onSaveAnswer={(id, answer) => { const item = items.find(candidate => candidate.id === id); saveAnswerOverride(id, answer, item?.answer?.text, window.localStorage); setPresentation(previous => previous ? { ...previous } : null); onAnswerSaved?.(); }} onSaveQuestion={(id, question) => { const item = items.find(candidate => candidate.id === id); saveQuestionOverride(id, question, item?.question?.text, window.localStorage); setPresentation(previous => previous ? { ...previous } : null); onAnswerSaved?.(); }} navigation={{ count: items.length, initialIndex: presentationStartIndex, getItem: presentationItemAt }} />}
  </section>;
}
