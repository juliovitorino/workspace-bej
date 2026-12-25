import { SmallTalkTeleprompter } from './SmallTalkTeleprompter';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SmallTalkPresentation, type SmallTalkPresentationData, type SmallTalkPendingTopic } from './SmallTalkPresentation';
import { AUTHOR_MODE_CHANGED, isAuthorMode } from '../../utils/authorMode';
import { AI_PROVIDER_CHANGED_EVENT, aiAssetPath, getAIProvider, type AIProvider } from '../../config/aiProvider';
import { buildSmallTalkAnalysisPrompt } from './smallTalkAiPrompt';
import { loadSmallTalkIndex, loadSmallTalkTopic, loadSmallTalkItems } from '../../services/smallTalkCatalogService';
import { readSmallTalkPersonalAnswers } from '../../services/smallTalkPersonalAnswersService';
import type { SmallTalkItem, SmallTalkTopic, SmallTalkTopicIndexEntry, SmallTalkWalkingSettings } from '../../types/smallTalk';
import { SPEECH_DELAY, MAX_WALKING_REPEATS, normalizeWalkingRepeats, readLocalJson, readWalkingSettings, saveLocalJson, SMALL_TALK_FAVORITES_KEY, SMALL_TALK_WALKING_SETTINGS_KEY } from './smallTalkPreferences';
import { SmallTalkWalking } from './SmallTalkWalking';
import { SmallTalkIcon } from './SmallTalkIcon';
import { ShareStudyButton, studyShareText } from '../../components/ShareStudyButton';
import { createStudyDeepLink, type StudyDeepLink } from '../../utils/studyDeepLink';
import type { StudentLanguage } from '../../config/languages';
import { GoogleTranslateIcon } from '../../components/GoogleTranslateIcon';
import { printableSmallTalkItems, smallTalkPrintNumbers, nextSmallTalkCardOrder } from './smallTalkPrintOrder';
import { SMALL_TALK_CARD_ORDER_KEY, readCardOrders, saveCardOrders, updateCardOrder } from './smallTalkCardOrderStorage';
import { beginAnswerEdit, changeAnswerEdit, undoAnswerEdit, redoAnswerEdit } from './smallTalkAnswerEditHistory';
import { celebrateAchievement, celebrateCompletedSession } from '../../utils/achievements';
import { readAnswerOverrides, saveAnswerOverride, restoreOriginalAnswer, pruneRedundantAnswerOverrides } from './smallTalkAnswerOverrides';
import { readQuestionOverrides, saveQuestionOverride, restoreOriginalQuestion, pruneRedundantQuestionOverrides } from './smallTalkQuestionOverrides';
import { createCustomItem, duplicateCustomItem, isCustomItems, mergeCustomItems, readCustomItems, setCustomItemDeleted, writeCustomItems, type CustomSmallTalkItems } from './smallTalkCustomItems';

interface Props {
  onRecord?:(input:import("../recording/scripts").PracticeRecording)=>void;
  onStudyState?: (active: boolean, mode: 'manual' | 'walking') => void;
  onWalkingChange?: (active: boolean) => void;
  deepLink?: StudyDeepLink;
  sourceLanguage?: StudentLanguage;
  language?: StudentLanguage;
}

type OccurrenceFilter = 'all' | 'zero' | 'low' | 'medium' | 'high';
type OccurrenceSort = 'manual' | 'most' | 'least';
const OCCURRENCES_KEY = 'bej:small-talk:hellotalk-occurrences:v1';
const CONVERSATION_BOOK_KEY = 'bej:small-talk:conversation-book:v1';

type LevelFilter = 'all' | 'unclassified' | 'a1' | 'a2' | 'b1' | 'b2' | 'c1';
const levelOptions: LevelFilter[] = ['all', 'unclassified', 'a1', 'a2', 'b1', 'b2', 'c1'];

// Normalização apenas visual: preserva sourceTitle e IDs do catálogo JSON.
function topicDisplayName(title: string): string {
  const lowerCaseWords = new Set(['and', 'or', 'of', 'the', 'a', 'an', 'to', 'in', 'on', 'for']);
  return title.trim().toLocaleLowerCase('en-US').replace(/\p{L}+/gu, (word, position) => {
    if (position > 0 && lowerCaseWords.has(word)) return word;
    return word.charAt(0).toLocaleUpperCase('en-US') + word.slice(1);
  });
}
const topicSorter = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true });


const ALL_TOPICS = '*';
const ALL_TOPICS_LABELS: Record<string, string> = {
  'pt-BR': '* - Todos os tópicos',
  'en-US': '* - All topics',
  'es-ES': '* - Todos los temas',
  'fr-FR': '* - Tous les sujets'
};

