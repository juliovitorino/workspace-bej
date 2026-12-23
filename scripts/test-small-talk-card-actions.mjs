import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadPureTs(path) {
  const source = readFileSync(path, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const module = { exports: {} };
  const context = { module, exports: module.exports, crypto: globalThis.crypto, Uint8Array, Math, Date, JSON, Object, String, Number };
  vm.runInNewContext(outputText, context, { filename: path });
  return module.exports;
}
function memoryStorage() {
  const entries = new Map();
  return {
    getItem(key) { return entries.get(key) ?? null; },
    setItem(key, value) { entries.set(key, value); },
    removeItem(key) { entries.delete(key); }
  };
}
const cards = loadPureTs('src/features/small-talk/smallTalkCustomItems.ts');
const print = loadPureTs('src/features/small-talk/smallTalkPrintOrder.ts');
const page = readFileSync('src/features/small-talk/SmallTalkPage.tsx', 'utf8');
const walking = readFileSync('src/features/small-talk/SmallTalkWalking.tsx', 'utf8');

function card(id, order, enabled = true, question = 'Original question?') {
  return {
    id, type: 'question-answer', order, enabled, level: 'b1',
    question: { text: question, audio: 'old.mp3' },
    answer: { text: 'Original answer.', audio: 'old-answer.mp3' },
    context: null,
    followUps: [{ id: 'followup-original', text: 'Why?', audio: 'followup.mp3' }],
    linkedIntentionIds: ['chunk-1'], tags: ['speaking'],
    source: { document: 'source', section: 'topic', paragraphIndex: 3 },
    reviewStatus: 'approved'
  };
}
test('duplicates a published card with independent ID and effective edits', () => {
  const storage = memoryStorage();
  const source = card('published', 2);
  const { id, items } = cards.duplicateCustomItem('travel', source, 'Edited question?', 'My current answer.', 7, storage);
  assert.notEqual(id, source.id);
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(items[id].item.question.text, 'Edited question?');
  assert.equal(items[id].item.answer.text, 'My current answer.');
  assert.equal(items[id].item.question.audio, null);
  assert.equal(items[id].item.answer.audio, null);
  assert.equal(items[id].item.order, 7);
  assert.equal(items[id].item.level, 'b1');
  assert.equal(items[id].item.reviewStatus, 'pending');
  assert.equal(items[id].item.followUps[0].text, 'Why?');
  assert.notEqual(items[id].item.followUps[0].id, 'followup-original');
  assert.equal(items[id].item.followUps[0].audio, null);
  assert.equal(source.question.text, 'Original question?');
  assert.equal(source.followUps[0].id, 'followup-original');
  assert.equal(cards.isCustomItems(items), true);
  assert.equal(cards.readCustomItems(storage)[id].item.answer.text, 'My current answer.');
});
test('duplicate of a personal card remains independent and merges through Drive records', () => {
  const storage = memoryStorage();
  const original = cards.createCustomItem('travel', 'My question?', 'My answer.', 'a2', 4, storage);
  const originalId = Object.keys(original)[0];
  const { id, items } = cards.duplicateCustomItem('travel', original[originalId].item, 'My question?', 'My answer.', 5, storage);
  assert.notEqual(id, originalId);
  assert.equal(Object.keys(items).length, 2);
  const remote = cards.mergeCustomItems({}, items);
  assert.equal(Object.keys(remote).length, 2);
  assert.equal(remote[id].item.answer.text, 'My answer.');
});
test('print numbering is stable when walking filters or shuffles', () => {
  const ordered = [card('a', 1), card('disabled', 2, false), card('b', 3), card('blank', 4, true, '  '), card('c', 5)];
  const printable = print.printableSmallTalkItems(ordered, item => item.question.text);
  assert.deepEqual(printable.map(item => item.id).join(','), 'a,b,c');
  const numbers = print.smallTalkPrintNumbers(printable);
  assert.equal(numbers.a, 1);
  assert.equal(numbers.b, 2);
  assert.equal(numbers.c, 3);
  assert.equal(numbers.disabled, undefined);
  const shuffled = [printable[2], printable[0]];
  assert.deepEqual(shuffled.map(item => numbers[item.id]).join(','), '3,1');
});
test('duplicate receives N+1 at the end without changing existing print numbers', () => {
  const items = [card('a', 1), card('b', 2), card('c', 3)];
  const originalNumbers = print.smallTalkPrintNumbers(items);
  const order = print.nextSmallTalkCardOrder(items);
  assert.equal(order, 4);
  const storage = memoryStorage();
  const { items: copies, id } = cards.duplicateCustomItem('travel', items[1], 'B?', 'B answer', order, storage);
  const printed = print.printableSmallTalkItems([...items, copies[id].item].sort((a, b) => a.order - b.order), item => item.question.text);
  assert.equal(printed.map(item => item.id).join(','), 'a,b,c,' + id);
  const nextNumbers = print.smallTalkPrintNumbers(printed);
  for (const item of items) assert.equal(nextNumbers[item.id], originalNumbers[item.id]);
  assert.equal(nextNumbers[id], 4);
  assert.match(page, /orderedIds\.push\(id\)/);
  assert.doesNotMatch(page, /orderedIds\.splice\(position \+ 1, 0, id\)/);
});
test('duplicate goes after all existing cards even when catalog order has gaps', () => {
  const items = [card('a', 10), card('b', 20), card('c', 30)];
  const order = print.nextSmallTalkCardOrder(items);
  assert.equal(order, 31);
  const storage = memoryStorage();
  const { items: copies, id } = cards.duplicateCustomItem('travel', items[0], 'A?', 'A answer', order, storage);
  const printed = [...items, copies[id].item].sort((a, b) => a.order - b.order);
  assert.equal(printed[3].id, id);
  assert.equal(print.smallTalkPrintNumbers(printed)[id], 4);
});
test('duplication scrolls smoothly to the new card after React renders it', () => {
  const duplicateAction = page.slice(page.indexOf('function duplicateCard('), page.indexOf('function toggleCustomCard('));
  assert.match(duplicateAction, /setQuery\(''\); setLevel\('all'\); setFavoritesOnly\(false\)/);
  assert.match(duplicateAction, /window\.requestAnimationFrame\(\(\) => window\.requestAnimationFrame/);
  assert.match(duplicateAction, /document\.getElementById\('small-talk-card-' \+ id\)\?\.scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
});
test('walking shows printed number but does not speak it', () => {
  assert.match(page, /questionNumbers=\{printNumbers\}/);
  assert.match(walking, /questionNumbers\[current\.id\]/);
  assert.match(walking, /speak\(current\.question\?\.text \?\? ''/);
  assert.match(page, /const items = printableSmallTalkItems\(filtered, questionFor\)/);
});
test('duplicate action and card icons use SVG; brand assets stay intact', () => {
  assert.match(page, /aria-label="Duplicar card"[^>]*onClick=\{\(\) => duplicateCard\(item\)\}/);
  assert.match(page, /<SmallTalkIcon name="duplicate"\/>/);
  const actions = page.slice(page.indexOf('aria-label={favorites.includes(item.id)'), page.indexOf('{modified && <button type="button" className="small-talk-restore-button"'));
  for (const icon of ['star', 'edit', 'trash', 'printer', 'clipboard', 'globe']) {
    assert.ok(actions.includes('name="' + icon + '"'), icon);
  }
  assert.match(actions, /<img src=\{aiAssetPath\(aiProvider\)\}/);
});

test('screen and printing use the same filtered sequence and numbering', () => {
  assert.match(page, /const printableItems = printableSmallTalkItems\(filtered, questionFor\)/);
  assert.match(page, /const printNumbers = smallTalkPrintNumbers\(printableItems\)/);
  assert.match(page, /const printedNumber = printNumbers\[item\.id\]/);
  assert.match(page, /const items = printableSmallTalkItems\(filtered, questionFor\)/);
  assert.match(page, /small-talk-print-number">\{printNumbers\[item\.id\]\}/);
  const visible = [card('c', 3), card('a', 1), card('b', 2)];
  const numbered = print.smallTalkPrintNumbers(print.printableSmallTalkItems(visible, item => item.question.text));
  assert.equal(numbered.c, 1);
  assert.equal(numbered.a, 2);
  assert.equal(numbered.b, 3);
});

test('manual card ordering is stored with a timestamp and refreshed after Drive sync', () => {
  assert.match(page, /readCardOrders\(\)/);
  assert.match(page, /updateCardOrder\(topicOrders, topicId, ids\)/);
  assert.match(page, /saveCardOrders\(next\)/);
  assert.match(page, /event\.key === SMALL_TALK_CARD_ORDER_KEY/);
});

test('Small Talk cards start collapsed and expand one card at a time', () => {
  assert.match(page, /const \[expandedCardId, setExpandedCardId\] = useState<string \| null>\(null\)/);
  assert.match(page, /const expanded = expandedCardId === item\.id/);
  assert.match(page, /aria-expanded=\{expanded\}/);
  assert.match(page, /setExpandedCardId\(current => current === item\.id \? null : item\.id\)/);
  assert.match(page, /\{expanded && <div id=\{'small-talk-card-content-' \+ item\.id\}/);
  assert.match(page, /className="small-talk-card-number"/);
  assert.match(page, /className="small-talk-card-question"/);
  assert.match(page, /setExpandedCardId\(id\)/);
});

test('opening a Small Talk card scrolls its wrapper after expansion, not when closing', () => {
  const toggle = page.slice(page.indexOf('className="small-talk-card-toggle"'), page.indexOf('className="small-talk-card-number"'));
  assert.match(toggle, /event\.currentTarget\.closest\('\.small-talk-question-card'\)/);
  assert.match(toggle, /setExpandedCardId\(current => current === item\.id \? null : item\.id\)/);
  assert.match(toggle, /if \(!expanded\) \{/);
  assert.match(toggle, /window\.requestAnimationFrame\(\(\) => window\.requestAnimationFrame/);
  assert.match(toggle, /card\?\.classList\.contains\('small-talk-card-expanded'\)/);
  assert.match(toggle, /card\.scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.match(toggle, /\} else \{\s*if \(editorId === item\.id\)/);
  const css = readFileSync('src/features/small-talk/smallTalk.css', 'utf8');
  assert.match(css, /\.small-talk-question-card \{[^}]*scroll-margin-top: 84px;/);
});

test('expanded card does not duplicate the question while keeping question actions', () => {
  assert.match(page, /className="small-talk-card-question">\{questionFor\(item\)\}/);
  assert.match(page, /className="small-talk-question-heading" role="group" aria-label="Ações da pergunta"/);
  assert.doesNotMatch(page, /small-talk-question-heading"><p><strong>/);
  assert.match(page, /aria-label="Editar pergunta"/);
  assert.match(page, /'Copiar pergunta'/);
});

test('walking speech delay defaults for older settings, preserves zero and respects slider limits', () => {
  const { normalizeSpeechDelay, DEFAULT_WALKING_SETTINGS } = loadPureTs('src/features/small-talk/smallTalkPreferences.ts');
  assert.equal(DEFAULT_WALKING_SETTINGS.speechDelayMs, 300);
  assert.equal(normalizeSpeechDelay(undefined), 300);
  assert.equal(normalizeSpeechDelay(NaN), 300);
  assert.equal(normalizeSpeechDelay(0), 0);
  assert.equal(normalizeSpeechDelay(-300), 0);
  assert.equal(normalizeSpeechDelay(377), 400);
  assert.equal(normalizeSpeechDelay(3000), 2000);
});


test('walking keeps pause and translator available regardless of answer visibility', () => {
  const ast = ts.createSourceFile('SmallTalkWalking.tsx', walking, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(ast.parseDiagnostics.length, 0);
  let toolbar;
  function visit(node) {
    if (ts.isJsxElement(node) && node.openingElement.getText(ast).includes('aria-label="Controles do modo caminhada"')) toolbar = node;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(toolbar);
  const directButtons = toolbar.children.filter(node => ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'button');
  const pause = directButtons.find(node => node.openingElement.getText(ast).includes('onClick={togglePause}'));
  const translate = directButtons.find(node => node.openingElement.getText(ast).includes('onClick={openGoogleTranslate}'));
  assert.ok(pause, 'play/pause must be outside the visibility conditions');
  assert.ok(translate, 'translator must be outside the visibility conditions');
  assert.match(pause.getText(ast), /paused \? 'play' : 'pause'/);
  assert.match(pause.getText(ast), /disabled=\{editing\}/);
});

function walkingActionContext({ paused = false, phase = 'thinking', answer = 'My current answer.', editing = false } = {}) {
  const ast = ts.createSourceFile('SmallTalkWalking.tsx', walking, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const functions = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && ['pauseWalking', 'togglePause', 'openGoogleTranslate'].includes(node.name?.text)) functions.push(node.getText(ast));
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.equal(functions.length, 3);
  const events = [];
  const context = {
    paused, phase, editing, current: { question: { text: '  What do you like?  ' } },
    Date: { now: () => 1000 }, URL,
    thinkingDeadline: { current: 3600 },
    thinkingRemainingRef: { current: paused ? 2600 : null },
    resumeThinking: { current: paused },
    activeAnswer: () => answer,
    setThinkingRemainingMs: value => events.push(['countdown', value]),
    stopAudio: () => events.push(['stop']),
    setPaused: value => { context.paused = value; events.push(['paused', value]); },
    setPhase: value => { context.phase = value; },
    setCopyMessage() {},
    window: { open(url, target, features) { events.push(['open', url, target, features, context.paused]); } }
  };
  vm.runInNewContext(functions.join('\n') + '\nthis.actions = { pauseWalking, togglePause, openGoogleTranslate };', context);
  return { context, events };
}

test('walking translator freezes the countdown before opening and play resumes the same remaining time', () => {
  const { context, events } = walkingActionContext();
  context.actions.openGoogleTranslate();
  assert.deepEqual(events.slice(0, 3), [['countdown', 2600], ['stop'], ['paused', true]]);
  assert.equal(context.phase, 'paused');
  assert.equal(context.resumeThinking.current, true);
  const [, url, target, features, pausedAtOpen] = events[3];
  assert.equal(pausedAtOpen, true);
  assert.equal(target, '_blank');
  assert.equal(features, 'noopener,noreferrer');
  const params = new URL(url).searchParams;
  assert.equal(params.get('text'), 'What do you like?\n\nMy current answer.');
  assert.equal(params.get('sl'), 'en');
  assert.equal(params.get('tl'), 'pt');
  context.actions.togglePause();
  assert.equal(context.paused, false);
  assert.equal(context.thinkingRemainingRef.current, 2600);
  assert.equal(context.resumeThinking.current, true);
});

test('opening translator while already paused does not reset or resume the exercise', () => {
  const { context, events } = walkingActionContext({ paused: true, phase: 'paused', answer: '' });
  context.actions.openGoogleTranslate();
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'open');
  assert.equal(new URL(events[0][1]).searchParams.get('text'), 'What do you like?');
  assert.equal(context.paused, true);
  assert.equal(context.thinkingRemainingRef.current, 2600);
});

test('the shared walking pause stops audio and remains disabled while editing', () => {
  const { context, events } = walkingActionContext({ phase: 'question' });
  context.actions.togglePause();
  assert.deepEqual(events, [['stop'], ['paused', true]]);
  assert.equal(context.phase, 'paused');
  context.editing = true;
  context.actions.togglePause();
  assert.equal(context.paused, true);
  assert.equal(events.length, 2);
});