export function SmallTalkPage({ onRecord, onStudyState, onWalkingChange, deepLink, sourceLanguage = "pt-BR", language = "en-US" }: Props) {
  const [authorMode, setAuthorMode] = useState(isAuthorMode);
  useEffect(() => {
    const refreshAuthorMode = () => setAuthorMode(isAuthorMode());
    window.addEventListener(AUTHOR_MODE_CHANGED, refreshAuthorMode);
    window.addEventListener('storage', refreshAuthorMode);
    return () => {
      window.removeEventListener(AUTHOR_MODE_CHANGED, refreshAuthorMode);
      window.removeEventListener('storage', refreshAuthorMode);
    };
  }, []);
  const [aiProvider, setAiProvider] = useState<AIProvider>(getAIProvider);
  const [aiMessage, setAiMessage] = useState('');
  const [aiManualPrompt, setAiManualPrompt] = useState('');
  const [geminiPrompt, setGeminiPrompt] = useState('');
  const [preparedAIProvider, setPreparedAIProvider] = useState<AIProvider>('gemini');
  const [geminiCopied, setGeminiCopied] = useState(false);
  const [geminiCopyError, setGeminiCopyError] = useState('');
  useEffect(() => {
    const sync = () => setAiProvider(getAIProvider());
    window.addEventListener(AI_PROVIDER_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(AI_PROVIDER_CHANGED_EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const [topics, setTopics] = useState<SmallTalkTopicIndexEntry[]>([]);
  const [singleTopicId, setTopicId] = useState('');

  const allTopicsLabel = ALL_TOPICS_LABELS[sourceLanguage] ?? ALL_TOPICS_LABELS['pt-BR'];
  const [topicsMenuOpen, setTopicsMenuOpen] = useState(false);
  const [topicsMenuQuery, setTopicsMenuQuery] = useState('');
  const [pendingTopicsOnly, setPendingTopicsOnly] = useState(false);
  const [pendingTopicIds, setPendingTopicIds] = useState<string[] | null>(null);
  const [pendingTopicsError, setPendingTopicsError] = useState('');
  const [topic, setTopic] = useState<SmallTalkTopic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [exactSearch, setExactSearch] = useState(false);
  const [globalTopics, setGlobalTopics] = useState<SmallTalkTopic[]>([]);
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState('');
  const [pendingSearchPresentation, setPendingSearchPresentation] = useState<{ topicId: string; itemId: string } | null>(null);
  const [conversationBook, setConversationBook] = useState(() => {
    try { return window.localStorage.getItem(CONVERSATION_BOOK_KEY) === 'true'; }
    catch { return false; }
  });
  useEffect(() => {
    try { window.localStorage.setItem(CONVERSATION_BOOK_KEY, String(conversationBook)); }
    catch { /* Storage unavailable. */ }
  }, [conversationBook]);
  const groupKey = 'bej:small-talk:topic-group:v1:' + language;
  type Group = { enabled: boolean; ids: string[] };
  const [groups, setGroups] = useState<Record<string, Group>>({});
  const group = useMemo(() => {
    const saved = groups[groupKey] ?? readLocalJson<Partial<Group>>(groupKey, {});
    return {
      enabled: saved?.enabled === true && (!deepLink?.topic || !!groups[groupKey]),
      ids: Array.isArray(saved?.ids) ? saved.ids.filter(id => typeof id === 'string') : []
    };
  }, [groupKey, groups, deepLink?.topic]);
  const [groupQuery, setGroupQuery] = useState('');
  const [groupWarning, setGroupWarning] = useState('');
  const groupMode = group.enabled && !conversationBook;
  const selectableTopics = useMemo(() => pendingTopicsOnly && pendingTopicIds !== null
    ? topics.filter(entry => pendingTopicIds.includes(entry.id))
    : pendingTopicsOnly ? [] : topics, [topics, pendingTopicsOnly, pendingTopicIds]);
  const groupTopics = useMemo(() => selectableTopics.filter(t => group.ids.includes(t.id)), [selectableTopics, group.ids]);
  const selectedChips = useMemo(() => {
    const byId = new Map(groupTopics.map(t => [t.id, t] as const));
    return Array.from(new Set(group.ids)).flatMap(id => byId.get(id) ?? []);
  }, [group.ids, groupTopics]);
  const requestedGroup = groupMode ? groupTopics : null;
  const topicId = groupMode ? ALL_TOPICS : singleTopicId;
  const allTopicsSelected = topicId === ALL_TOPICS;
  const [groupCatalog, setGroupCatalog] = useState<SmallTalkTopic[]>([]);
  const groupCache = useRef(new Map<string, SmallTalkTopic>());
  const groupReady = groupTopics.length === groupCatalog.length &&
    groupTopics.every((t, i) => groupCatalog[i]?.topicId === t.id);

  function changeGroup(enabled: boolean, ids: string[]) {
    const next = { enabled, ids };
    setGroups(current => ({ ...current, [groupKey]: next }));
    try { saveLocalJson(groupKey, next); setGroupWarning(''); }
    catch { setGroupWarning('Não foi possível guardar a seleção neste dispositivo.'); }
  }

  function groupOptions(entries: SmallTalkTopicIndexEntry[]) {
    return entries.map(t => <label key={t.id} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.65rem', minHeight: '44px', cursor: 'pointer' }}>
      <input type="checkbox" style={{ width: '1.2rem', height: '1.2rem', flexShrink: 0 }} checked={group.ids.includes(t.id)}
        onChange={e => changeGroup(true, e.target.checked ? [...group.ids, t.id] : group.ids.filter(id => id !== t.id))} />
      {topicDisplayName(t.sourceTitle)}
    </label>);
  }
  const [level, setLevel] = useState<LevelFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [answerStatusFilter, setAnswerStatusFilter] = useState<'all' | 'pending' | 'answered'>('all');
  const [favorites, setFavorites] = useState<string[]>(() => readLocalJson<string[]>(SMALL_TALK_FAVORITES_KEY, []));
  const [settings, setSettings] = useState<SmallTalkWalkingSettings>(readWalkingSettings);
  const [walking, setWalking] = useState(false);
  const [answerVisible, setAnswerVisible] = useState<string[]>([]);
  const [personalAnswers, setPersonalAnswers] = useState<ReturnType<typeof readSmallTalkPersonalAnswers> | null>(null);
  const [privateError, setPrivateError] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [presentation, setPresentation] = useState<SmallTalkPresentationData | null>(null);
  const [presentationItemId, setPresentationItemId] = useState<string | null>(null);
  // Presentation reading, speaking and editing are study activities.
  // Reuse the central tracker; the walking mode owns its own study signal.
  const presentationOpen = presentation !== null;
  useEffect(() => {
    if (!presentationOpen || walking) return;
    onStudyState?.(true, 'manual');
    return () => { onStudyState?.(false, 'manual'); };
  }, [presentationOpen, walking, onStudyState]);

  const [orderingCardId, setOrderingCardId] = useState<string | null>(null);
  const [answerEditHistory, setAnswerEditHistory] = useState(() => beginAnswerEdit(''));
  const draft = answerEditHistory.present;
  const [answerCopyMessage, setAnswerCopyMessage] = useState('');
  const [answerPasteSuccess, setAnswerPasteSuccess] = useState(false);
  const answerPasteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeAnswerEditorRef = useRef<string | null>(null);
  useEffect(() => () => {
    if (answerPasteTimerRef.current !== null) window.clearTimeout(answerPasteTimerRef.current);
  }, []);
  const answerEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const [answerOverrides, setAnswerOverrides] = useState<ReturnType<typeof readAnswerOverrides>>(() => {
    try { return readAnswerOverrides(); } catch { return {}; }
  });
  const [editError, setEditError] = useState('');
  const [questionOverrides, setQuestionOverrides] = useState(() => { try { return readQuestionOverrides(); } catch { return {}; } });
  const [questionEditorId, setQuestionEditorId] = useState<string | null>(null);
  const [questionDraft, setQuestionDraft] = useState('');
  const [copiedQuestionId, setCopiedQuestionId] = useState<string | null>(null);
  const [questionCopyError, setQuestionCopyError] = useState<{ id: string; message: string } | null>(null);
  const questionCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (questionCopyTimerRef.current !== null) window.clearTimeout(questionCopyTimerRef.current);
  }, []);
  const [printMode, setPrintMode] = useState<'both' | 'questions' | null>(null);
  const [backupMessage, setBackupMessage] = useState('');
  const [exportCard, setExportCard] = useState<{ item: SmallTalkItem; json: string } | null>(null);
  const [exportApproved, setExportApproved] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [topicExport, setTopicExport] = useState<{ json: string; count: number; answered: number; edited: number; topicId: string } | null>(null);
  const [topicExportApproved, setTopicExportApproved] = useState(false);
  const [topicExportStatus, setTopicExportStatus] = useState('');
  const [customItems, setCustomItems] = useState<CustomSmallTalkItems>(() => {
    try { return readCustomItems(); } catch { return {}; }
  });
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key && !event.key.startsWith('bej:small-talk:')) return;
      try { setAnswerOverrides(readAnswerOverrides()); } catch { /* retain visible data */ }
      try { setQuestionOverrides(readQuestionOverrides()); } catch { /* retain visible data */ }
      try { setCustomItems(readCustomItems()); } catch { /* retain visible data */ }
      try { setPersonalAnswers(readSmallTalkPersonalAnswers(window.localStorage)); } catch { /* retain visible data */ }
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const [newCardOpen, setNewCardOpen] = useState(false);
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newLevel, setNewLevel] = useState<'a1' | 'a2' | 'b1' | 'b2' | 'c1' | ''>('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [occurrences, setOccurrences] = useState<Record<string, number>>(() => readLocalJson<Record<string, number>>(OCCURRENCES_KEY, {}));
  const [occurrenceFilter, setOccurrenceFilter] = useState<OccurrenceFilter>('all');
  const [occurrenceSort, setOccurrenceSort] = useState<OccurrenceSort>('manual');
  const [occurrenceError, setOccurrenceError] = useState('');
  const [topicOrders, setTopicOrders] = useState(() => readCardOrders());
  useEffect(() => {
    const refreshOrders = (event: StorageEvent) => {
      if (event.key === SMALL_TALK_CARD_ORDER_KEY) setTopicOrders(readCardOrders());
    };
    window.addEventListener('storage', refreshOrders);
    return () => window.removeEventListener('storage', refreshOrders);
  }, []);
  const [orderError, setOrderError] = useState('');
  const [newCardError, setNewCardError] = useState('');
  const [duplicateMessage, setDuplicateMessage] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState<{ kind: 'remove-answer' | 'remove-card'; id: string } | null>(null);
  const [restorePromptId, setRestorePromptId] = useState<string | null>(null);

  const groupOwners = useMemo(() => {
    const owners = new Map<string, string>();
    if (groupMode && groupReady) {
      for (const loaded of groupCatalog) for (const item of loaded.items) owners.set(item.id, loaded.topicId);
      for (const entry of Object.values(customItems)) {
        if (!entry.deleted && groupTopics.some(t => t.id === entry.topicId) && !owners.has(entry.item.id))
          owners.set(entry.item.id, entry.topicId);
      }
    }
    return owners;
  }, [groupMode, groupReady, groupCatalog, groupTopics, customItems]);

  const activeTopicItems = useMemo(() => {
    if (groupMode && !groupReady) return [];
    const published = groupMode ? groupCatalog.flatMap(t => t.items) : topic?.items ?? [];
    const ids = new Set(published.map(item => item.id));
    const local = Object.values(customItems)
      .filter(entry => (groupMode ? groupOwners.has(entry.item.id) : entry.topicId === topicId) && !entry.deleted && !ids.has(entry.item.id))
      .map(entry => entry.item);
    return [...published, ...local].sort((a, b) => a.order - b.order);
  }, [topic, topicId, customItems, groupMode, groupReady, groupCatalog, groupOwners]);

  const orderedTopicItems = useMemo(() => {
    if (groupMode) return groupTopics.flatMap(t => {
      const positions = new Map((topicOrders[t.id]?.ids ?? []).map((id, i) => [id, i]));
      return activeTopicItems.filter(item => groupOwners.get(item.id) === t.id)
        .sort((a, b) => (positions.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (positions.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    });
    const saved = topicOrders[topicId]?.ids ?? [];
    const positions = new Map(saved.map((id, index) => [id, index]));
    return activeTopicItems.slice().sort((a, b) => {
      const ai = positions.get(a.id);
      const bi = positions.get(b.id);
      if (ai === undefined && bi === undefined) return 0;
      if (ai === undefined) return 1;
      if (bi === undefined) return -1;
      return ai - bi;
    });
  }, [activeTopicItems, topicId, topicOrders, groupMode, groupTopics, groupOwners]);

  function moveCard(id: string, direction: -1 | 1) {
    const ids = orderedTopicItems.map(item => item.id);
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    const next = updateCardOrder(topicOrders, topicId, ids);
    try { saveCardOrders(next); setTopicOrders(next); setOrderError(''); }
    catch { setOrderError('Não foi possível salvar a ordem dos cards neste dispositivo.'); }
  }

  function occurrenceCount(id: string): number {
    const value = occurrences[id];
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
  }

  function changeOccurrence(id: string, delta: -1 | 1) {
    const current = occurrenceCount(id);
    const nextCount = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, current + delta));
    if (nextCount === current) return;
    const next = { ...occurrences };
    if (nextCount === 0) delete next[id];
    else next[id] = nextCount;
    try {
      saveLocalJson(OCCURRENCES_KEY, next);
      setOccurrences(next);
      setOccurrenceError('');
    } catch {
      setOccurrenceError('Não foi possível salvar as ocorrências neste dispositivo.');
    }
  }

  function addCard() {
    setNewCardError('');
    if (!topic || topic.topicId !== topicId) { setNewCardError('Aguarde o carregamento do tópico antes de salvar.'); return; }
    if (!newQuestion.trim()) { setNewCardError('Digite a pergunta.'); return; }
    try {
      const nextOrder = Math.max(0, ...activeTopicItems.map(item => item.order)) + 1;
      const updated = createCustomItem(topicId, newQuestion, newAnswer, newLevel || null, nextOrder);
      setCustomItems(updated);
      setNewCardOpen(false); setNewQuestion(''); setNewAnswer(''); setNewLevel('');
      setQuery(''); setLevel('all'); setFavoritesOnly(false); setAnswerStatusFilter('all'); setEditError('');
    } catch (error) {
      setNewCardError(error instanceof Error ? error.message : 'Não foi possível salvar. Verifique o armazenamento local.');
    }
  }
  function duplicateCard(item: SmallTalkItem) {
    setDuplicateMessage('');
    setEditError('');
    if (!topic || topic.topicId !== topicId) { setEditError('Aguarde o carregamento do tópico.'); return; }
    try {
      const nextOrder = nextSmallTalkCardOrder(activeTopicItems);
      const { items, id } = duplicateCustomItem(topicId, item, questionFor(item), answerFor(item), nextOrder);
      setCustomItems(items);
      const orderedIds = orderedTopicItems.map(card => card.id);
      orderedIds.push(id);
      try {
        const next = updateCardOrder(topicOrders, topicId, orderedIds);
        saveCardOrders(next);
        setTopicOrders(next);
        setOrderError('');
        setDuplicateMessage(`Card duplicado! A cópia foi adicionada ao final do tópico, como pergunta ${printableSmallTalkItems(orderedTopicItems, questionFor).length + 1}.`);
      } catch {
        setOrderError('Card duplicado, mas não foi possível salvar a ordenação manual. Ele aparecerá ao final do tópico pela ordem do catálogo.');
        setDuplicateMessage('Card duplicado com sucesso.');
      }
      // Show the new card even when a filter would otherwise hide it.
      setQuery(''); setLevel('all'); setFavoritesOnly(false);
      setOccurrenceFilter('all'); setOccurrenceSort('manual');
      // Wait for React to render the new card after clearing filters, then reveal it.
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        setExpandedCardId(id);
        document.getElementById('small-talk-card-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Não foi possível duplicar o card.');
    }
  }
  function toggleCustomCard(id: string, deleted: boolean) {
    if (deleted) { setPendingConfirmation({ kind: 'remove-card', id }); return; }
    applyCustomCardDeletion(id, deleted);
  }
  function applyCustomCardDeletion(id: string, deleted: boolean) {
    try {
      setCustomItems(setCustomItemDeleted(id, deleted));
      setQuestionEditorId(null); setEditorId(null); setEditError('');
    } catch { setEditError('Não foi possível alterar o card pessoal.'); }
  }

  function questionFor(item: SmallTalkItem) { return questionOverrides[item.id]?.text ?? item.question?.text ?? ''; }
  function itemWithQuestion(item: SmallTalkItem): SmallTalkItem {
    const question = questionFor(item);
    return { ...item, question: item.question ? { ...item.question, text: question,
      audio: item.question.text === question ? item.question.audio : null } : null };
  }
  async function copyQuestion(item: SmallTalkItem) {
    const text = questionFor(item).trim();
    if (!text) return;
    if (questionCopyTimerRef.current !== null) window.clearTimeout(questionCopyTimerRef.current);
    questionCopyTimerRef.current = null;
    setCopiedQuestionId(null);
    setQuestionCopyError(null);

    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch { /* Tenta a cópia alternativa para navegadores com restrições. */ }
    }
    if (!copied) {
      const field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      try {
        field.focus();
        field.select();
        copied = document.execCommand('copy');
      } catch { /* Sem permissão para copiar. */ }
      finally { field.remove(); }
    }
    if (!copied) {
      setQuestionCopyError({ id: item.id, message: 'Não foi possível copiar a pergunta. Verifique as permissões do navegador.' });
      return;
    }
    setCopiedQuestionId(item.id);
    questionCopyTimerRef.current = window.setTimeout(() => {
      setCopiedQuestionId(null);
      questionCopyTimerRef.current = null;
    }, 2000);
  }
  function openQuestionEditor(item: SmallTalkItem) { setQuestionEditorId(item.id); setQuestionDraft(questionFor(item)); setEditError(''); }
  function saveQuestionEditor() {
    if (!questionEditorId || !questionDraft.trim()) { setEditError('Digite uma pergunta.'); return; }
    try { setQuestionOverrides(saveQuestionOverride(questionEditorId, questionDraft, topic?.items.find(item => item.id === questionEditorId)?.question?.text)); setQuestionEditorId(null); setEditError(''); }
    catch { setEditError('Erro ao salvar pergunta no armazenamento local.'); }
  }
  function restoreQuestion(id: string) {
    try { setQuestionOverrides(restoreOriginalQuestion(id)); setQuestionEditorId(null); setEditError(''); }
    catch { setEditError('Erro ao restaurar pergunta.'); }
  }
  async function copyCardText() {
    if (!exportCard) return;
    const text = [questionFor(exportCard.item).trim(), answerFor(exportCard.item).trim()].filter(Boolean).join('\n\n');
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(text); setExportMessage('Pergunta e resposta copiadas!'); return; } catch { /* fallback */ }
    }
    const field = document.createElement('textarea');
    field.value = text; field.style.position = 'fixed'; field.style.opacity = '0';
    document.body.appendChild(field); field.focus(); field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* acesso negado */ }
    field.remove(); setExportMessage(copied ? 'Pergunta e resposta copiadas!' : 'Não foi possível copiar. Verifique as permissões.');
  }
  function printCard(item: SmallTalkItem) {
    const question = questionFor(item).trim();
    const answer = answerFor(item).trim();
    if (!question) return;
    const printedNumber = printNumbers[item.id];
    const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const popup = window.open('', '_blank');
    if (!popup) { setEditError('Permita pop-ups para imprimir este card.'); return; }
    const title = topic?.title ?? 'Small Talk';
    const css = '@page{size:A4;margin:17mm 16mm 17mm 26mm}body{font:12pt/1.55 Arial,sans-serif;color:#111827;background:#fff;margin:0}h1{font-size:20pt;color:#15438f}header{border-bottom:2px solid #1d4ed8;margin-bottom:20px}.qa{break-inside:avoid;page-break-inside:avoid}.q{font-weight:700;color:#154bb2;white-space:pre-wrap}.a{margin:12px 0 0 20px;white-space:pre-wrap}';
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + ' — Pergunta e resposta</title><style>' + css + '</style></head><body><header><h1>' + esc(title) + '</h1><p>Brazilian English Journey — Small Talk</p></header><article class="qa"><div class="q">' + esc((printedNumber ? printedNumber + '. ' : '') + question) + '</div>' +
      (answer ? '<div class="a">' + esc(answer) + '</div>' : '') + '</article></body></html>';
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.addEventListener('afterprint', () => {
      popup.setTimeout(() => { if (!popup.closed) popup.close(); }, 100);
    }, { once: true });
    popup.focus();
    popup.setTimeout(() => {
      if (popup.closed) return;
      popup.focus();
      popup.print();
    }, 350);
  }
  function printTopic(mode: 'both' | 'questions') {
    if (!authorMode || !topic || loading || topic.topicId !== topicId) return;
    const esc = (value: string) => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    const items = printableSmallTalkItems(filtered, questionFor);
    const cards = items.map((item,index) => '<article class="qa"><div class="q">' + (index + 1) + '. ' + esc(questionFor(item)) + '</div>' +
      (mode === 'both' && answerFor(item).trim() ? '<div class="a">' + esc(answerFor(item).trim()) + '</div>' : '') +
      (mode === 'questions' ? '<div class="notes"></div>' : '') + '</article>').join('');
    const popup = window.open('', '_blank');
    if (!popup) { setEditError('Permita pop-ups para imprimir.'); return; }
    const css = '@page{size:A4;margin:17mm 16mm 17mm 26mm}body{font:12pt/1.55 Arial,sans-serif;color:#111827;background:white;margin:0}h1{color:#15438f;font-size:20pt}header{border-bottom:2px solid #1d4ed8;margin-bottom:20px}.qa{break-inside:avoid;page-break-inside:avoid;border-bottom:1px solid #ddd;margin-bottom:16px;padding-bottom:12px}.q{font-weight:700;color:#154bb2;white-space:pre-wrap}.a{margin:8px 0 0 20px;white-space:pre-wrap}.notes{margin:10px 0 0 20px;min-height:54px;border-bottom:1px dotted #999}.print{padding:10px}@media print{.print{display:none}}';
    popup.document.open();popup.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(topic.title) + '</title><style>' + css + '</style></head><body><button class="print" onclick="window.print()">Imprimir / Salvar como PDF</button><header><h1>' + esc(topic.title) + '</h1><p>Brazilian English Journey — ' + (mode === 'both' ? 'Perguntas e respostas' : 'Somente perguntas') + ' — ' + items.length + ' perguntas</p></header>' + cards + '</body></html>');popup.document.close();
    // Aciona o diálogo nativo assim que o documento da nova aba estiver renderizado.
    // O botão no documento continua disponível como alternativa em navegadores restritivos.
    // O evento afterprint ocorre tanto ao imprimir quanto ao cancelar o diálogo.
    // Fechamos somente a aba temporária criada pelo próprio BEJ.
    popup.addEventListener('afterprint', () => {
      popup.setTimeout(() => { if (!popup.closed) popup.close(); }, 100);
    }, { once: true });
    popup.focus();
    popup.setTimeout(() => {
      if (popup.closed) return;
      popup.focus();
      popup.print();
    }, 350);
    setPrintMode(null);
  }
  function prepareTopicExport() {
    if (!topic || loading || topic.topicId !== topicId) return;
    // Todos os itens do catálogo, independentemente de filtros, favoritos ou nível.
    // Preserva campos, ordem e IDs; a resposta ativa tem precedência:
    // edição local > resposta pública > original privado.
    const items = activeTopicItems.map(item => {
      const answer = answerFor(item).trim();
      const activeItem = itemWithQuestion(item);
      if (!answer) return { ...activeItem, answer: null };
      // MP3 público só pode ser mantido quando o texto ainda é o publicado.
      const audio = item.answer?.text === answer ? item.answer.audio : null;
      return { ...activeItem, answer: { text: answer, audio } };
    });
    const output: SmallTalkTopic = { ...topic, items };
    setTopicExport({
      json: JSON.stringify(output, null, 2),
      count: items.length,
      answered: items.filter(item => !!item.answer?.text).length,
      edited: items.filter(item => Object.prototype.hasOwnProperty.call(answerOverrides, item.id) || Object.prototype.hasOwnProperty.call(questionOverrides, item.id)).length,
      topicId: topic.topicId
    });
    setTopicExportApproved(false);
    setTopicExportStatus('');
  }
  async function shareOrDownloadTopic() {
    if (!authorMode || !topicExport || !topicExportApproved) return;
    const filename = `${topicExport.topicId}.json`;
    const file = new File([topicExport.json], filename, { type: 'application/json' });
    // O compartilhamento nativo permite escolher Google Drive no iOS/Android.
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: `BEJ Small Talk — ${topicExport.topicId}` });
        setTopicExportStatus('Arquivo enviado ao menu de compartilhamento. Confirme o salvamento no Google Drive.');
        return;
      }
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') {
        setTopicExportStatus('Compartilhamento cancelado. Use Baixar JSON para salvar o arquivo.');
        return;
      }
      // Safari/Chrome sem suporte a arquivos compartilhados: baixar localmente.
    }
    downloadTopicJson();
  }
  function downloadTopicJson() {
    if (!authorMode || !topicExport || !topicExportApproved) return;
    try {
      const blob = new Blob([topicExport.json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${topicExport.topicId}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      setTopicExportStatus('Arquivo gerado. Salve no Google Drive para depois substituir o JSON no VS Code.');
    } catch {
      setTopicExportStatus('O navegador não conseguiu gerar o arquivo. Tente outro navegador.');
    }
  }

  function openCardExport(item: SmallTalkItem) {
    if (!authorMode) return;
    const text = answerFor(item).trim();
    // Cards sem resposta também podem ser exportados.
    const publicItem: SmallTalkItem = { ...itemWithQuestion(item), answer: text ? { text, audio: item.answer?.text === text ? item.answer.audio : null } : null };
    setExportCard({ item, json: JSON.stringify(publicItem, null, 2) });
    setExportApproved(false);
    setExportMessage('');
  }
  async function copyCardJson() {
    if (!authorMode || !exportCard || !exportApproved) return;

    // A Clipboard API pode estar indisponível em contextos não seguros
    // (por exemplo, acesso à aplicação via IP local no celular).
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(exportCard.json);
        setExportMessage('JSON copiado para a área de transferência.');
        return;
      } catch {
        // Tenta o método alternativo abaixo.
      }
    }

    const textarea = document.querySelector<HTMLTextAreaElement>(
      '.small-talk-export-modal textarea[aria-label="JSON do card"]'
    );
    if (!textarea) {
      setExportMessage('Não foi possível acessar o texto. Utilize Baixar JSON.');
      return;
    }

    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);

    try {
      if (document.execCommand('copy')) {
        setExportMessage('JSON copiado para a área de transferência.');
        return;
      }
    } catch {
      // Mantém o texto selecionado para cópia manual.
    }
    setExportMessage('Cópia automática indisponível. O JSON está selecionado: pressione Ctrl+C (ou Copiar no celular), ou use Baixar JSON.');
  }
  function downloadCardJson() {
    if (!authorMode || !exportCard || !exportApproved) return;
    const blob = new Blob([exportCard.json + '\n'], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `small-talk-${topicId}-${exportCard.item.id}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    setExportMessage('JSON gerado. Incorpore manualmente no arquivo do tópico.');
  }

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    loadSmallTalkIndex(controller.signal).then(index => {
      if (!active) return;
      const enabled = index.topics.filter(t => t.enabled).sort((a, b) => topicSorter.compare(topicDisplayName(a.sourceTitle), topicDisplayName(b.sourceTitle)) || a.order - b.order);
      setTopics(enabled);
      setTopicId(current => current || (deepLink?.topic && enabled.some(t => t.id === deepLink.topic) ? deepLink.topic : undefined) || enabled.find(t => t.id === 'greetings')?.id || enabled[0]?.id || '');
    }).catch(e => { if (active && !controller.signal.aborted) { setError(String(e)); setLoading(false); } });
    return () => { active = false; controller.abort(); };
  }, []);

  useEffect(() => {
    if (!topicId) return;
    let active = true;
    const controller = new AbortController();
    setLoading(true); setError(''); setAnswerVisible([]);
    if (requestedGroup) {
      setTopic(null);
      const missing = requestedGroup.filter(t => !groupCache.current.has(t.id));
      Promise.all(missing.map(t => loadSmallTalkTopic(t.id, 'en-US', controller.signal)))
        .then(loaded => {
          if (!active) return;
          for (const t of loaded) groupCache.current.set(t.topicId, t);
          setGroupCatalog(requestedGroup.map(t => groupCache.current.get(t.id)!));
          setLoading(false);
        })
        .catch(e => { if (active) { setError(String(e)); setLoading(false); } });
      return () => { active = false; controller.abort(); };
    }
    const loadingTopic = topicId === ALL_TOPICS
      ? loadSmallTalkItems(topics.map(entry => entry.id), 'en-US', controller.signal).then(items => ({
          schemaVersion: '1.0.0' as const, module: 'small-talk' as const, locale: 'en-US' as const,
          topicId: ALL_TOPICS, title: allTopicsLabel, description: null, items
        }))
      : loadSmallTalkTopic(topicId, 'en-US', controller.signal);
    loadingTopic.then(value => {
      if (active) {
        // A limpeza só considera IDs e textos do tópico público efetivamente carregado.
        // Se o armazenamento falhar, não bloqueamos o estudo nem apagamos dados.
        if (topicId !== ALL_TOPICS) {
          try { setAnswerOverrides(pruneRedundantAnswerOverrides(value.items)); } catch { /* dados preservados */ }
          try { setQuestionOverrides(pruneRedundantQuestionOverrides(value.items)); } catch { /* dados preservados */ }
        }
        setTopic(value); setLoading(false);
      }
    }).catch(e => { if (active && !controller.signal.aborted) { setError(String(e)); setLoading(false); } });
    return () => { active = false; controller.abort(); };
  }, [topicId, topics, allTopicsLabel, groupMode, requestedGroup]);

  useEffect(() => {
    try { setPersonalAnswers(readSmallTalkPersonalAnswers(window.localStorage)); setPrivateError(''); }
    catch { setPrivateError('O armazenamento privado não pôde ser lido. Faça backup e confira sua importação.'); setPersonalAnswers(null); }
  }, [walking]);

  useEffect(() => {
    if (!pendingTopicsOnly) { setPendingTopicIds(null); setPendingTopicsError(''); return; }
    let active = true;
    const controller = new AbortController();
    setPendingTopicIds(null);
    setPendingTopicsError('');
    Promise.all(topics.map(async entry => {
      const loaded = await loadSmallTalkTopic(entry.id, 'en-US', controller.signal);
      const publishedIds = new Set(loaded.items.map(item => item.id));
      const local = Object.values(customItems)
        .filter(custom => custom.topicId === entry.id && !custom.deleted && !publishedIds.has(custom.item.id))
        .map(custom => custom.item);
      const missing = [...loaded.items, ...local].some(item => item.enabled && Boolean(questionOverrides[item.id]?.text ?? item.question?.text?.trim()) && !answerFor(item).trim());
      return missing ? entry.id : null;
    })).then(ids => { if (active) setPendingTopicIds(ids.filter((id): id is string => id !== null)); })
      .catch(() => { if (active && !controller.signal.aborted) setPendingTopicsError('Não foi possível verificar as pendências dos tópicos.'); });
    return () => { active = false; controller.abort(); };
  }, [pendingTopicsOnly, topics, customItems, answerOverrides, personalAnswers, questionOverrides]);

  const selectedTopicOption = pendingTopicsOnly && !selectableTopics.some(entry => entry.id === topicId) ? '' : topicId;

  const menuTopics = useMemo(() => selectableTopics.filter(t =>
    topicDisplayName(t.sourceTitle).toLocaleLowerCase('en-US').includes(topicsMenuQuery.trim().toLocaleLowerCase('en-US'))
  ), [selectableTopics, topicsMenuQuery]);

  useEffect(() => {
    if (!topicsMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onEscape(event: KeyboardEvent) { if (event.key === 'Escape') setTopicsMenuOpen(false); }
    document.addEventListener('keydown', onEscape);
    return () => { document.removeEventListener('keydown', onEscape); document.body.style.overflow = previousOverflow; };
  }, [topicsMenuOpen]);

  function selectTopic(id: string) {
    if (questionCopyTimerRef.current !== null) window.clearTimeout(questionCopyTimerRef.current);
    questionCopyTimerRef.current = null;
    setCopiedQuestionId(null);
    setQuestionCopyError(null);
    setTopicId(id);
    // A busca global não depende do tópico selecionado.
    setTopicsMenuOpen(false);
  }

  const filtered = useMemo(() => {
    const matches = orderedTopicItems.filter(item => {
      if (!item.enabled || !item.question?.text) return false;
      
      if (level !== 'all' && (level === 'unclassified' ? item.level !== null : item.level !== level)) return false;
      if (favoritesOnly && !favorites.includes(item.id)) return false;
       const hasAnswer = Boolean(answerFor(item).trim());
       if (answerStatusFilter === 'pending' && hasAnswer) return false;
       if (answerStatusFilter === 'answered' && !hasAnswer) return false;
      const count = occurrences[item.id] ?? 0;
      const n = Number.isSafeInteger(count) && count > 0 ? count : 0;
      if (occurrenceFilter === 'zero' && n !== 0) return false;
      if (occurrenceFilter === 'low' && (n < 1 || n > 2)) return false;
      if (occurrenceFilter === 'medium' && (n < 3 || n > 9)) return false;
      if (occurrenceFilter === 'high' && n < 10) return false;
      return true;
    });
    if (occurrenceSort === 'manual') return matches;
    return matches.sort((a, b) => {
      const countA = Number.isSafeInteger(occurrences[a.id]) && occurrences[a.id] > 0 ? occurrences[a.id] : 0;
      const countB = Number.isSafeInteger(occurrences[b.id]) && occurrences[b.id] > 0 ? occurrences[b.id] : 0;
      return occurrenceSort === 'most' ? countB - countA : countA - countB;
    });
  }, [orderedTopicItems, level, favoritesOnly, favorites, answerStatusFilter, answerOverrides, personalAnswers, questionOverrides, occurrenceFilter, occurrenceSort, occurrences]);

  // Global search indexes public questions and active local answers without persisting a duplicate index.
  useEffect(() => {
    if (!query.trim() || topics.length === 0) { setGlobalSearchLoading(false); setGlobalSearchError(''); return; }
    if (globalTopics.length === topics.length && globalTopics.every(loaded => topics.some(entry => entry.id === loaded.topicId))) return;
    const controller = new AbortController();
    setGlobalSearchLoading(true); setGlobalSearchError('');
    Promise.all(topics.map(entry => loadSmallTalkTopic(entry.id, 'en-US', controller.signal)))
      .then(loaded => { if (!controller.signal.aborted) { setGlobalTopics(loaded); setGlobalSearchLoading(false); } })
      .catch(() => { if (!controller.signal.aborted) { setGlobalSearchError('Não foi possível pesquisar todos os tópicos. Tente novamente.'); setGlobalSearchLoading(false); } });
    return () => controller.abort();
  }, [Boolean(query.trim()), topics, globalTopics]);

  // Match complete words (or an exact phrase), not accidental substrings.
  const normalizeSearch = (value: string) =>
    value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();

  function hasSearchTerm(text: string, term: string): boolean {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^\\p{L}\\p{N}])' + escaped, 'u').test(text);
  }

  function searchAnswerExcerpt(answer: string, search: string, exact: boolean): string {
    const normalized = normalizeSearch(answer);
    const tokens = exact ? [normalizeSearch(search.trim())] : normalizeSearch(search.trim()).split(/\s+/).filter(Boolean);
    const positions = tokens.map(token => normalized.indexOf(token)).filter(position => position >= 0);
    const position = positions.length ? Math.min(...positions) : -1;
    if (position < 0) return answer.slice(0, 210);
    const start = Math.max(0, position - 65);
    const end = Math.min(answer.length, position + 145);
    return (start ? '…' : '') + answer.slice(start, end) + (end < answer.length ? '…' : '');
  }

  function highlightSearch(text: string): React.ReactNode {
    const terms = exactSearch ? [normalizeSearch(query.trim())] : normalizeSearch(query.trim()).split(/\s+/).filter(Boolean);
    if (!terms.length) return text;
    const normalized = normalizeSearch(text);
    const matches: Array<{ start: number; end: number }> = [];
    terms.forEach(term => {
      let from = 0;
      while (from < normalized.length) {
        const at = normalized.indexOf(term, from);
        if (at < 0) break;
        if (exactSearch || at === 0 || !/[\p{L}\p{N}]/u.test(normalized[at - 1])) {
          matches.push({ start: at, end: at + term.length });
        }
        from = at + term.length;
      }
    });
    if (!matches.length) return text;
    matches.sort((a, b) => a.start - b.start || b.end - a.end);
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    matches.forEach(match => {
      if (match.start < cursor) return;
      if (match.start > cursor) parts.push(text.slice(cursor, match.start));
      parts.push(<mark key={match.start} className="small-talk-search-highlight">{text.slice(match.start, match.end)}</mark>);
      cursor = match.end;
    });
    parts.push(text.slice(cursor));
    return parts;
  }

  const globalResults = useMemo(() => {
    const phrase = normalizeSearch(query.trim());
    const tokens = phrase.split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return globalTopics.flatMap(loaded => {
      const ids = new Set(loaded.items.map(item => item.id));
      const local = Object.values(customItems).filter(entry => entry.topicId === loaded.topicId && !entry.deleted && !ids.has(entry.item.id)).map(entry => entry.item);
      return [...loaded.items, ...local].filter(item => item.enabled && Boolean(questionFor(item).trim())).flatMap(item => {
        const question = questionFor(item);
        const answer = answerFor(item);
        const normalizedQuestion = normalizeSearch(question);
        const normalizedAnswer = normalizeSearch(answer);
        const inQuestion = (term: string) => hasSearchTerm(normalizedQuestion, term);
        const inAnswer = (term: string) => hasSearchTerm(normalizedAnswer, term);
        const questionMatch = exactSearch ? normalizedQuestion.includes(phrase) : tokens.every(inQuestion);
        const answerMatch = exactSearch ? normalizedAnswer.includes(phrase) : tokens.every(inAnswer);
        const combinedMatch = !exactSearch && tokens.every(term => inQuestion(term) || inAnswer(term));
        if (!questionMatch && !answerMatch && !combinedMatch) return [];
        return [{ topicId: loaded.topicId, topicTitle: topicDisplayName(loaded.title), item, question, answer,
          questionMatch: exactSearch ? questionMatch : tokens.some(inQuestion),
          answerMatch: exactSearch ? answerMatch : tokens.some(inAnswer) }];
      });
    });
  }, [query, exactSearch, globalTopics, customItems, questionOverrides, answerOverrides, personalAnswers]);

  // Resolve the originating topic before opening the existing presentation.
  useEffect(() => {
    if (!pendingSearchPresentation || loading || topic?.topicId !== pendingSearchPresentation.topicId) return;
    const item = activeTopicItems.find(candidate => candidate.id === pendingSearchPresentation.itemId && candidate.enabled);
    if (!item) { setPendingSearchPresentation(null); setGlobalSearchError('A pergunta selecionada não está mais disponível.'); return; }
    setLevel('all'); setFavoritesOnly(false); setAnswerStatusFilter('all');
    setOccurrenceFilter('all'); setOccurrenceSort('manual');
    setPresentationItemId(item.id);
    setPresentation({ id: item.id, question: questionFor(item), answer: answerFor(item),
      number: String(orderedTopicItems.findIndex(candidate => candidate.id === item.id) + 1),
      topic: topicDisplayName(topic.title) });
    setPendingSearchPresentation(null);
  }, [pendingSearchPresentation, topic, loading, activeTopicItems, orderedTopicItems, questionOverrides, answerOverrides, personalAnswers]);

  function openGlobalSearchResult(targetTopicId: string, itemId: string) {
    if (groupMode) changeGroup(false, group.ids);
    setPendingSearchPresentation({ topicId: targetTopicId, itemId });
    if (targetTopicId !== topicId) setTopicId(targetTopicId);
  }

  const deepLinkApplied = useRef(false);
  useEffect(() => {
    if (!deepLink || !topic || loading || deepLinkApplied.current) return;
    if (deepLink.topic && topicId !== deepLink.topic) return;
    deepLinkApplied.current = true;
    if (!activeTopicItems.some(item => item.id === deepLink.id && item.enabled)) {
      setError('Esta pergunta não está disponível neste tópico. Escolha outra pergunta.');
      return;
    }
    setQuery(''); setLevel('all'); setFavoritesOnly(false);
    setOccurrenceFilter('all'); setOccurrenceSort('manual');
    setExpandedCardId(deepLink.id);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      document.getElementById('small-talk-card-' + deepLink.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }, [deepLink, topic, topicId, loading, activeTopicItems]);

  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(v => v !== id) : [...favorites, id];
    try { saveLocalJson(SMALL_TALK_FAVORITES_KEY, next); setFavorites(next); }
    catch { setError('Não foi possível salvar favoritos no dispositivo.'); }
  }
  function updateWalking<K extends keyof SmallTalkWalkingSettings>(key: K, value: SmallTalkWalkingSettings[K]) {
    const next = { ...settings, [key]: value, defaultAnswerSource: 'original' as const };
    setSettings(next);
    try { saveLocalJson(SMALL_TALK_WALKING_SETTINGS_KEY, next); return true; }
    catch {
      if (!walking) setError('Não foi possível salvar as configurações da caminhada.');
      return false;
    }
  }
  function reveal(id: string) { setAnswerVisible(old => old.includes(id) ? old.filter(v => v !== id) : [...old, id]); }
  async function loadPendingReport(): Promise<SmallTalkPendingTopic[]> {
    // Load each enabled topic independently: the current search/level/favorites
    // filters must not hide unanswered questions from the author report.
    const results = await Promise.all(topics.map(async entry => {
      const loaded = await loadSmallTalkTopic(entry.id, 'en-US');
      const publishedIds = new Set(loaded.items.map(item => item.id));
      const local = Object.values(customItems)
        .filter(custom => custom.topicId === entry.id && !custom.deleted && !publishedIds.has(custom.item.id))
        .map(custom => custom.item);
      const items = [...loaded.items, ...local].filter(item => item.enabled && Boolean(item.question?.text?.trim()));
      const missing = items.filter(item => !answerFor(item).trim()).length;
      return { id: entry.id, title: topicDisplayName(entry.sourceTitle), missing, total: items.length };
    }));
    return results.filter(result => result.missing > 0);
  }

  function answerFor(item: SmallTalkItem) {
    if (Object.prototype.hasOwnProperty.call(answerOverrides, item.id)) return answerOverrides[item.id].text ?? '';
    return item.answer?.text || personalAnswers?.answersByItemId[item.id]?.original?.segments.map(s => s.text).join('\n\n') || '';
  }
  function openEditor(item: SmallTalkItem) {
    activeAnswerEditorRef.current = item.id;
    if (answerPasteTimerRef.current !== null) window.clearTimeout(answerPasteTimerRef.current);
    answerPasteTimerRef.current = null;
    setAnswerPasteSuccess(false);
    setEditorId(item.id);
    setQuestionEditorId(null);
    setRestorePromptId(null);
    setAnswerEditHistory(beginAnswerEdit(answerFor(item)));
    setAnswerCopyMessage('');
    setEditError('');
  }
  function closeEditor() {
    activeAnswerEditorRef.current = null;
    if (answerPasteTimerRef.current !== null) window.clearTimeout(answerPasteTimerRef.current);
    answerPasteTimerRef.current = null;
    setAnswerPasteSuccess(false);
    setEditorId(null);
    setAnswerEditHistory(beginAnswerEdit(''));
    setAnswerCopyMessage('');
    setEditError('');
  }
  function updateAnswerDraft(text: string) {
    if (answerPasteTimerRef.current !== null) window.clearTimeout(answerPasteTimerRef.current);
    answerPasteTimerRef.current = null;
    setAnswerPasteSuccess(false);
    setAnswerEditHistory(current => changeAnswerEdit(current, text));
    setAnswerCopyMessage('');
    setEditError('');
  }
  function clearAnswerDraft() {
    updateAnswerDraft('');
    answerEditorRef.current?.focus();
  }
  function undoAnswerDraft() {
    setAnswerEditHistory(undoAnswerEdit);
    answerEditorRef.current?.focus();
  }
  function redoAnswerDraft() {
    setAnswerEditHistory(redoAnswerEdit);
    answerEditorRef.current?.focus();
  }
  async function copyAnswerDraft() {
    // Copy the unsaved editor draft, not the last persisted answer.
    if (!draft) return;
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(draft); copied = true; } catch { /* legacy fallback */ }
    }
    if (!copied) {
      const field = document.createElement('textarea');
      field.value = draft;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      try {
        field.focus();
        field.select();
        copied = document.execCommand('copy');
      } catch { /* clipboard blocked */ }
      finally { field.remove(); }
    }
    setAnswerCopyMessage(copied ? 'Resposta em edição copiada!' : 'Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.');
  }
  async function pasteAnswerDraft() {
    const currentEditorId = activeAnswerEditorRef.current;
    if (!currentEditorId) return;
    setAnswerCopyMessage('');
    setEditError('');
    if (!navigator.clipboard?.readText) {
      setAnswerCopyMessage('Este navegador não permite ler a área de transferência. Cole manualmente com Ctrl/Cmd + V.');
      return;
    }
    try {
      const clipboardText = await navigator.clipboard.readText();
      // Ignore results from a clipboard permission prompt after the editor was closed/switched.
      if (activeAnswerEditorRef.current !== currentEditorId) return;
      if (!clipboardText) {
        setAnswerCopyMessage('A área de transferência está vazia. A resposta foi preservada.');
        return;
      }
      setAnswerEditHistory(current => changeAnswerEdit(current, clipboardText));
      if (answerPasteTimerRef.current !== null) window.clearTimeout(answerPasteTimerRef.current);
      setAnswerPasteSuccess(true);
      answerPasteTimerRef.current = window.setTimeout(() => {
        setAnswerPasteSuccess(false);
        answerPasteTimerRef.current = null;
      }, 2000);
      answerEditorRef.current?.focus();
    } catch {
      if (activeAnswerEditorRef.current !== currentEditorId) return;
      setAnswerCopyMessage('Não foi possível acessar a área de transferência. Permita o acesso ou use Ctrl/Cmd + V.');
    }
  }
  function saveEditor() {
    if (!editorId || !draft.trim()) { setEditError('Digite uma resposta ou use a lixeira para removê-la.'); return; }
    try {
      const savedId = editorId;
      setAnswerOverrides(saveAnswerOverride(savedId, draft.trim(), topic?.items.find(item => item.id === savedId)?.answer?.text));
      closeEditor(); setAnswerVisible(v => v.includes(savedId) ? v : [...v, savedId]);
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        document.getElementById('small-talk-card-' + savedId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));
    }
    catch { setEditError('Não foi possível salvar. Verifique o armazenamento local.'); }
  }
  function removeAnswer(id: string) {
    setPendingConfirmation({ kind: 'remove-answer', id });
  }
  function applyRemoveAnswer(id: string) {
    try { setAnswerOverrides(saveAnswerOverride(id, null)); setAnswerVisible(v => v.filter(x => x !== id)); setEditorId(null); setEditError(''); }
    catch { setEditError('Não foi possível remover a resposta ativa.'); }
  }
  function restoreAnswer(id: string) {
    try { setAnswerOverrides(restoreOriginalAnswer(id)); setEditorId(null); setRestorePromptId(null); setEditError(''); }
    catch { setEditError('Não foi possível restaurar a resposta importada.'); }
  }
  function downloadEdits() {
    try {
      const backup = JSON.stringify({ schemaVersion: '1.0.0', module: 'small-talk', dataType: 'question-answer-overrides',
        questions: readQuestionOverrides(), answers: readAnswerOverrides(), customItems: readCustomItems(), exportedAt: new Date().toISOString() }, null, 2);
      const blob = new Blob([backup], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'small-talk-perguntas-respostas-privado.json'; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { setEditError('Falha ao exportar as edições locais.'); }
  }
  async function importEdits(file: File) {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Formato inválido');
      const data = parsed as Record<string, unknown>;
      if (data.schemaVersion !== '1.0.0' || data.module !== 'small-talk' ||
          !['question-answer-overrides','answer-overrides'].includes(String(data.dataType))) throw Error('Backup incompatível');
      const incomingQuestions = data.dataType === 'answer-overrides' ? {} : data.questions;
      const incomingCustom = data.customItems === undefined ? {} : data.customItems;
      if (!isCustomItems(incomingCustom)) throw Error('Cards pessoais inválidos');
      const incomingAnswers = data.dataType === 'answer-overrides' ? data.overrides : data.answers;
      const valid = (v: unknown, allowNull: boolean) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
        Object.entries(v).every(([id, raw]) => {
          if (!id || !raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
          const e = raw as Record<string, unknown>;
          return typeof e.updatedAt === 'string' && !Number.isNaN(Date.parse(e.updatedAt)) &&
            ((typeof e.text === 'string' && !!e.text.trim()) || (allowNull && e.text === null));
        });
      if (!valid(incomingQuestions, false) || !valid(incomingAnswers, true)) throw Error('Edições inválidas');
      const merge = <T extends {updatedAt: string}>(old: Record<string,T>, added: Record<string,T>) => {
        const next = {...old};
        for (const [id, value] of Object.entries(added)) {
          if (!next[id] || Date.parse(value.updatedAt) > Date.parse(next[id].updatedAt)) next[id] = value;
        }
        return next;
      };
      const questions = merge(readQuestionOverrides(), incomingQuestions as ReturnType<typeof readQuestionOverrides>);
      const answers = merge(readAnswerOverrides(), incomingAnswers as ReturnType<typeof readAnswerOverrides>);
      const cards = mergeCustomItems(readCustomItems(), incomingCustom);
      localStorage.setItem('bej:small-talk:question-overrides:v1', JSON.stringify(questions));
      localStorage.setItem('bej:small-talk:answer-overrides:v1', JSON.stringify(answers));
      writeCustomItems(cards); setCustomItems(cards);
      // Remover duplicatas apenas depois da mesclagem; manter as demais revisões intactas.
      if (topic && topic.topicId === topicId) {
        try { setQuestionOverrides(pruneRedundantQuestionOverrides(topic.items)); } catch { setQuestionOverrides(questions); }
        try { setAnswerOverrides(pruneRedundantAnswerOverrides(topic.items)); } catch { setAnswerOverrides(answers); }
      } else { setQuestionOverrides(questions); setAnswerOverrides(answers); }
      setBackupMessage('Edições e cards pessoais importados e mesclados pela data. Confira seus tópicos.');
    } catch { setBackupMessage('Backup inválido ou armazenamento indisponível. Confira o arquivo.'); }
  }
  async function openAIAnalysis(item: SmallTalkItem) {
    setAiManualPrompt('');
    setGeminiPrompt('');
    setGeminiCopied(false);
    setGeminiCopyError('');
    const question = questionFor(item).trim();
    const answer = answerFor(item).trim();
    const provider = getAIProvider();
    const base = new URL(import.meta.env.BASE_URL, window.location.origin);
    const fullFrameworkUrl = new URL('framework/full-framework.json', base).href;
    const simplifiedFrameworkUrl = new URL('framework/simplified-framework.json', base).href;

    if (provider === 'gemini') {
      setPreparedAIProvider('gemini');
      // O fetch é assíncrono: a permissão de copiar deve ser solicitada em
      // um SEGUNDO clique explícito, dentro do modal, não depois do fetch.
      setAiMessage('Carregando os dois frameworks para preparar o prompt do Gemini…');
      try {
        const [fullResponse, simplifiedResponse] = await Promise.all([
          fetch(fullFrameworkUrl, { cache: 'no-store' }),
          fetch(simplifiedFrameworkUrl, { cache: 'no-store' })
        ]);
        if (!fullResponse.ok || !simplifiedResponse.ok) {
          throw new Error('HTTP ' + fullResponse.status + ' / ' + simplifiedResponse.status);
        }
        const [fullFramework, simplifiedFramework] = await Promise.all([fullResponse.json(), simplifiedResponse.json()]);
        setGeminiPrompt(buildSmallTalkAnalysisPrompt({
          question, answer, fullFrameworkUrl, simplifiedFrameworkUrl,
          fullFramework, simplifiedFramework, provider
        }));
        setAiMessage('Prompt do Gemini preparado. Clique em COPIAR PROMPT no modal.');
      } catch {
        setAiMessage('Não foi possível carregar os dois frameworks JSON. Nenhum prompt incompleto foi enviado. Verifique a conexão e tente novamente.');
      }
      return;
    }

    // ChatGPT mantém a integração existente por URL, sem carregar JSONs.
    const prompt = buildSmallTalkAnalysisPrompt({ question, answer, fullFrameworkUrl, simplifiedFrameworkUrl, provider });
    // Chrome móvel pode ignorar o parâmetro ?q= ao abrir o ChatGPT.
    // Exigimos um clique explícito para copiar antes da abertura, tal como no Gemini.
    // No desktop, o comportamento existente via URL continua preservado.
    if (window.matchMedia('(max-width: 1024px) and (pointer: coarse)').matches) {
      setPreparedAIProvider('chatgpt');
      setGeminiPrompt(prompt);
      setAiMessage('Prompt do ChatGPT preparado. Copie no modal e abra o ChatGPT para colar na conversa.');
      return;
    }
    const encoded = encodeURIComponent(prompt);
    const url = encoded.length < 6500 ? 'https://chatgpt.com/?q=' + encoded : 'https://chatgpt.com/';
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) setAiMessage('O navegador bloqueou a nova aba. Permita pop-ups e tente novamente.');
    else if (encoded.length >= 6500) {
      setAiManualPrompt(prompt);
      setAiMessage('ChatGPT aberto. Copie o prompt exibido e cole na conversa.');
    } else setAiMessage('ChatGPT aberto com o prompt na URL. Se necessário, confirme o envio.');
  }

  async function copyGeminiPrompt() {
    if (!geminiPrompt) return;
    setGeminiCopied(false);
    setGeminiCopyError('');
    // Executado diretamente pelo botão: mantém a ativação do usuário para
    // navigator.clipboard.writeText em Chrome, Safari e navegadores móveis.
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(geminiPrompt); copied = true; } catch { /* fallback */ }
    }
    if (!copied) {
      const textarea = document.getElementById('small-talk-gemini-prompt') as HTMLTextAreaElement | null;
      if (textarea) {
        textarea.focus(); textarea.select();
        textarea.setSelectionRange(0, textarea.value.length);
        try { copied = document.execCommand('copy'); } catch { /* seleção manual */ }
      }
    }
    if (copied) {
      setGeminiCopied(true);
      setGeminiCopyError('');
    } else {
      setGeminiCopyError('O navegador bloqueou a cópia automática. O prompt está selecionado: use Ctrl+C (ou Copiar no celular), depois confirme que copiou.');
    }
  }

  function openPreparedGemini() {
    if (!geminiPrompt || !geminiCopied) return;
    const destination = preparedAIProvider === 'chatgpt' ? 'https://chatgpt.com/' : 'https://gemini.google.com/app';
    const opened = window.open(destination, '_blank', 'noopener,noreferrer');
    if (!opened) {
      setGeminiCopyError('O navegador bloqueou a nova aba. Autorize pop-ups e tente novamente.');
      return;
    }
    setGeminiPrompt('');
    setGeminiCopied(false);
    setAiMessage(`${preparedAIProvider === 'chatgpt' ? 'ChatGPT' : 'Gemini'} aberto. Cole o prompt completo com Ctrl+V (ou Colar no celular) e envie.`);
  }

  function googleTranslate(text: string) {
    window.open('https://translate.google.com/?sl=en&tl=pt&text=' + encodeURIComponent(text) + '&op=translate', '_blank', 'noopener,noreferrer');
  }
  // The visible list, individual-card printing and topic printing share one order and numbering.
  const printableItems = printableSmallTalkItems(filtered, questionFor);
  // Walking labels must match each topic's own printed order, even when all
  // topics are combined, filtered or shuffled into a single session.
  const printNumbers = (() => {
    if (!allTopicsSelected) return smallTalkPrintNumbers(printableSmallTalkItems(orderedTopicItems, questionFor));
    const numbers: Record<string, number> = {};
    for (const entry of topics) {
      const sameTopic = activeTopicItems.filter(item => groupMode ? groupOwners.get(item.id) === entry.id :
        item.source?.section?.trim().toLocaleLowerCase('en-US') === entry.sourceTitle.trim().toLocaleLowerCase('en-US')
      );
      const saved = topicOrders[entry.id]?.ids ?? [];
      const positions = new Map(saved.map((id, index) => [id, index]));
      const ordered = sameTopic.slice().sort((a, b) => {
        const ai = positions.get(a.id);
        const bi = positions.get(b.id);
        if (ai === undefined && bi === undefined) return a.order - b.order;
        if (ai === undefined) return 1;
        if (bi === undefined) return -1;
        return ai - bi;
      });
      Object.assign(numbers, smallTalkPrintNumbers(printableSmallTalkItems(ordered, questionFor)));
    }
    return numbers;
  })();
  // Keep the selected session in printed order until the optional shuffle starts.
  const walkItems = !groupMode && topic?.topicId !== topicId ? [] : filtered.filter(item => item.enabled && !!questionFor(item).trim() && (!settings.answeredOnly || !!answerFor(item).trim()));
  const [sessionItems, setSessionItems] = useState<SmallTalkItem[]>([]);
  function startWalking() {
    if (loading || !walkItems.length) return;
    const selection = walkItems.slice();
    if (settings.shuffle || (allTopicsSelected && !groupMode)) {
      for (let i = selection.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [selection[i], selection[j]] = [selection[j], selection[i]];
      }
    }
    setTopicsMenuOpen(false); setSessionItems(selection.map(itemWithQuestion)); setWalking(true);
  }

  const walkingTopicTitles = Object.fromEntries(sessionItems.map(item => {
    const section = item.source?.section?.trim();
    const matchingTopic = groupMode ? topics.find(t => t.id === groupOwners.get(item.id)) : topics.find(entry => entry.sourceTitle.trim().toLocaleLowerCase('en-US') === section?.toLocaleLowerCase('en-US'));
    const title = allTopicsSelected
      ? topicDisplayName(matchingTopic?.sourceTitle ?? section ?? 'Small Talk')
      : topicDisplayName(topic?.title ?? topics.find(entry => entry.id === topicId)?.sourceTitle ?? section ?? 'Small Talk');
    return [item.id, title];
  }));

  if (walking) return <SmallTalkWalking onRepeatCountChange={count => updateWalking('repeatCount', count)}
    onLoadPendingReport={authorMode ? loadPendingReport : undefined} items={sessionItems} questionNumbers={printNumbers} topicTitles={walkingTopicTitles} settings={settings}
    onComplete={(hadSkippedQuestions) => {
      const allQuestions = orderedTopicItems.filter(item => item.enabled && questionFor(item).trim());
      const fullTopic = !allTopicsSelected && !hadSkippedQuestions && topic?.topicId === topicId && allQuestions.length > 0 &&
        sessionItems.length === allQuestions.length &&
        allQuestions.every(item => sessionItems.some(studied => studied.id === item.id));
      const title = fullTopic ? "Small Talk completo!" : "Sessão de Small Talk concluída!";
      const description = fullTopic
        ? `Você praticou todas as perguntas de ${topic?.title ?? topicId}.`
        : `Você concluiu uma sessão com ${sessionItems.length} perguntas${hadSkippedQuestions ? " (incluindo perguntas puladas)" : ""}.`;
      // Keep first-time achievements, but celebrate repeat sessions as well.
      // A session with skipped questions is complete without unlocking the topic milestone.
      const firstTime = !hadSkippedQuestions && celebrateAchievement(
        fullTopic ? `small-talk-topic:${topicId}` : "walking-first-session",
        fullTopic ? title : "Modo Caminhada concluído!",
        fullTopic ? description : "Você completou sua primeira sessão de repetição em voz alta."
      );
      if (!firstTime) celebrateCompletedSession(`small-talk-walking:${topicId}`, title, description);
    }}
    onAnswerSaved={() => { try { setAnswerOverrides(readAnswerOverrides()); } catch { /* manter estado anterior */ } }}
    onStudyState={onStudyState} onWalkingChange={onWalkingChange} onExit={() => { setWalking(false); onStudyState?.(false, 'walking'); }} />;

  const visibleGroupTopics = groupMode ? selectableTopics.filter(t =>
    normalizeSearch(topicDisplayName(t.sourceTitle)).includes(normalizeSearch(groupQuery.trim()))) : [];
  return <section className="small-talk-page" aria-label="Small Talk">
    <header><p className="eyebrow">Brazilian English Journey</p><h2>💬 Small Talk</h2>
      <p>Pratique conversas reais com perguntas do seu documento. Responda em voz alta, com suas próprias palavras.</p>
    </header>
    {error && <p className="warning-banner" role="alert">{error}</p>}
    {privateError && <p className="warning-banner" role="alert">{privateError}</p>}
    {/* Mesmo SVG de três pontos do Dashboard; o portal usa a pilha flutuante do aplicativo. */}
    {document.getElementById('app-floating-controls') && createPortal(
      <div className="study-mobile-controls small-talk-mobile-controls">
        <button type="button" aria-label="Abrir lista de tópicos" title="Selecionar tópico"
          aria-expanded={topicsMenuOpen} aria-haspopup="dialog" aria-controls="small-talk-topics-modal"
          onClick={() => setTopicsMenuOpen(true)}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>
          </svg>
        </button>
      </div>, document.getElementById('app-floating-controls')!
    )}
    <button type="button" className="small-talk-topics-trigger small-talk-topics-trigger--desktop"
      aria-label="Abrir lista de tópicos" title="Selecionar tópico" aria-expanded={topicsMenuOpen}
      aria-haspopup="dialog" aria-controls="small-talk-topics-modal" onClick={() => setTopicsMenuOpen(true)}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>
      </svg>
    </button>
    {topicsMenuOpen && <div className="small-talk-topics-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setTopicsMenuOpen(false); }}>
      <div id="small-talk-topics-modal" className="small-talk-topics-modal" role="dialog" aria-modal="true" aria-labelledby="small-talk-topics-modal-title">
        <div className="small-talk-topics-modal-header">
          <div>
            <h3 id="small-talk-topics-modal-title">Tópicos do Small Talk</h3>
            {groupMode ? <p>{groupTopics.length} tópicos selecionados</p> : <p>Escolha um dos {topics.length} tópicos para visualizar as perguntas.</p>}
          </div>
          <button type="button" className="small-talk-topics-close" aria-label="Fechar lista de tópicos" title="Fechar" onClick={() => setTopicsMenuOpen(false)}>✕</button>
        </div>
        <label className="small-talk-topics-search">Pesquisar tópico
          <span className="small-talk-topics-search-field">
            <input type="search" autoFocus value={topicsMenuQuery}
              onChange={event => setTopicsMenuQuery(event.target.value)}
              placeholder="Digite o nome do tópico..." />
            {topicsMenuQuery.length > 0 && (
              <button type="button" className="small-talk-topics-clear"
                aria-label="Limpar pesquisa de tópicos" title="Limpar pesquisa"
                onClick={() => setTopicsMenuQuery('')}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
                  strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M21 4H9a2 2 0 0 0-1.5.7L2 12l5.5 7.3A2 2 0 0 0 9 20h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1Z" />
                  <path d="m13 9 6 6m0-6-6 6" />
                </svg>
              </button>
            )}
          </span>
        </label>
        <nav className="small-talk-topics-nav" aria-label="Lista alfabética de tópicos">
          {groupMode ? groupOptions(menuTopics) : <>
          {(topicsMenuQuery.trim() === '' || allTopicsLabel.toLocaleLowerCase().includes(topicsMenuQuery.trim().toLocaleLowerCase())) && (
            <button type="button" className={`small-talk-topic-option${allTopicsSelected ? ' is-selected' : ''}`}
              onClick={() => selectTopic(ALL_TOPICS)}>{allTopicsLabel}{allTopicsSelected && <span aria-hidden="true">✓</span>}</button>
          )}
          {menuTopics.map(t => <button key={t.id} type="button" className={`small-talk-topic-option${topicId === t.id ? ' is-selected' : ''}`} aria-current={topicId === t.id ? 'true' : undefined} onClick={() => selectTopic(t.id)}>{topicDisplayName(t.sourceTitle)}{topicId === t.id && <span aria-hidden="true">✓</span>}</button>)}
          </>}
          {menuTopics.length === 0 && <p className="small-talk-topics-empty">Nenhum tópico encontrado.</p>}
        </nav>
      </div>
    </div>}
    <div className="small-talk-conversation-book-toggle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBlock: '1rem' }}>
      <strong id="small-talk-conversation-book-label">Abrir Livro de Conversação</strong>
      <button type="button" role="switch" aria-checked={conversationBook} aria-labelledby="small-talk-conversation-book-label"
        onClick={() => setConversationBook(value => !value)}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: conversationBook ? 'flex-end' : 'flex-start', width: '3.25rem', height: '1.875rem', padding: '0.1875rem', flexShrink: 0, border: 'none', borderRadius: '999px', backgroundColor: conversationBook ? '#16a34a' : '#64748b', cursor: 'pointer', transition: 'background-color 150ms ease' }}>
        <span aria-hidden="true" style={{ display: 'block', width: '1.5rem', height: '1.5rem', borderRadius: '50%', backgroundColor: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)', transition: 'transform 150ms ease' }} />
      </button>
    </div>
    <div className="small-talk-conversation-book-toggle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBlock: '1rem' }}>
      <strong id="small-talk-pending-topics-label">Tópicos com perguntas sem respostas</strong>
      <button type="button" role="switch" aria-checked={pendingTopicsOnly} aria-labelledby="small-talk-pending-topics-label"
        onClick={() => setPendingTopicsOnly(value => !value)}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: pendingTopicsOnly ? 'flex-end' : 'flex-start', width: '3.25rem', height: '1.875rem', padding: '0.1875rem', flexShrink: 0, border: 'none', borderRadius: '999px', backgroundColor: pendingTopicsOnly ? '#16a34a' : '#64748b', cursor: 'pointer' }}>
        <span aria-hidden="true" style={{ display: 'block', width: '1.5rem', height: '1.5rem', borderRadius: '50%', backgroundColor: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }} />
      </button>
    </div>
    {pendingTopicsOnly && pendingTopicIds === null && !pendingTopicsError && <p role="status">Verificando tópicos com perguntas pendentes...</p>}
    {pendingTopicsError && <p role="alert">{pendingTopicsError}</p>}
    {!conversationBook && <>
    <div className="small-talk-conversation-book-toggle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBlock: '1rem' }}>
      <strong id="small-talk-multi-topics-label">Selecionar múltiplos tópicos</strong>
      <button type="button" role="switch" aria-checked={groupMode} aria-labelledby="small-talk-multi-topics-label"
        onClick={() => changeGroup(!groupMode, group.ids)}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: groupMode ? 'flex-end' : 'flex-start', width: '3.25rem', height: '1.875rem', padding: '0.1875rem', flexShrink: 0, border: 'none', borderRadius: '999px', backgroundColor: groupMode ? '#16a34a' : '#64748b', cursor: 'pointer' }}>
        <span aria-hidden="true" style={{ display: 'block', width: '1.5rem', height: '1.5rem', borderRadius: '50%', backgroundColor: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }} />
      </button>
    </div>
    {groupWarning && <p role="alert">{groupWarning}</p>}
    </>}
    <div className="small-talk-filters">
      {groupMode ? <details open style={{ gridColumn: '1 / -1', minWidth: 0 }}>
        <summary style={{ cursor: 'pointer', paddingBlock: '0.75rem' }}>
          <strong aria-live="polite">Tópicos selecionados ({groupTopics.length}) · {loading || (!groupReady && !error) ? 'Carregando…' : walkItems.length + ' perguntas'}</strong>
        </summary>
        {selectedChips.length > 0 && (
          <div className="small-talk-selected-chips" role="group" aria-label="Tópicos selecionados">
            {selectedChips.map(t => {
              const name = topicDisplayName(t.sourceTitle);
              return <span key={t.id}>
                {name}
                <button type="button" aria-label={`Remover ${name}`}
                  onClick={() => changeGroup(true, group.ids.filter(id => id !== t.id))}>×</button>
              </span>;
            })}
          </div>
        )}
        <label>Pesquisar tópico<input type="search" value={groupQuery} onChange={e => setGroupQuery(e.target.value)} placeholder="Digite o nome do tópico" /></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBlock: '0.75rem' }}>
          <button type="button" className="secondary-button" disabled={!selectableTopics.length} onClick={() => changeGroup(true, selectableTopics.map(t => t.id))}>Selecionar todos</button>
          <button type="button" className="secondary-button" disabled={!group.ids.length} onClick={() => changeGroup(true, [])}>Limpar seleção</button>
        </div>
        <div style={{ maxHeight: '35vh', overflowY: 'auto' }}>
          {groupOptions(visibleGroupTopics)}
          {!visibleGroupTopics.length && <p>Nenhum tópico encontrado.</p>}
        </div>
        {!groupTopics.length && <p role="status">Selecione pelo menos um tópico para iniciar a caminhada.</p>}
      </details> :
      <label>Tópico <select value={selectedTopicOption} onChange={e => { if (e.target.value) selectTopic(e.target.value); }}><option value="" disabled>Selecione um tópico</option>{!pendingTopicsOnly && <option value={ALL_TOPICS}>{allTopicsLabel}</option>}{selectableTopics.map(t => <option key={t.id} value={t.id}>{topicDisplayName(t.sourceTitle)}</option>)}</select></label>}
      <label>Pesquisa global <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Digite termos, ex.: useful app" aria-controls="small-talk-global-search-results" /></label>
      {!conversationBook && <label>Nível <select value={level} onChange={e => setLevel(e.target.value as LevelFilter)}>{levelOptions.map(l => <option key={l} value={l}>{l === 'all' ? 'Todos' : l === 'unclassified' ? 'Sem classificação' : l.toUpperCase()}</option>)}</select></label>}
      {!conversationBook && <label>Respostas <select value={answerStatusFilter} onChange={e => setAnswerStatusFilter(e.target.value as 'all' | 'pending' | 'answered')}><option value="all">Todas as perguntas</option><option value="pending">Somente sem resposta</option><option value="answered">Somente respondidas</option></select></label>}
      {!conversationBook && <label><input type="checkbox" checked={favoritesOnly} onChange={e => setFavoritesOnly(e.target.checked)} /> Apenas favoritos</label>}
      {!conversationBook && authorMode && <label>Ocorrências HelloTalk <select value={occurrenceFilter} onChange={e => setOccurrenceFilter(e.target.value as OccurrenceFilter)}><option value="all">Todas</option><option value="zero">Sem ocorrências (0)</option><option value="low">Baixa (1–2)</option><option value="medium">Média (3–9)</option><option value="high">Alta (10+)</option></select></label>}
      {!conversationBook && <label>Ordenar por ocorrências <select value={occurrenceSort} onChange={e => setOccurrenceSort(e.target.value as OccurrenceSort)}><option value="manual">Ordem personalizada</option><option value="most">Maior ocorrência primeiro</option><option value="least">Menor ocorrência primeiro</option></select></label>}
    </div>
    {query.trim() && <section id="small-talk-global-search-results" className="small-talk-global-search" aria-label="Resultados da pesquisa global">
      <div className="small-talk-global-search-header">
        <h3>Resultados em todos os tópicos</h3>
        <label className="small-talk-exact-search-toggle"><input type="checkbox" role="switch" checked={exactSearch} onChange={e => setExactSearch(e.target.checked)} aria-label="Pesquisa exata" /> Pesquisa exata</label>
      </div>
      {globalSearchLoading ? <p role="status">Pesquisando perguntas e respostas...</p> :
        globalSearchError ? <p role="alert">{globalSearchError}</p> :
        <>
          <p role="status">{globalResults.length} {globalResults.length === 1 ? 'resultado encontrado' : 'resultados encontrados'} para “{query.trim()}” · {exactSearch ? "expressão exata" : "todos os termos"}.</p>
          {globalResults.length === 0 && <p>Nenhuma pergunta ou resposta encontrada.</p>}
          <div className="small-talk-global-search-list">
            {globalResults.map(result => <button type="button" key={result.topicId + ':' + result.item.id}
              className="small-talk-global-search-result" onClick={() => openGlobalSearchResult(result.topicId, result.item.id)}>
              <span className="small-talk-global-search-topic">{result.topicTitle}</span>
              <strong>{highlightSearch(result.question)}</strong>
              {result.answerMatch && <span className="small-talk-global-search-answer">{highlightSearch(searchAnswerExcerpt(result.answer, query, exactSearch))}</span>}
              <span className="small-talk-global-search-meta">{result.questionMatch && result.answerMatch ? 'Pergunta e resposta' : result.questionMatch ? 'Pergunta' : 'Resposta'} · ▶ Abrir no Modo Apresentação</span>
            </button>)}
          </div>
        </>}
    </section>}
    {!conversationBook && <>
    <div className="small-talk-configuration-toggle">
      <button type="button" className="small-talk-icon-button" aria-label="Configurar Modo Caminhada" title="Configurar Modo Caminhada" aria-expanded={settingsOpen} aria-controls="small-talk-settings-panel" onClick={() => setSettingsOpen(v => !v)}><SmallTalkIcon name="settings"/></button>
      <span>Configurar Modo Caminhada</span>
      <button type="button" className="primary-button" disabled={loading || !walkItems.length} onClick={startWalking}><SmallTalkIcon name="play"/> Iniciar Modo Caminhada ({walkItems.length} perguntas)</button>
    </div>
    {settingsOpen && <section id="small-talk-settings-panel" className="small-talk-settings" aria-labelledby="small-talk-settings-title">
      <h3 id="small-talk-settings-title">🚶 Configurar Modo Caminhada</h3>
      <p><strong>Resposta padrão:</strong> edição local, resposta pública ou original importado (nessa ordem).</p>
      <label>Reproduzir resposta padrão <select value={settings.playDefaultAnswer ? 'yes' : 'no'} onChange={e => updateWalking('playDefaultAnswer', e.target.value === 'yes')}><option value="no">NÃO — eu respondo espontaneamente</option><option value="yes">SIM — ouvir minha resposta original</option></select></label>
      <label>Repetições <input type="number" min="1" max={MAX_WALKING_REPEATS} step="1" value={settings.repeatCount} onChange={e => updateWalking('repeatCount', normalizeWalkingRepeats(e.target.valueAsNumber))} /></label>
      <label>Pausa para responder (segundos) <input type="number" min="1" max="90" value={settings.pauseAfterQuestionSeconds} onChange={e => updateWalking('pauseAfterQuestionSeconds', Math.max(1, Math.min(90, Number(e.target.value) || 10)))} /></label>
      <label>Intervalo entre repetições (segundos) <input type="number" min="0" max="10" value={settings.pauseBetweenRepetitionsSeconds} onChange={e => updateWalking('pauseBetweenRepetitionsSeconds', Math.max(0, Math.min(10, Number(e.target.value) || 0)))} /></label>
      <label>Atraso antes da fala · <strong>{settings.speechDelayMs} ms</strong>
        <input type="range" min={0} max={SPEECH_DELAY.max} step={SPEECH_DELAY.step}
          style={{ width: '100%', minHeight: 44, padding: 0 }}
          aria-label="Atraso antes da fala" aria-valuetext={`${settings.speechDelayMs} milissegundos`}
          value={settings.speechDelayMs} onChange={e => updateWalking('speechDelayMs', e.target.valueAsNumber)} />
      </label>
      <small>Antes de cada pergunta e resposta sintetizada. Use 0 ms para desativar.</small>
      <label><input type="checkbox" checked={settings.answeredOnly === true} onChange={e => updateWalking('answeredOnly', e.target.checked)} /> Somente respostas preenchidas</label>
      <label><input type="checkbox" checked={settings.shuffle} onChange={e => updateWalking('shuffle', e.target.checked)} /> Embaralhar perguntas</label>
      <label><input type="checkbox" checked={settings.keepScreenAwake} onChange={e => updateWalking('keepScreenAwake', e.target.checked)} /> Manter tela ligada quando possível</label>
      {settings.answeredOnly && !loading && walkItems.length === 0 && <p className="warning-banner" role="status">Nenhuma pergunta com resposta preenchida corresponde aos filtros selecionados.</p>}
      <p className="settings-dialog-help">Os filtros acima determinam quais perguntas entram na caminhada. Atualmente não há MP3s do Small Talk; o áudio usa a voz inglesa disponível no dispositivo.</p>
      <button type="button" className="primary-button" disabled={loading || !walkItems.length} onClick={startWalking}>▶ Iniciar Modo Caminhada ({walkItems.length} perguntas)</button>
    </section>}
    {editError && <p className="warning-banner" role="alert">{editError}</p>}
    {aiMessage && <p role="status" className="settings-dialog-help">{aiMessage}</p>}
    {geminiPrompt && <div className="small-talk-export-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setGeminiPrompt(''); }}>
      <section className="small-talk-export-modal" role="dialog" aria-modal="true" aria-labelledby="small-talk-gemini-title">
        <header className="small-talk-export-header">
          <h3 id="small-talk-gemini-title">Enviar análise ao {preparedAIProvider === 'chatgpt' ? 'ChatGPT' : 'Gemini'}</h3>
          <button type="button" aria-label="Fechar" onClick={() => setGeminiPrompt('')}>✕</button>
        </header>
        <p>O prompt inclui a pergunta, a resposta e {preparedAIProvider === 'gemini' ? 'os dois frameworks completos' : 'os links para os dois frameworks'}. Primeiro copie; depois abra {preparedAIProvider === 'chatgpt' ? 'o ChatGPT' : 'o Gemini'} e cole na conversa.</p>
        <textarea id="small-talk-gemini-prompt" readOnly value={geminiPrompt} rows={8} aria-label={`Prompt completo para ${preparedAIProvider === 'chatgpt' ? 'o ChatGPT' : 'o Gemini'}`} onFocus={event => event.currentTarget.select()} />
        <div className="small-talk-actions">
          <button type="button" className="primary-button" onClick={() => void copyGeminiPrompt()}>📋 COPIAR PROMPT</button>
          <button type="button" className="primary-button" disabled={!geminiCopied} onClick={openPreparedGemini}>ABRIR {preparedAIProvider === 'chatgpt' ? 'CHATGPT' : 'GEMINI'}</button>
          <button type="button" className="secondary-button" onClick={() => setGeminiPrompt('')}>Cancelar</button>
        </div>
        {geminiCopied && <p role="status">✓ Cópia confirmada pelo navegador. Agora abra a IA e cole o prompt na conversa.</p>}
        {geminiCopyError && <div role="alert"><p>{geminiCopyError}</p><button type="button" className="secondary-button" onClick={() => setGeminiCopied(true)}>JÁ COPIEI MANUALMENTE</button></div>}
      </section>
    </div>}
    {aiManualPrompt && <div className="small-talk-editor"><label htmlFor="small-talk-ai-manual-prompt">Copie manualmente o prompt completo para a IA:</label><textarea id="small-talk-ai-manual-prompt" readOnly value={aiManualPrompt} onFocus={event => event.currentTarget.select()} rows={6} /><button type="button" className="secondary-button" onClick={() => setAiManualPrompt('')}>Fechar prompt</button></div>}
    </>}
    {!conversationBook && <div className="small-talk-backup-actions">
      <button type="button" className="secondary-button" onClick={downloadEdits}>⬇ Backup privado (perguntas + respostas)</button>
      <label className="small-talk-import-label">⬆ Importar backup
        <input type="file" accept="application/json,.json" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void importEdits(file); event.currentTarget.value = ''; }} />
      </label><span className="settings-dialog-help">Salve no Drive e importe em outro dispositivo. Não há sincronização automática destas edições.</span>
      {backupMessage && <span role="status">{backupMessage}</span>}
    </div>}
    {!conversationBook && !allTopicsSelected && <>
    <div className="small-talk-topic-export-bar">
      {authorMode && <button type="button" className="small-talk-topic-export-trigger" title="Exportar tópico inteiro"
        aria-label="Exportar tópico inteiro" disabled={loading || !topic || topic.topicId !== topicId}
        onClick={prepareTopicExport}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
          strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 16V3m0 0-4 4m4-4 4 4"/>
          <path d="M4 14v4a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-4"/>
        </svg>
        <span>Exportar tópico inteiro</span>
      </button>}
      <button type="button" className="small-talk-topic-export-trigger" disabled={loading || !topic || topic.topicId !== topicId}
        onClick={() => { setNewCardOpen(true); setNewCardError(''); setEditError(''); }}><SmallTalkIcon name="plus"/> <span>Nova pergunta</span></button>
      <button type="button" className="small-talk-topic-export-trigger" aria-label="Imprimir tópico A4" disabled={loading || !topic || topic.topicId !== topicId} onClick={() => setPrintMode('both')}><SmallTalkIcon name="printer"/> <span>Imprimir tópico</span></button>
      <span className="settings-dialog-help">{authorMode ? "Exportação e impressão incluem o tópico inteiro." : "A impressão inclui o tópico inteiro."}</span>
    </div>
    {Object.values(customItems).some(entry => entry.topicId === topicId && entry.deleted && !(topic?.items ?? []).some(item => item.id === entry.item.id)) &&
      <div className="small-talk-backup-actions">
        <button type="button" className="secondary-button" onClick={() => setShowDeleted(v => !v)}>
          {showDeleted ? 'Ocultar removidos' : 'Ver cards pessoais removidos'}
        </button>
        {showDeleted && Object.values(customItems).filter(entry => entry.topicId === topicId && entry.deleted && !(topic?.items ?? []).some(item => item.id === entry.item.id)).map(entry =>
          <div key={entry.item.id} className="small-talk-deleted-card">
            <span>{entry.item.question?.text}</span>
            <button type="button" className="secondary-button" onClick={() => toggleCustomCard(entry.item.id, false)}>Restaurar card</button>
          </div>)}
      </div>}
    </>}
    {!conversationBook && !groupMode && allTopicsSelected && <p className="settings-dialog-help">Todos os tópicos: use Iniciar Modo Caminhada para praticar perguntas misturadas. Para editar, imprimir ou exportar cards, selecione um tópico específico.</p>}
    {!allTopicsSelected && <>
    <header className="results-header">
      <h3>{loading ? 'Carregando...' : `${topic?.title ?? ''} — ${filtered.length} perguntas`}</h3>
      {orderError && <p role="alert">{orderError}</p>}
      {occurrenceError && <p role="alert">{occurrenceError}</p>}
    </header>
    {duplicateMessage && <p role="status" className="settings-dialog-help">{duplicateMessage}</p>}
    <p className="small-talk-answer-summary" role="status">{orderedTopicItems.filter(item => item.enabled && item.question?.text && Boolean(answerFor(item).trim())).length} respondidas · <button type="button" aria-pressed={answerStatusFilter === 'pending'} aria-label={answerStatusFilter === 'pending' ? 'Mostrar todas as perguntas' : 'Mostrar somente perguntas pendentes'} title={answerStatusFilter === 'pending' ? 'Mostrar todas as perguntas' : 'Mostrar somente perguntas pendentes'} onClick={() => setAnswerStatusFilter(current => current === 'pending' ? 'all' : 'pending')} style={{ border: 0, background: 'transparent', color: 'inherit', padding: 0, font: 'inherit', textDecoration: 'underline', textUnderlineOffset: '3px', cursor: 'pointer', fontWeight: answerStatusFilter === 'pending' ? 700 : 400 }}>{orderedTopicItems.filter(item => item.enabled && item.question?.text && !answerFor(item).trim()).length} pendentes{answerStatusFilter === 'pending' ? ' ✓' : ''}</button></p>
    <div className="small-talk-question-list">{filtered.map(item => {
      const original = answerFor(item);
       const hasAnswer = Boolean(original.trim());
      const shown = answerVisible.includes(item.id);
      const modified = Object.prototype.hasOwnProperty.call(answerOverrides, item.id);
      const baseOriginal = personalAnswers?.answersByItemId[item.id]?.original?.segments.map(s => s.text).join('\n\n') ?? '';
      const expanded = expandedCardId === item.id;
      return <article className={'small-talk-question-card' + (expanded ? ' small-talk-card-expanded' : '') + (!hasAnswer ? ' small-talk-card-pending' : '')} id={'small-talk-card-' + item.id} key={item.id}>
        <button type="button" className="small-talk-card-toggle" aria-expanded={expanded}
          aria-controls={'small-talk-card-content-' + item.id}
          onClick={event => {
            // Captura a seção antes de atualizar o estado; o card anterior pode encolher.
            const card = event.currentTarget.closest('.small-talk-question-card');
            setExpandedCardId(current => current === item.id ? null : item.id);
            setOrderingCardId(null);
            if (!expanded) {
              // Aguarda o React expandir este card e recolher o anterior antes de rolar.
              window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
                if (card?.classList.contains('small-talk-card-expanded')) {
                  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }));
            } else {
              if (editorId === item.id) closeEditor();
              if (questionEditorId === item.id) setQuestionEditorId(null);
            }
          }}>
          <span className="small-talk-card-number">{printNumbers[item.id] ?? '—'}.</span>
          <span className="small-talk-card-question">{questionFor(item)}</span>
          {!hasAnswer && <span className="small-talk-answer-indicator is-pending" role="img" aria-label="Sem resposta" title="Sem resposta">!</span>}
           <span className="small-talk-card-chevron" aria-hidden="true">{expanded ? '▴' : '▾'}</span>
        </button>
        {expanded && <div id={'small-talk-card-content-' + item.id} className="small-talk-card-content">
        {authorMode && <div className="small-talk-occurrences" aria-label="Ocorrências desta pergunta no HelloTalk">
          <span>HelloTalk: <strong>{occurrenceCount(item.id)}</strong> ocorrência(s)</span>
          <button type="button" className="small-talk-icon-button" aria-label="Remover uma ocorrência HelloTalk" title="Corrigir ocorrência (-1)" disabled={occurrenceCount(item.id) === 0} onClick={() => changeOccurrence(item.id, -1)}><SmallTalkIcon name="minus"/></button>
          <button type="button" className="small-talk-icon-button" aria-label="Adicionar uma ocorrência HelloTalk" title="Registrar ocorrência (+1)" onClick={() => changeOccurrence(item.id, 1)}><SmallTalkIcon name="plus"/></button>
        </div>}
        <div className="small-talk-question-heading" role="group" aria-label="Ações da pergunta">
          <button type="button" className="small-talk-icon-button" aria-label="Editar pergunta" title="Editar pergunta" onClick={() => openQuestionEditor(item)}><SmallTalkIcon name="edit"/></button>
          <button type="button" className={`small-talk-icon-button${copiedQuestionId === item.id ? ' small-talk-question-copy-success' : ''}`}
            aria-label={copiedQuestionId === item.id ? 'Pergunta copiada' : 'Copiar pergunta'}
            title={copiedQuestionId === item.id ? 'Pergunta copiada!' : 'Copiar pergunta'}
            disabled={!questionFor(item).trim()} onClick={() => void copyQuestion(item)}>
            <SmallTalkIcon name={copiedQuestionId === item.id ? 'check' : 'copy'}/>
          </button>
          {authorMode && onRecord && hasAnswer && questionFor(item).trim() && <button type="button"
            className="small-talk-icon-button" title="Gravar resposta com teleprompter" aria-label="Gravar resposta com teleprompter"
            onClick={()=>onRecord({referenceId:item.id,title:questionFor(item).trim(),text:answerFor(item).trim()})}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="4" width="16" height="13" rx="2"/><path d="M18 9l4-2v7l-4-2M6 8h8M6 12h5M10 17v3M6 20h8"/>
            </svg>
          </button>}
          <ShareStudyButton className="small-talk-icon-button" label="Compartilhar somente a pergunta"
            content={() => studyShareText([`❓ ${questionFor(item).trim()}`], createStudyDeepLink({ module: 'small-talk', id: item.id, topic: topicId, source: sourceLanguage, target: language }))} />
          {editorId !== item.id && <button type="button" className="small-talk-icon-button" aria-label={shown ? 'Ocultar resposta' : 'Ver resposta'} title={shown ? 'Ocultar resposta' : 'Ver resposta'} aria-pressed={shown} onClick={() => reveal(item.id)}><SmallTalkIcon name={shown ? 'eye-off' : 'eye'}/></button>}
          <SmallTalkTeleprompter question={questionFor(item)} answer={original}
            language={language} onStudyState={onStudyState} />
          <button type="button" className="small-talk-icon-button" aria-label="Apresentar pergunta e resposta em tela ampliada" title="Apresentar pergunta e resposta" onClick={() => { setPresentationItemId(item.id); setPresentation({ id: item.id, question: questionFor(item), answer: answerFor(item), number: String(printNumbers[item.id] ?? '—'), topic: topicDisplayName(item.source?.section || topic?.title || 'Small Talk') }); }}>
            <SmallTalkIcon name="presentation"/>
          </button>
          <button type="button" className="small-talk-icon-button" aria-label={orderingCardId === item.id ? 'Ocultar setas de ordenação' : 'Mostrar setas de ordenação'} title={orderingCardId === item.id ? 'Ocultar setas de ordenação' : 'Ordenar pergunta'} aria-pressed={orderingCardId === item.id} onClick={() => setOrderingCardId(current => current === item.id ? null : item.id)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 6h13M8 12h13M8 18h13"/>
              <path d="M3 5h1v4M2.5 9h3M2.5 14c0-1 3-1 3 0 0 1-3 2-3 4h3"/>
            </svg>
          </button>
          {orderingCardId === item.id && <>
            <button type="button" className="small-talk-icon-button" title="Mover pergunta para cima" aria-label="Mover pergunta para cima" disabled={orderedTopicItems[0]?.id === item.id} onClick={() => moveCard(item.id, -1)}><SmallTalkIcon name="arrow-up"/></button>
            <button type="button" className="small-talk-icon-button" title="Mover pergunta para baixo" aria-label="Mover pergunta para baixo" disabled={orderedTopicItems[orderedTopicItems.length - 1]?.id === item.id} onClick={() => moveCard(item.id, 1)}><SmallTalkIcon name="arrow-down"/></button>
          </>}
          {questionCopyError?.id === item.id && <span role="alert" className="small-talk-question-copy-error">{questionCopyError.message}</span>}
          {questionOverrides[item.id] && <button type="button" className="small-talk-restore-button" onClick={() => restoreQuestion(item.id)}>Restaurar pergunta</button>}
        </div>
        {questionEditorId === item.id && <div className="small-talk-editor">
          <label><strong>Editar pergunta (original preservada)</strong>
            <textarea rows={3} value={questionDraft} onChange={e => setQuestionDraft(e.target.value)} spellCheck lang="en-US" /></label>
          <div className="small-talk-actions"><button type="button" className="primary-button" onClick={saveQuestionEditor}>Salvar pergunta</button>
            <button type="button" className="secondary-button" onClick={() => setQuestionEditorId(null)}>Cancelar</button></div>
        </div>}
        {authorMode && <p className="settings-dialog-help">{item.level?.toUpperCase() ?? 'Nível pendente'} · {item.reviewStatus === 'pending' ? 'Revisão editorial pendente' : item.reviewStatus}</p>}
        {(shown || editorId === item.id) && <hr className="small-talk-section-divider" />}
        {editorId === item.id ? <div className="small-talk-actions small-talk-edit-toolbar" role="toolbar" aria-label="Ferramentas de edição da resposta">
          <button type="button" className="small-talk-icon-button" aria-label="Limpar texto da resposta" title="Borracha — limpar o texto" disabled={!draft} onClick={clearAnswerDraft}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m20 20-7.5-7.5M4.7 15.3l8.6-8.6a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L12 20H8a2 2 0 0 1-1.4-.6l-1.9-1.9a2 2 0 0 1 0-2.2Z"/><path d="M12 20h9"/>
            </svg>
          </button>
          <button type="button" className="small-talk-icon-button" aria-label="Desfazer última alteração" title="Desfazer (Ctrl/Cmd + Z)" disabled={!answerEditHistory.past.length} onClick={undoAnswerDraft}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-2"/>
            </svg>
          </button>
          <button type="button" className="small-talk-icon-button" aria-label="Refazer alteração desfeita" title="Refazer (Ctrl/Cmd + Shift + Z ou Ctrl + Y)" disabled={!answerEditHistory.future.length} onClick={redoAnswerDraft}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h2"/>
            </svg>
          </button>
          <button type="button" className="small-talk-icon-button" aria-label="Copiar resposta em edição" title="Copiar texto da resposta em edição" disabled={!draft} onClick={() => void copyAnswerDraft()}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>
            </svg>
          </button>
          <button type="button" className={`small-talk-icon-button${answerPasteSuccess ? ' small-talk-answer-paste-success' : ''}`}
            aria-label={answerPasteSuccess ? 'Resposta colada' : 'Colar resposta da área de transferência'}
            title={answerPasteSuccess ? 'Resposta colada!' : 'Substituir resposta pelo texto copiado'}
            onClick={() => void pasteAnswerDraft()}>
            <SmallTalkIcon name={answerPasteSuccess ? 'check' : 'paste'}/>
          </button>
          {answerCopyMessage && <span role="status" className="settings-dialog-help">{answerCopyMessage}</span>}
        </div> : shown && <div className="small-talk-actions">
          <button type="button" className="small-talk-icon-button" aria-label={favorites.includes(item.id) ? 'Desfavoritar' : 'Favoritar'} title={favorites.includes(item.id) ? 'Desfavoritar' : 'Favoritar'} aria-pressed={favorites.includes(item.id)} onClick={() => toggleFavorite(item.id)}><SmallTalkIcon name="star" filled={favorites.includes(item.id)}/></button>
          <button type="button" className="small-talk-icon-button" aria-label="Duplicar card" title="Duplicar este card no mesmo tópico" onClick={() => duplicateCard(item)}><SmallTalkIcon name="duplicate"/></button>
          <button type="button" className="small-talk-icon-button" aria-label="Editar resposta" title="Editar resposta" onClick={() => openEditor(item)}><SmallTalkIcon name="edit"/></button>
          <button type="button" className="small-talk-icon-button" aria-label="Excluir resposta ativa" title="Excluir resposta ativa" disabled={!original} onClick={() => removeAnswer(item.id)}><SmallTalkIcon name="trash"/></button>
          <ShareStudyButton className="small-talk-icon-button" label="Compartilhar somente a resposta"
            content={() => studyShareText([original.trim() ? `💬 ${original.trim()}` : null], createStudyDeepLink({ module: 'small-talk', id: item.id, topic: topicId, source: sourceLanguage, target: language }))} />
          <button type="button" className="small-talk-icon-button" aria-label="Imprimir esta pergunta e resposta" title="Imprimir apenas este card (A4)" disabled={!questionFor(item).trim()} onClick={() => printCard(item)}><SmallTalkIcon name="printer"/></button>
          {authorMode && <button type="button" className="small-talk-icon-button" aria-label="Exportar JSON público deste card"
            title="Exportar JSON público deste card" onClick={() => openCardExport(item)}><SmallTalkIcon name="clipboard"/></button>}
          <button type="button" className="small-talk-icon-button small-talk-ai-button"
            aria-label={`Analisar pergunta e resposta com ${aiProvider === 'chatgpt' ? 'ChatGPT' : 'Gemini'}`}
            title={`Analisar com ${aiProvider === 'chatgpt' ? 'ChatGPT' : 'Gemini'}`}
            onClick={() => openAIAnalysis(item)}>
            <img src={aiAssetPath(aiProvider)} width="22" height="22" alt="" aria-hidden="true" />
          </button>
          <button type="button" className="small-talk-icon-button" aria-label="Abrir pergunta e resposta no Google Tradutor" title="Google Tradutor (pergunta + resposta)" disabled={!questionFor(item).trim() && !original.trim()} onClick={() => googleTranslate([questionFor(item).trim(), original.trim()].filter(Boolean).join('\n\n'))}><GoogleTranslateIcon size={21}/></button>
          {modified && <button type="button" className="small-talk-restore-button" title="Recuperar o original importado" aria-expanded={restorePromptId === item.id} onClick={() => setRestorePromptId(current => current === item.id ? null : item.id)}>Restaurar original</button>}
          {!original && !modified && <span className="settings-dialog-help">Sem resposta importada — use o lápis para incluir</span>}
          {modified && <span className="settings-dialog-help">Resposta editada localmente</span>}
          {customItems[item.id] && !(topic?.items ?? []).some(published => published.id === item.id) && <button type="button" className="small-talk-restore-button" title="Remover card pessoal (recuperável)" onClick={() => toggleCustomCard(item.id, true)}>Remover card</button>}
        </div>}
        {editorId !== item.id && shown && original && <p className="small-talk-original" style={{ whiteSpace: 'pre-wrap' }}>{original}</p>}
        {editorId === item.id && <div className="small-talk-editor">
          <label htmlFor={`small-talk-editor-${item.id}`}><strong>{baseOriginal ? 'Editar resposta ativa (original preservado)' : 'Incluir resposta pessoal'}</strong></label>
          <textarea id={`small-talk-editor-${item.id}`} ref={answerEditorRef} autoFocus value={draft} onChange={e => updateAnswerDraft(e.target.value)}
            onKeyDown={event => {
              if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
              const key = event.key.toLowerCase();
              if (key === 'z') {
                event.preventDefault();
                if (event.shiftKey) redoAnswerDraft();
                else undoAnswerDraft();
              } else if (key === 'y' && !event.shiftKey) {
                event.preventDefault();
                redoAnswerDraft();
              }
            }}
            rows={6} spellCheck lang="en-US" />
          <div className="small-talk-actions">
            <button type="button" className="primary-button" onClick={saveEditor}>Salvar resposta</button>
            <button type="button" className="secondary-button" onClick={closeEditor}>Cancelar</button>
          </div>
        </div>}
        {editorId !== item.id && modified && restorePromptId === item.id && <div className="small-talk-restore-warning" role="group" aria-label="Confirmar restauração da resposta">
          <p role="alert"><strong>Atenção:</strong> restaurar o original descartará a edição local desta resposta. Essa operação não poderá ser desfeita.</p>
          <div className="small-talk-actions">
            <button type="button" className="secondary-button" onClick={() => setRestorePromptId(null)}>Cancelar</button>
            <button type="button" className="small-talk-danger-button" onClick={() => restoreAnswer(item.id)}>RESTAURAR ORIGINAL</button>
          </div>
        </div>}
        </div>}
      </article>;
    })}</div>
    </>}
    {!loading && filtered.length === 0 && <p>Nenhuma pergunta corresponde aos filtros.</p>}
    {pendingConfirmation && <div className="small-talk-export-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setPendingConfirmation(null); }}>
      <section className="small-talk-export-modal small-talk-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="small-talk-confirm-title" aria-describedby="small-talk-confirm-description">
        <header className="small-talk-export-header">
          <h3 id="small-talk-confirm-title">Confirmar remoção</h3>
          <button type="button" aria-label="Fechar" onClick={() => setPendingConfirmation(null)}>✕</button>
        </header>
        <p id="small-talk-confirm-description">{pendingConfirmation.kind === 'remove-card'
          ? 'Remover este card pessoal da prática? Ele continuará disponível para restauração neste tópico.'
          : 'Ocultar esta resposta ativa? O original será preservado e poderá ser restaurado.'}</p>
        <div className="small-talk-actions">
          <button type="button" className="secondary-button" onClick={() => setPendingConfirmation(null)}>Cancelar</button>
          <button type="button" className="small-talk-danger-button" onClick={() => {
            const { kind, id } = pendingConfirmation;
            setPendingConfirmation(null);
            if (kind === 'remove-card') applyCustomCardDeletion(id, true);
            else applyRemoveAnswer(id);
          }}>REMOVER</button>
        </div>
      </section>
    </div>}
    {newCardOpen && <div className="small-talk-export-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setNewCardOpen(false); }}>
      <section className="small-talk-export-modal" role="dialog" aria-modal="true" aria-labelledby="small-talk-add-title">
        <header className="small-talk-export-header"><h3 id="small-talk-add-title">＋ Nova pergunta — {topic?.title}</h3>
          <button type="button" aria-label="Fechar" onClick={() => setNewCardOpen(false)}>✕</button></header>
        <label>Pergunta em inglês <textarea rows={3} value={newQuestion} onChange={e => setNewQuestion(e.target.value)} lang="en-US" spellCheck /></label>
        <label>Resposta em inglês (opcional) <textarea rows={5} value={newAnswer} onChange={e => setNewAnswer(e.target.value)} lang="en-US" spellCheck /></label>
        <label>Nível CEFR <select value={newLevel} onChange={e => setNewLevel(e.target.value as typeof newLevel)}>
          <option value="">Sem classificação</option>{(['a1','a2','b1','b2','c1'] as const).map(v => <option key={v} value={v}>{v.toUpperCase()}</option>)}
        </select></label>
        <p>Este card será salvo somente neste dispositivo. Faça backup privado ou exporte o tópico inteiro para publicar após revisão.</p>
        {newCardError && <p className="warning-banner" role="alert">{newCardError}</p>}
        <div className="small-talk-actions"><button type="button" className="primary-button" disabled={!newQuestion.trim()} onClick={addCard}>Salvar nova pergunta</button>
          <button type="button" className="secondary-button" onClick={() => setNewCardOpen(false)}>Cancelar</button></div>
      </section>
    </div>}
    {printMode && <div className="small-talk-export-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setPrintMode(null); }}>
      <section className="small-talk-export-modal" role="dialog" aria-modal="true" aria-labelledby="small-talk-print-title">
        <header className="small-talk-export-header"><h3 id="small-talk-print-title">🖨️ Imprimir tópico A4</h3><button type="button" aria-label="Fechar" onClick={() => setPrintMode(null)}>✕</button></header>
        <p>Imprime as perguntas exibidas na tela, na mesma ordem e numeração, respeitando os filtros e a ordenação selecionados.</p>
        <label>Formato <select value={printMode} onChange={e => setPrintMode(e.target.value as 'both' | 'questions')}>
          <option value="both">Perguntas e respostas</option><option value="questions">Somente perguntas com espaço para anotações</option>
        </select></label>
        <div className="small-talk-actions"><button type="button" className="primary-button" onClick={() => printTopic(printMode)}>Abrir impressão</button>
          <button type="button" className="secondary-button" onClick={() => setPrintMode(null)}>Cancelar</button></div>
      </section>
    </div>}
    {authorMode && topicExport && <div className="small-talk-export-overlay"
      onMouseDown={event => { if (event.target === event.currentTarget) setTopicExport(null); }}>
      <section className="small-talk-export-modal" role="dialog" aria-modal="true"
        aria-labelledby="small-talk-topic-export-title">
        <header className="small-talk-export-header">
          <h3 id="small-talk-topic-export-title">Exportar tópico inteiro</h3>
          <button type="button" aria-label="Fechar exportação do tópico"
            onClick={() => setTopicExport(null)}>✕</button>
        </header>
        <p><strong>Arquivo:</strong> <code>{topicExport.topicId}.json</code></p>
        <p><strong>{topicExport.count}</strong> cards; <strong>{topicExport.answered}</strong> com resposta;
          <strong> {topicExport.edited}</strong> com edição local.</p>
        <p>O arquivo preserva o contrato completo do catálogo. Ele substitui <strong>o arquivo inteiro</strong> em
          <code> public/small-talk/en-US/topics/{topicExport.topicId}.json</code>,
          após sua revisão no VS Code. As respostas vazias permanecem sem texto.</p>
        <p><strong>Atenção:</strong> respostas importadas e edições locais podem conter dados pessoais.
          Revise antes de publicar. Exportar não publica nem sincroniza os dados.</p>
        <label className="small-talk-export-consent">
          <input type="checkbox" checked={topicExportApproved}
            onChange={event => setTopicExportApproved(event.target.checked)} />
          Confirmo que quero exportar as respostas deste tópico para revisão e possível publicação.
        </label>
        <div className="small-talk-actions">
          <button type="button" className="primary-button" disabled={!topicExportApproved}
            onClick={() => void shareOrDownloadTopic()}>Compartilhar / Salvar no Drive</button>
          <button type="button" className="secondary-button" disabled={!topicExportApproved}
            onClick={downloadTopicJson}>Baixar JSON</button>
          <button type="button" className="secondary-button"
            onClick={() => setTopicExport(null)}>Fechar</button>
        </div>
        {topicExportStatus && <p role="status">{topicExportStatus}</p>}
      </section>
    </div>}
    {authorMode && exportCard && <div className="small-talk-export-overlay"
      onMouseDown={event => { if (event.target === event.currentTarget) setExportCard(null); }}>
      <section className="small-talk-export-modal" role="dialog" aria-modal="true" aria-labelledby="small-talk-export-title">
        <header className="small-talk-export-header">
          <h3 id="small-talk-export-title">Exportar card para JSON público</h3>
          <button type="button" aria-label="Fechar exportação" onClick={() => setExportCard(null)}>✕</button>
        </header>
        <p><strong>Arquivo de destino:</strong> <code>public/small-talk/en-US/topics/{topicId}.json</code></p>
        <p>O JSON abaixo é somente o objeto do card. Substitua o item com o mesmo ID dentro de <code>items</code>; não substitua o arquivo inteiro.</p>
        <textarea readOnly spellCheck={false} aria-label="JSON do card" value={exportCard.json} rows={12}
          onFocus={event => event.currentTarget.select()} />
        <label className="small-talk-export-consent">
          <input type="checkbox" checked={exportApproved} onChange={event => setExportApproved(event.target.checked)} />
          Confirmo que revisei esta pergunta e resposta e autorizo sua publicação para todos os usuários.
        </label>
        <div className="small-talk-actions">
          <button type="button" className="secondary-button" onClick={() => void copyCardText()}>📋 Copiar pergunta + resposta</button>
          <button type="button" className="primary-button" disabled={!exportApproved} onClick={() => void copyCardJson()}>Copiar JSON</button>
          <button type="button" className="secondary-button" disabled={!exportApproved} onClick={downloadCardJson}>Baixar JSON</button>
          <button type="button" className="secondary-button" onClick={() => setExportCard(null)}>Fechar</button>
        </div>
        {exportMessage && <p role="status">{exportMessage}</p>}
      </section>
    </div>}

    {presentation && <SmallTalkPresentation language={language} onLoadPendingReport={authorMode ? loadPendingReport : undefined} data={presentation} onClose={() => setPresentation(null)} onSaveAnswer={(id, answer) => { const item = topic?.items.find(candidate => candidate.id === id); setAnswerOverrides(saveAnswerOverride(id, answer, item?.answer?.text)); setAnswerVisible(old => old.includes(id) ? old : [...old, id]); }} onSaveQuestion={(id, question) => { const item = topic?.items.find(candidate => candidate.id === id); setQuestionOverrides(saveQuestionOverride(id, question, item?.question?.text)); }} onPrintCard={(id) => { const item = filtered.find(candidate => candidate.id === id); if (item) printCard(item); }}
      navigation={{
        count: filtered.length,
        initialIndex: Math.max(0, filtered.findIndex(item => item.id === presentationItemId)),
        getItem: (position) => {
          const item = filtered[position];
          return {
            id: item.id,
            question: questionFor(item),
            answer: answerFor(item),
            number: String(printNumbers[item.id] ?? '—'),
            topic: topicDisplayName(item.source?.section || topic?.title || 'Small Talk')
          };
        }
      }} />}

  </section>;
}
