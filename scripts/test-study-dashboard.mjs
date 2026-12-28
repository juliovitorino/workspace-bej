import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

const require = createRequire(import.meta.url), cache = new Map();
function load(file) {
  file = resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const output = transpileModule(readFileSync(file, 'utf8').replaceAll('import.meta.url', JSON.stringify('file:///study-lock-tests/entry.js')), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
  const localRequire = id => {
    if (!id.startsWith('.')) return require(id);
    const base = resolve(dirname(file), id);
    return load([base + '.ts', base + '.tsx', base].find(p => existsSync(p) && statSync(p).isFile()));
  };
  vm.runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: file })(localRequire, module, module.exports);
  return module.exports;
}
const storage = load('src/features/study/studyStorage.ts');
const { StudyClock, recoverCheckpoint, localDay, IDLE_MS } = load('src/features/study/studyTrackingService.ts');
const { studyStats, currentWeekStart } = load('src/features/study/studyStats.ts');
const { moduleChartValues, EXTRA_MODULE_PREFIX, OTHER_SUBCATEGORY_MODULE_PREFIX } = load('src/features/study/studyModuleChart.ts');
const { emptyStore, backupOf, parseStudyBackup, mergeStudyData, consolidateStudyBackup, writeStudyStore, readStudyStore, totalSeconds, STUDY_KEY, StudyError } = storage;
const code = expected => e => e instanceof StudyError && e.code === expected;
const rawStore = new Map([['bej-favorite-chunks', '[{"id":"keep","language":"en-US"}]'], ['interface-theme', 'dark']]);
let failWrite = false;
const disk = { get length() { return rawStore.size; }, key: i => [...rawStore.keys()][i] ?? null, getItem: key => rawStore.get(key) ?? null, removeItem: key => rawStore.delete(key), setItem(key, value) { if (failWrite) throw new DOMException('Quota', 'QuotaExceededError'); rawStore.set(key, value); } };
assert.equal(totalSeconds(readStudyStore(disk).studyData), 0);
const empty = backupOf(emptyStore());
assert.equal(totalSeconds(parseStudyBackup(JSON.stringify(empty)).studyData), 0);
assert.equal(empty.application, 'Brazilian English Journey');
// Both screens share a clock, but only free writing belongs to Escrita.
{
  let id = 0;
  const clock = new StudyClock(() => `session-free-writing-${++id}`);
  const now = new Date(2026, 9, 17, 10).getTime();
  const basic = { module: "basic-training", mode: "manual", language: "en-US", sourceLanguage: "pt-BR" };
  const writing = { ...basic, category: "writing" };
  clock.set(writing, true, now);
  clock.set(writing, false, now + 8000);
  clock.set(writing, true, now + 13000);
  const checkpoint = clock.set(basic, true, now + 16000);
  assert.equal(checkpoint.activeSeconds, 11);
  const saved = recoverCheckpoint({ ...emptyStore(), activeSession: checkpoint });
  const stats = studyStats(parseStudyBackup(JSON.stringify(backupOf(saved))).studyData,
    { language: "all", period: "all", mode: "all", module: "all" });
  assert.equal(stats.byExtraCategory.writing, 11);
  assert.equal(stats.total, 11);
  const bars = moduleChartValues(stats, { module: "all", origin: "all", extraCategory: "all" });
  assert.equal(bars[EXTRA_MODULE_PREFIX + "writing"], 11);
  assert.equal(Object.values(bars).reduce((sum, seconds) => sum + seconds, 0), 11);
  assert.equal(stats.byModule["basic-training"] ?? 0, 0);
  const normal = clock.finish(now + 19000);
  assert.equal(normal.module, "basic-training");
  assert.equal(normal.category, undefined);
  assert.equal(normal.activeSeconds, 3);
  console.log("PASS: free writing counts once in Escrita across pause, backup and return to Basic Training.");
}
const start = new Date(2026, 9, 17, 10, 0, 0).getTime();
let sequence = 0;
const clock = new StudyClock(() => `session-${++sequence}`);
const context = { language: 'en-US', module: 'chunk-favorites', mode: 'manual' };
clock.set(context, true, start);
for (let s = 15; s <= 60; s += 15) clock.snapshot(start + s * 1000);
const beforePause = clock.snapshot(start + 60000);
clock.set(context, false, start + 60000);
assert.equal(clock.snapshot(start + 3600000).activeSeconds, 60, 'pause adds zero time');
clock.set(context, true, start + 3600000);
assert.equal(clock.snapshot(start + 3630000).activeSeconds, 90);
assert.equal(clock.snapshot(start + 3630000).id, beforePause.id, 'cards and pause keep session identity');
const manual = clock.set({ ...context, mode: 'walking' }, true, start + 3630000);
assert.equal(manual.activeSeconds, 90);
const walking = clock.set({ ...context, language: 'es-ES' }, true, start + 3640000);
assert.equal(walking.mode, 'walking'); assert.equal(walking.activeSeconds, 10);
const spanish = clock.set({ ...context, module: 'hashmap' }, true, start + 3660000, start + 3660000 + IDLE_MS);
assert.equal(spanish.language, 'es-ES'); assert.equal(spanish.activeSeconds, 20);
for (let seconds = 15; seconds <= 600; seconds += 15) clock.snapshot(start + 3660000 + seconds * 1000);
const idle = clock.finish(start + 4260000);
assert.equal(idle.activeSeconds, 180, 'Hashmap interval is capped at three minutes');
assert.equal(idle.module, 'hashmap');
const frozen = new StudyClock(() => 'frozen'); frozen.set(context, true, start);
assert.equal(frozen.snapshot(start + 8 * 3600000).activeSeconds, 180, 'a suspended process never confirms the entire sleep gap');
const midnight = new Date(2026, 9, 18, 0, 0, 0).getTime();
const cross = new StudyClock(() => 'midnight'); cross.set(context, true, midnight - 30000);
const midnightRecord = cross.finish(midnight + 30000);
assert.deepEqual(Object.values(midnightRecord.dailySeconds), [30, 30], 'local midnight splits actual active intervals');

const first = { ...emptyStore(), studyData: { ...emptyStore().studyData,
  sessions: [manual, walking, spanish, idle, midnightRecord],
  manualAdjustments: [{ id: 'adjustment-1', language: 'en-US', seconds: 432000, date: '2026-10-16', description: '<img src=x onerror=alert(1)> historical study' }] } };
writeStudyStore(first, disk);
const canonical = readStudyStore(disk);
const backup = backupOf(canonical, new Date(start + 24 * 3600000));
const incoming = parseStudyBackup(JSON.stringify(backup));
const merge = mergeStudyData(emptyStore().studyData, incoming.studyData);
assert.equal(merge.newSessions, 5); assert.equal(merge.newAdjustments, 1);
assert.equal(merge.afterSeconds, 432360);
const restored = consolidateStudyBackup(emptyStore(), incoming, JSON.stringify(emptyStore()));
assert.equal(totalSeconds(restored.studyData), totalSeconds(first.studyData), 'round trip preserves the exact second total');
const again = consolidateStudyBackup(restored, incoming, JSON.stringify(restored));
assert.equal(totalSeconds(again.studyData), 432360, 'repeated restore adds no hours');
assert.equal(mergeStudyData(again.studyData, incoming.studyData).duplicates, 5);

// Two devices consolidate individual records, then exchange the same backup safely.
const deviceSession = (id, hours, language, module, date) => ({ id, language, module, mode: 'manual',
  startedAt: `${date}T08:00:00Z`, endedAt: `${date}T${String(8 + hours).padStart(2, '0')}:00:00Z`, activeSeconds: hours * 3600,
  ...(module === 'extra-activities' ? { category: 'reading', note: 'Book' } : {}) });
const desktop = emptyStore(), mobile = emptyStore();
desktop.studyData.sessions = [deviceSession('desktop-2h', 2, 'en-US', 'hashmap', '2026-10-15')];
mobile.studyData.sessions = [deviceSession('mobile-3h', 3, 'es-ES', 'extra-activities', '2026-10-16'), deviceSession('mobile-2h', 2, 'fr-FR', 'shadowing', '2026-10-17')];
desktop.studyData = backupOf(desktop).studyData;
mobile.studyData = backupOf(mobile).studyData;
const mobileBackup = parseStudyBackup(JSON.stringify(backupOf(mobile)));
const consolidation = mergeStudyData(desktop.studyData, mobileBackup.studyData);
assert.equal(consolidation.currentSeconds, 2 * 3600);
assert.equal(consolidation.afterSeconds - consolidation.currentSeconds, 5 * 3600);
assert.equal(consolidation.newSessions, 2);
const combined = consolidateStudyBackup(desktop, mobileBackup, JSON.stringify(desktop));
assert.equal(totalSeconds(combined.studyData), 7 * 3600);
const repeatedDevice = consolidateStudyBackup(combined, mobileBackup, JSON.stringify(combined));
assert.equal(totalSeconds(repeatedDevice.studyData), 7 * 3600);
assert.equal(mergeStudyData(repeatedDevice.studyData, mobileBackup.studyData).duplicates, 2);
const consolidatedBackup = parseStudyBackup(JSON.stringify(backupOf(combined)));
const mobileCombined = consolidateStudyBackup(mobile, consolidatedBackup, JSON.stringify(mobile));
assert.equal(totalSeconds(mobileCombined.studyData), 7 * 3600);
assert.deepEqual(mobileCombined.studyData.sessions.map(s => s.id).sort(), combined.studyData.sessions.map(s => s.id).sort());
console.log('PASS cross-device: 2h + 5h = 7h, repeated import = 7h, reverse transfer = 7h, different dates/languages and external study preserved.');
const repeated = structuredClone(backup); repeated.studyData.sessions.push(structuredClone(backup.studyData.sessions[0])); repeated.studyData.manualAdjustments.push(structuredClone(backup.studyData.manualAdjustments[0]));
assert.equal(totalSeconds(consolidateStudyBackup(restored, parseStudyBackup(JSON.stringify(repeated)), JSON.stringify(restored)).studyData), 432360);
const conflict = structuredClone(incoming); conflict.studyData.sessions[0].mode = 'walking';
assert.equal(mergeStudyData(restored.studyData, conflict.studyData).conflicts.length, 1);
assert.throws(() => consolidateStudyBackup(restored, conflict, JSON.stringify(restored)), code('conflict'));
const adjustmentConflict = structuredClone(incoming); adjustmentConflict.studyData.manualAdjustments[0].seconds++;
assert.throws(() => consolidateStudyBackup(restored, adjustmentConflict, JSON.stringify(restored)), code('conflict'));
const internalConflict = structuredClone(repeated); internalConflict.studyData.sessions.at(-1).mode = 'walking';
assert.throws(() => parseStudyBackup(JSON.stringify(internalConflict)), code('conflict'));
assert.throws(() => consolidateStudyBackup(restored, incoming, JSON.stringify(emptyStore())), code('stale'));
const otherGoals = structuredClone(incoming); otherGoals.studyData.goals['en-US'] = 999; otherGoals.studyData.goals['fr-FR'] = 600;
const keptGoals = mergeStudyData(restored.studyData, otherGoals.studyData);
assert.equal(keptGoals.studyData.goals['en-US'], 750); assert.equal(keptGoals.studyData.goals['fr-FR'], 600);
assert.equal(keptGoals.goalDifferences.length, 1);
assert.equal(mergeStudyData(restored.studyData, otherGoals.studyData, true).studyData.goals['en-US'], 999);
for (const text of ['{', 'null', '[]', '{"schemaVersion":1}']) assert.throws(() => parseStudyBackup(text), code('invalid'));
for (const mutate of [b => b.studyData.sessions[0].activeSeconds = -1, b => b.studyData.sessions[0].activeSeconds = null,
  b => b.studyData.sessions[0].activeSeconds = 1e12, b => b.studyData.sessions[0].endedAt = '2026-02-30T10:00:00Z',
  b => b.studyData.sessions[0].endedAt = '2025-01-01T00:00:00Z', b => b.studyData.manualAdjustments[0].date = '2026-02-30',
  b => b.studyData.goals['en-US'] = 0, b => b.studyData.sessions[0].language = 'xx', b => b.application = 'another application']) {
  const bad = structuredClone(backup); mutate(bad); assert.throws(() => parseStudyBackup(JSON.stringify(bad)), code('invalid'));
}
assert.throws(() => parseStudyBackup(JSON.stringify({ ...backup, schemaVersion: 2 })), code('version'));
assert.throws(() => parseStudyBackup(' '.repeat(storage.MAX_BACKUP_BYTES + 1)), code('tooLarge'));
const beforeFailure = JSON.stringify([...rawStore]); failWrite = true;
assert.throws(() => writeStudyStore({ ...emptyStore(), studyData: { ...emptyStore().studyData, goals: { 'en-US': 900 } } }, disk), code('storage'));
assert.equal(JSON.stringify([...rawStore]), beforeFailure, 'quota failure leaves all previous data intact'); failWrite = false;
assert.equal(rawStore.get('bej-favorite-chunks'), '[{"id":"keep","language":"en-US"}]'); assert.equal(rawStore.get('interface-theme'), 'dark');
rawStore.set(STUDY_KEY + 'session:broken', '{broken'); assert.throws(() => readStudyStore(disk), code('invalid')); assert.equal(rawStore.get(STUDY_KEY + 'session:broken'), '{broken'); rawStore.delete(STUDY_KEY + 'session:broken');
assert.throws(() => readStudyStore({ getItem() { throw Error('denied'); }, setItem() {} }), code('storage'));
const interrupted = { ...emptyStore(), activeSession: manual };
const recovered = recoverCheckpoint(interrupted);
assert.equal(totalSeconds(recovered.studyData), 90); assert.equal(recovered.activeSession, null);
assert.deepEqual(recoverCheckpoint(recovered), recovered, 'recovery is idempotent and adds no unconfirmed time');
assert.throws(() => backupOf(interrupted), code('stale'));

const filter = { language: 'en-US', module: 'all', mode: 'all', period: 'all', from: '2026-10-01', to: '2026-10-31' };
const stats = studyStats(restored.studyData, filter, new Date(2026, 9, 18, 12));
assert.equal(stats.total, 432340, 'Spanish hours never enter English total');
const manualStats = studyStats(restored.studyData, { ...filter, mode: 'manual' }, new Date(2026, 9, 18, 12));
const walkingStats = studyStats(restored.studyData, { ...filter, mode: 'walking' }, new Date(2026, 9, 18, 12));
assert.equal(manualStats.total + walkingStats.total, stats.total - 432000, 'mode is a dimension, not another sum');
assert.equal(studyStats(restored.studyData, { ...filter, period: 'today' }, new Date(2026, 9, 18, 12)).total, 30);
assert.equal(studyStats(restored.studyData, { ...filter, period: 'today' }, new Date(2026, 9, 18, 12)).streak, 0, 'less than a minute does not make a streak');
assert.equal(localDay(new Date(2026, 9, 17, 0, 1)), '2026-10-17');

// The "This week" filter must use the exact Monday-to-Sunday calendar week
// shown in StudyWeeklyOverview, not the rolling seven-day window.
assert.equal(currentWeekStart('2026-11-13'), '2026-11-09', 'Friday starts on Monday');
assert.equal(currentWeekStart('2026-11-15'), '2026-11-09', 'Sunday belongs to the preceding Monday');
assert.equal(currentWeekStart('2026-11-16'), '2026-11-16', 'Monday begins a new week');
assert.equal(currentWeekStart('2026-11-01'), '2026-10-26', 'week can span a month boundary');
assert.equal(currentWeekStart('2027-01-01'), '2026-12-28', 'week can span a year boundary');
const weeklyFixture = emptyStore().studyData;
weeklyFixture.manualAdjustments = [
  { id: 'previous-sunday', language: 'en-US', date: '2026-11-08', seconds: 111, description: 'Previous week' },
  { id: 'this-monday', language: 'en-US', date: '2026-11-09', seconds: 222, description: 'Monday' },
  { id: 'this-friday', language: 'en-US', date: '2026-11-13', seconds: 333, description: 'Friday' },
  { id: 'this-saturday', language: 'en-US', date: '2026-11-14', seconds: 444, description: 'Saturday' },
];
const weeklyFilter = { ...filter, period: 'week' };
const fridayWeek = studyStats(weeklyFixture, weeklyFilter, new Date(2026, 10, 13, 12));
assert.equal(fridayWeek.from, '2026-11-09');
assert.equal(fridayWeek.to, '2026-11-13');
assert.equal(fridayWeek.total, 555, 'Monday through today; excludes prior Sunday and future Saturday');
assert.equal(fridayWeek.week, fridayWeek.total, 'week total agrees with selected period');
assert.equal(studyStats(weeklyFixture, { ...filter, period: '7' }, new Date(2026, 10, 13, 12)).total, 666,
  'rolling seven days differs from this calendar week');
assert.equal(studyStats(weeklyFixture, weeklyFilter, new Date(2026, 10, 15, 12)).total, 999,
  'Sunday includes the full Monday-to-Sunday week');
assert.equal(studyStats(weeklyFixture, weeklyFilter, new Date(2026, 10, 16, 12)).total, 0,
  'Monday resets the calendar-week period');


// Average study time uses only days with positive activity, for every date range.
const { averageStudySecondsOnActiveDays } = load('src/features/study/studyStats.ts');
const averageFixture = emptyStore().studyData;
averageFixture.manualAdjustments = [
  { id: 'avg-day-1', language: 'en-US', date: '2026-11-01', seconds: 3600, description: 'One hour' },
  { id: 'avg-day-1-extra', language: 'en-US', date: '2026-11-01', seconds: 1800, description: 'Half hour same day' },
  { id: 'avg-day-2', language: 'en-US', date: '2026-11-10', seconds: 5400, description: 'Ninety minutes' },
  { id: 'avg-other-language', language: 'es-ES', date: '2026-11-10', seconds: 3600, description: 'Spanish' },
];
const averageNow = new Date(2026, 10, 12, 12);
const averageFilter = { ...filter, language: 'en-US' };
const last90Average = studyStats(averageFixture, { ...averageFilter, period: '90' }, averageNow);
const allTimeAverage = studyStats(averageFixture, { ...averageFilter, period: 'all' }, averageNow);
assert.equal(last90Average.average, 5400, 'two active days average ninety minutes despite inactive dates');
assert.equal(last90Average.average, allTimeAverage.average, 'last 90 days and all-time agree when all activity is within 90 days');
assert.equal(studyStats(averageFixture, { ...averageFilter, period: '7' }, averageNow).average, 5400, 'rolling seven days includes only active dates');
assert.equal(studyStats(averageFixture, { ...averageFilter, period: 'today' }, averageNow).average, 0, 'period without study has zero average');
const avgEntries = studyEntriesForLanguageForTest(averageFixture);
function studyEntriesForLanguageForTest(data) {
  return data.manualAdjustments.map(a => ({ ...a }));
}
assert.equal(averageStudySecondsOnActiveDays(avgEntries, '2026-11-01', '2026-11-12'), 7200,
  'all-language average aggregates same-date sessions before counting active days');
assert.equal(averageStudySecondsOnActiveDays(avgEntries.filter(e => e.language === 'en-US'), '2026-11-01', '2026-11-12'), 5400);
assert.equal(averageStudySecondsOnActiveDays([], '2026-11-01', '2026-11-12'), 0);
console.log('PASS: average study time excludes inactive days and matches across equivalent ranges.');

// Exercise the real queued persistence path, including an export mid-session.
const { studyTracker } = load('src/features/study/studyTrackingService.ts');
const realNow = Date.now, realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
let fakeNow = start, lastStatus = '';
Date.now = () => fakeNow;
for (const key of [...rawStore.keys()]) if (key.startsWith(STUDY_KEY)) rawStore.delete(key);
globalThis.localStorage = disk;
globalThis.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setInterval() { return 1; }, clearInterval() {} };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(_name, options, fn) {
  return Promise.resolve((typeof options === 'function' ? options : fn)({}));
} } } });
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const unsubscribe = studyTracker.subscribe(status => { lastStatus = status; });
const stop = studyTracker.start(); await settle();
studyTracker.set(context, true); await settle();
fakeNow += 5000; await studyTracker.seal();
const midSessionBackup = backupOf(readStudyStore(disk), new Date(fakeNow));
assert.equal(totalSeconds(midSessionBackup.studyData), 5);
fakeNow += 5000; studyTracker.set(null, false); await studyTracker.seal();
const afterExport = readStudyStore(disk);
assert.equal(afterExport.studyData.sessions.length, 2, 'export seals one ID and continuation gets another');
assert.equal(totalSeconds(afterExport.studyData), 10);
assert.equal(totalSeconds(consolidateStudyBackup(afterExport, midSessionBackup, JSON.stringify(afterExport)).studyData), 10, 'importing the active-session export cannot duplicate the exported segment');
studyTracker.set(context, true); await settle(); fakeNow += 5000; failWrite = true; studyTracker.checkpoint(); await settle();
assert.equal(lastStatus, 'storage');
await assert.rejects(() => studyTracker.seal(), code('storage'));
assert.equal(totalSeconds(readStudyStore(disk).studyData), 10, 'failed checkpoint/export never overwrites confirmed history');
stop(); await settle(); unsubscribe(); failWrite = false;

// Unsupported browsers never use a get/set lease as an atomic lock.
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
const { StudyTracker } = load('src/features/study/studyTrackingService.ts');
const fallbackTracker = new StudyTracker();
const beforeFallback = JSON.stringify([...rawStore]);
const stopFallback = fallbackTracker.start(); fallbackTracker.set(context, true); await settle();
assert.equal(fallbackTracker.hasControl(), false);
await assert.rejects(() => storage.updateStudyStore(s => s), code('unsupported'));
assert.equal(JSON.stringify([...rawStore]), beforeFallback);
stopFallback(); await settle();
Date.now = realNow;
if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
const shadowClock = new StudyClock(() => 'shadowing-thirty-minutes');
shadowClock.set({ language: 'en-US', module: 'shadowing', mode: 'manual' }, true, start);
for (let elapsed = 15000; elapsed <= 1800000; elapsed += 15000) shadowClock.commit(start + elapsed);
const shadowStore = emptyStore(); shadowStore.studyData.sessions.push(shadowClock.finish(start + 1800000));
const shadowBackup = parseStudyBackup(JSON.stringify(backupOf(shadowStore, new Date(start + 3600000))));
let shadowRestored = consolidateStudyBackup(emptyStore(), shadowBackup, JSON.stringify(emptyStore()));
shadowRestored = consolidateStudyBackup(shadowRestored, shadowBackup, JSON.stringify(shadowRestored));
const shadowStats = studyStats(shadowRestored.studyData, { ...filter, module: 'shadowing' }, new Date(start + 3600000));
assert.equal(shadowStats.total, 1800); assert.equal(shadowStats.byModule.shadowing, 1800); assert.equal(shadowStats.byLanguage['en-US'], 1800);
assert.equal(shadowRestored.studyData.sessions.length, 1); assert.equal(shadowRestored.studyData.goals['en-US'], 750);
assert.equal(totalSeconds(shadowRestored.studyData) / (750 * 3600) * 100, 1800 / (750 * 3600) * 100);
console.log('PASS: active/pause/idle/module/language/walking/midnight/checkpoint tracking; empty and valid backups; exact round-trip totals; repeated import; duplicate and conflicting IDs; goal choice; invalid dates/durations/version/JSON; file size; atomic quota failure; isolated storage; filters and streak threshold.');
console.log('PASS: queued runtime writes, active-session export seals and rotates IDs, continued study plus restored export keeps exact totals, checkpoint failure blocks successful export.');
console.log('PASS: unsupported browsers fail closed without altering records.');
console.log('PASS: 30 minutes of Shadowing persist once, filter by module/language, contribute to the English goal, and survive repeated backup restore.');
const newModuleStore = emptyStore();
for (const [module, seconds, language] of [['speaking-game', 65, 'en-US'], ['interpretation', 125, 'fr-FR']]) {
  assert.ok(storage.STUDY_MODULES.includes(module));
  newModuleStore.studyData.sessions.push({ id: `new-${module}`, module, mode: 'manual', language,
    startedAt: new Date(start).toISOString(), endedAt: new Date(start + seconds * 1000).toISOString(), activeSeconds: seconds });
}
const newBackup = parseStudyBackup(JSON.stringify(backupOf(newModuleStore, new Date(start + 3600000))));
let mergedModules = consolidateStudyBackup(emptyStore(), newBackup, JSON.stringify(emptyStore()));
mergedModules = consolidateStudyBackup(mergedModules, newBackup, JSON.stringify(mergedModules));
assert.equal(mergedModules.schemaVersion, 1); assert.equal(mergedModules.studyData.sessions.length, 2);
assert.equal(totalSeconds(mergedModules.studyData), 190);
for (const [module, seconds, language] of [['speaking-game', 65, 'en-US'], ['interpretation', 125, 'fr-FR']]) {
  const stats = studyStats(mergedModules.studyData, { ...filter, language: 'all', module }, new Date(start + 3600000));
  assert.equal(stats.total, seconds); assert.equal(stats.byModule[module], seconds); assert.equal(stats.byLanguage[language], seconds);
}
assert.equal(studyStats(mergedModules.studyData, { ...filter, language: 'en-US', module: 'all' }, new Date(start + 3600000)).total, 65);
console.log('PASS: Speaking Game and Interpretation version-1 backup round trip, repeated restore, exact totals and isolated module/language filters.');

// Dashboard module chart: each extra category is a separate bar without counting the aggregate twice.
const moduleChartStats = {
  byModule: { hashmap: 480, 'extra-activities': 600, previous: 120 },
  byExtraCategory: { conversation: 360, writing: 240, 'private-class': 0, reading: 0, 'active-listening': 0, other: 0 },
  byOtherSubcategory: { shadowing: 0, 'self-speaking': 0, misc: 0 },
};
const moduleChartFilters = { module: 'all', origin: 'all', extraCategory: 'all' };
const moduleBars = moduleChartValues(moduleChartStats, moduleChartFilters);
assert.equal(moduleBars['extra-activities'], undefined);
assert.equal(moduleBars[`${EXTRA_MODULE_PREFIX}conversation`], 360);
assert.equal(moduleBars[`${EXTRA_MODULE_PREFIX}writing`], 240);
assert.equal(Object.values(moduleBars).reduce((sum, value) => sum + value, 0), 1200);
assert.deepEqual(Object.keys(moduleChartValues(moduleChartStats, { ...moduleChartFilters, origin: 'external' })).length, 8);
assert.equal(moduleChartValues(moduleChartStats, { ...moduleChartFilters, origin: 'internal' }).hashmap, 480);
assert.equal(Object.keys(moduleChartValues(moduleChartStats, { ...moduleChartFilters, origin: 'internal' })).some(key => key.startsWith(EXTRA_MODULE_PREFIX)), false);
assert.deepEqual(moduleChartValues(moduleChartStats, { ...moduleChartFilters, extraCategory: 'writing' }), { [`${EXTRA_MODULE_PREFIX}writing`]: 240 });
assert.equal(moduleChartValues(moduleChartStats, { ...moduleChartFilters, module: 'hashmap' }).hashmap, 480);
assert.equal(Object.keys(moduleChartValues(moduleChartStats, { ...moduleChartFilters, module: 'extra-activities' })).length, 8);
console.log('PASS: dashboard module bars split extra activities by category, honor filters, and do not double-count the aggregate.');

// Other studies: split the category into real subcategories, including legacy sessions without a subcategory.
const otherData = {
  ...moduleChartStats,
  byModule: { ...moduleChartStats.byModule, 'extra-activities': 1200 },
  byExtraCategory: { ...moduleChartStats.byExtraCategory, other: 600 },
  byOtherSubcategory: { shadowing: 240, 'self-speaking': 300, misc: 60 },
};
const otherBars = moduleChartValues(otherData, moduleChartFilters);
assert.equal(otherBars[`${EXTRA_MODULE_PREFIX}other`], undefined, 'generic Other studies must not appear');
assert.equal(otherBars.shadowing, 240, 'external Shadowing uses the same key as the dedicated module');
assert.equal(otherBars[`${OTHER_SUBCATEGORY_MODULE_PREFIX}shadowing`], undefined, 'duplicate Shadowing row must not exist');
assert.equal(otherBars[`${OTHER_SUBCATEGORY_MODULE_PREFIX}self-speaking`], 300);
assert.equal(otherBars[`${OTHER_SUBCATEGORY_MODULE_PREFIX}misc`], 60);
assert.equal(Object.values(otherBars).reduce((sum, value) => sum + value, 0), 1800, 'total remains unchanged');
assert.deepEqual(moduleChartValues(otherData, { ...moduleChartFilters, extraCategory: 'other', extraSubcategory: 'shadowing' }), { shadowing: 240 });
assert.equal(Object.keys(moduleChartValues(otherData, { ...moduleChartFilters, origin: 'internal' })).some(key => key.startsWith(OTHER_SUBCATEGORY_MODULE_PREFIX)), false);
assert.match(readFileSync('src/features/study/StudyDashboard.tsx', 'utf8'), /extras\.subcategories/);
console.log('PASS: Other studies ranking shows individual subcategories without double-counting, respecting filters.');
 
// Dedicated and extra-activity Shadowing are one row for all-time, filtered and previous-period rankings.
const unifiedShadowing = {
  ...otherData,
  byModule: { ...otherData.byModule, shadowing: 180 },
};
const unifiedBars = moduleChartValues(unifiedShadowing, moduleChartFilters);
assert.equal(unifiedBars.shadowing, 420, 'dedicated 180s + extra 240s are consolidated');
assert.equal(unifiedBars[`${OTHER_SUBCATEGORY_MODULE_PREFIX}shadowing`], undefined);
assert.equal(Object.values(unifiedBars).reduce((sum, seconds) => sum + seconds, 0), 1980, 'consolidation preserves the total');
assert.equal(moduleChartValues(unifiedShadowing, { ...moduleChartFilters, origin: 'internal' }).shadowing, 180);
assert.equal(moduleChartValues(unifiedShadowing, { ...moduleChartFilters, origin: 'external' }).shadowing, 240);
assert.deepEqual(moduleChartValues(unifiedShadowing, { ...moduleChartFilters, extraCategory: 'other', extraSubcategory: 'shadowing' }), { shadowing: 240 });
assert.equal(moduleChartValues(unifiedShadowing, { ...moduleChartFilters, module: 'shadowing' }).shadowing, 180);
assert.equal(moduleChartValues(unifiedShadowing, { ...moduleChartFilters, module: 'extra-activities' }).shadowing, 240);
assert.equal(moduleChartValues(unifiedShadowing, { ...moduleChartFilters, extraCategory: 'other', extraSubcategory: 'self-speaking' }).shadowing, undefined);
console.log('PASS: Shadowing combines both sources in one ranking row, without losing origin and category filters.');

// Display order (after sorting and zero-value filtering) determines the numbering.
// Only the Time by Module section is numbered; the other dashboard charts stay unchanged.
const dashboardSource = readFileSync('src/features/study/StudyDashboard.tsx', 'utf8');
const studyStyles = readFileSync('src/features/study/study.css', 'utf8');
assert.match(dashboardSource, /entries\.map\(\(\[key, seconds\], index\) => <li key=\{key\}>/);
assert.match(dashboardSource, /sectionId === "study-time-by-module" && <span className="study-module-rank">/);
assert.match(dashboardSource, /index < 3 && seconds > 0 \? <><StudyRankMedal rank=\{\(index \+ 1\) as 1 \| 2 \| 3\}/);
assert.match(dashboardSource, /className="study-module-rank-sr-only">\{index \+ 1\}\./);
assert.match(dashboardSource, /className=\{sectionId === "study-time-by-module" \? "study-module-name" : undefined\}/);
const medalSource = readFileSync('src/features/study/StudyRankMedal.tsx', 'utf8');
assert.match(medalSource, /rank: MedalRank/);
assert.match(medalSource, /1: \{ ribbon:/);
assert.match(medalSource, /2: \{ ribbon:/);
assert.match(medalSource, /3: \{ ribbon:/);
assert.match(medalSource, /aria-hidden="true"/);
assert.match(studyStyles, /#study-time-by-module \.study-rank-medal/);
assert.match(studyStyles, /#study-time-by-module \.study-module-rank-sr-only/);
console.log('PASS: Time by Module awards accessible SVG medals to positive-time podium positions, keeps numeric ranks for others.');


// Time by Module: show the two largest nonzero units without changing other charts.
const { moduleDurationParts, nextModuleValueMode } = load('src/features/study/studyModuleTime.ts');
assert.deepEqual(moduleDurationParts(8 * 3600 + 19 * 60 + 46), [['durationHours', 8], ['durationMinutes', 19]]);
assert.deepEqual(moduleDurationParts(2 * 3600 + 35 * 60 + 12), [['durationHours', 2], ['durationMinutes', 35]]);
assert.deepEqual(moduleDurationParts(15 * 60 + 42), [['durationMinutes', 15], ['durationSeconds', 42]]);
assert.deepEqual(moduleDurationParts(45), [['durationSeconds', 45]]);
assert.deepEqual(moduleDurationParts(0), []);
assert.deepEqual(moduleDurationParts(8 * 3600 + 46), [['durationHours', 8], ['durationSeconds', 46]]);
assert.equal(nextModuleValueMode('both'), 'time');
assert.equal(nextModuleValueMode('time'), 'percentage');
assert.equal(nextModuleValueMode('percentage'), 'recent');
assert.equal(nextModuleValueMode('recent'), 'both');
const moduleTimeComponent = readFileSync('src/features/study/StudyModuleTimeValue.tsx', 'utf8');
assert.doesNotMatch(moduleTimeComponent, /useState<ModuleValueMode>/);
assert.match(moduleTimeComponent, /mode: ModuleValueMode;/);
assert.match(moduleTimeComponent, /onToggle: \(\) => void;/);
assert.match(moduleTimeComponent, /onClick=\{onToggle\}/);
assert.match(dashboardSource, /const \[moduleValueMode, setModuleValueMode\] = useState<ModuleValueMode>\("time"\)/);
assert.match(dashboardSource, /lastActivity=\{latestModuleActivity\[key\]\} now=\{recencyNow\} mode=\{moduleValueMode\} onToggle=\{toggleModuleValueMode\}/);
assert.match(moduleTimeComponent, /className="study-module-value"/);
assert.doesNotMatch(moduleTimeComponent, /study-module-value-desktop|study-module-value-mobile/);
assert.match(moduleTimeComponent, /mode === "percentage" \? percentage : lastActivityLabel/);
assert.match(dashboardSource, /sectionId === "study-time-by-module" && total !== undefined/);
assert.match(dashboardSource, /moduleDuration\(seconds\)/);
assert.match(studyStyles, /#study-time-by-module \.study-module-value \{/);
assert.match(studyStyles, /#study-time-by-module \.study-module-value:focus-visible/);
assert.doesNotMatch(studyStyles, /study-module-value-desktop|study-module-value-mobile/);
const expectedRankingTitles = { 'pt-BR': 'Ranking por módulo', 'en-US': 'Module Ranking', 'es-ES': 'Clasificación por módulo', 'fr-FR': 'Classement par module' };
for (const locale of ['pt-BR', 'en-US', 'es-ES', 'fr-FR']) {
  const translations = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8'));
  assert.equal(translations.study.byModule, expectedRankingTitles[locale]);
  assert.ok(translations.study.toggleModuleTimePercentage, `Missing module toggle label in ${locale}`);
  assert.ok(translations.study.moduleActivityAgo, `Missing relative-time label in ${locale}`);
  assert.ok(translations.study.noModuleActivity, `Missing empty-activity label in ${locale}`);
  for (const unit of ['second', 'minute', 'hour', 'day', 'week', 'month', 'year'])
    for (const suffix of ['One', 'Other']) assert.ok(translations.study.moduleRecencyUnits[unit + suffix], `Missing ${unit + suffix} in ${locale}`);
}
console.log('PASS: ranking title localized, shared four-state toggle on every device and relative-time translations.');
const { moduleLastActivity, moduleRecencyParts } = load('src/features/study/studyModuleRecency.ts');
const at = iso => new Date(iso).getTime();
const records = { sessions: [
  { id: 'old', module: 'small-talk', language: 'en-US', mode: 'manual', activeSeconds: 10, endedAt: '2026-11-10T12:00:00.000Z' },
  { id: 'new', module: 'small-talk', language: 'en-US', mode: 'walking', activeSeconds: 20, endedAt: '2026-11-18T12:00:00.000Z' },
  { id: 'empty', module: 'hashmap', language: 'en-US', mode: 'manual', activeSeconds: 0, endedAt: '2026-11-19T12:00:00.000Z' },
  { id: 'other', module: 'small-talk', language: 'fr-FR', mode: 'manual', activeSeconds: 20, endedAt: '2026-11-19T12:00:00.000Z' },
  { id: 'external', module: 'extra-activities', category: 'conversation', language: 'en-US', mode: 'manual', activeSeconds: 60, endedAt: '2026-11-17T12:00:00.000Z' },
  { id: 'shadow-module', module: 'shadowing', language: 'en-US', mode: 'manual', activeSeconds: 60, endedAt: '2026-11-15T12:00:00.000Z' },
  { id: 'shadow-extra', module: 'extra-activities', category: 'other', subcategory: 'shadowing', language: 'en-US', mode: 'manual', activeSeconds: 60, endedAt: '2026-11-20T12:00:00.000Z' }
], manualAdjustments: [{ id: 'prior', language: 'en-US', seconds: 120, date: '2026-10-01' }] };
const allActivity = moduleLastActivity(records, { language: 'en-US', mode: 'all' });
assert.equal(allActivity['small-talk'], at('2026-11-18T12:00:00.000Z'));
assert.equal(allActivity['hashmap'], undefined, 'unrecorded module has no last activity');
assert.equal(allActivity['extra-category:conversation'], at('2026-11-17T12:00:00.000Z'));
assert.equal(allActivity.shadowing, at('2026-11-20T12:00:00.000Z'), 'latest Shadowing time includes extra activities');
assert.equal(allActivity['extra-other-subcategory:shadowing'], undefined, 'no separate Shadowing recency row');
assert.ok(Number.isFinite(allActivity.previous), 'prior-hours adjustment is represented');
assert.equal(moduleLastActivity(records, { language: 'en-US', mode: 'manual' })['small-talk'], at('2026-11-10T12:00:00.000Z'));
assert.equal(moduleLastActivity(records, { language: 'en-US', mode: 'walking' }).previous, undefined);
assert.equal(moduleLastActivity(records, { language: 'fr-FR', mode: 'all' })['small-talk'], at('2026-11-19T12:00:00.000Z'));
const ref = 1000 * 86400 * 1000;
for (const [seconds, count, unit] of [[2,2,'second'],[60,1,'minute'],[3600,1,'hour'],[5*86400,5,'day'],[14*86400,2,'week'],[150*86400,5,'month'],[730*86400,2,'year']]) {
  assert.deepEqual(moduleRecencyParts(ref - seconds * 1000, ref), { count, unit });
}
assert.deepEqual(moduleRecencyParts(ref + 1000, ref), { count: 0, unit: 'second' }, 'clock skew never shows negative values');
assert.equal(moduleRecencyParts(NaN, ref), null);
console.log('PASS: latest recorded activity per module, language/mode/category filters, and largest-unit relative time.');


// Time by Module bars use the same share-of-total percentage as their labels.
// The track is 100% of study time, never the largest visible module.
const { modulePercentageBarWidth } = load('src/features/study/studyModuleTime.ts');
assert.equal(modulePercentageBarWidth(1800, 3600), 50);
assert.equal(modulePercentageBarWidth(1080, 3600), 30);
assert.equal(modulePercentageBarWidth(720, 3600), 20);
assert.equal(modulePercentageBarWidth(900, 3600), 25);
assert.equal(modulePercentageBarWidth(3600, 3600), 100, 'leader fills the entire track');
assert.equal(modulePercentageBarWidth(2700, 3600), 75, 'runner-up is scaled relative to leader');
assert.equal(modulePercentageBarWidth(1, 3600), 1 / 3600 * 100, 'tiny percentages remain proportional; no 2% floor');
assert.equal(modulePercentageBarWidth(0, 3600), 0);
assert.equal(modulePercentageBarWidth(0, 0), 0);
assert.equal(modulePercentageBarWidth(120, 0), 0);
assert.equal(modulePercentageBarWidth(7200, 3600), 100, 'never exceed the track');
assert.equal(modulePercentageBarWidth(Number.NaN, 3600), 0);
assert.equal(modulePercentageBarWidth(3600, Number.NaN), 0);
assert.equal(modulePercentageBarWidth(-60, 3600), 0);
assert.match(dashboardSource, /modulePercentageBarWidth\(seconds, max\) : seconds \/ scale \* 100/);
assert.match(dashboardSource, /percentage=\{\x60\$\{number\(seconds \/ scale \* 100\)\}%\x60\}/);
assert.doesNotMatch(dashboardSource, /moduleRelativeBarWidth/);
console.log('PASS: Time by Module bar fill matches percentage of total study time, without minimum floor; other charts unchanged.');
 
// The heading skips custom ranges; the full filter still offers custom dates.
const { STUDY_PERIOD_ORDER, STUDY_FILTER_PERIOD_ORDER, nextStudyPeriod } = load('src/features/study/studyStats.ts');
assert.deepEqual([...STUDY_PERIOD_ORDER], ['today', 'yesterday', 'week', '7', '30', 'month', '90', 'all']);
assert.deepEqual([...STUDY_FILTER_PERIOD_ORDER], [...STUDY_PERIOD_ORDER, 'custom']);
assert.equal(nextStudyPeriod('custom'), 'today', 'clicking the heading while on custom returns to today');
for (let i = 0; i < STUDY_PERIOD_ORDER.length; i++) {
  assert.equal(nextStudyPeriod(STUDY_PERIOD_ORDER[i]), STUDY_PERIOD_ORDER[(i + 1) % STUDY_PERIOD_ORDER.length]);
}
assert.match(dashboardSource, /className="study-module-period-button"/);
assert.match(dashboardSource, /onClick=\{cycleModulePeriod\}/);
assert.match(dashboardSource, /setFilters\(current => \(\{ \.\.\.current, period: next \}\)\)/);
assert.doesNotMatch(dashboardSource, /if \(next === "custom"\) setFiltersVisible\(true\)/);
assert.match(dashboardSource, /STUDY_FILTER_PERIOD_ORDER\.map\(key => <option/);
assert.match(studyStyles, /\.study-module-period-button:focus-visible/);
for (const locale of ['pt-BR', 'en-US', 'es-ES', 'fr-FR']) {
  const translations = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8'));
  assert.ok(translations.study.nextPeriod, `Missing next period action label in ${locale}`);
}
console.log('PASS: Time by Module cycles standard periods, skips custom, preserves custom in the full filter and supports four translations.');

// Regression: switching the study language must change the displayed totals,
// including the weekly overview and Days Streak, not only translated captions.
const { studyEntriesForLanguage } = load('src/features/study/studyStats.ts');
const languageFixture = { ...emptyStore().studyData, sessions: [], manualAdjustments: [
  { id: 'pt-study', language: 'pt-BR', date: '2026-11-16', seconds: 120, description: 'Portuguese' },
  { id: 'en-study', language: 'en-US', date: '2026-11-17', seconds: 240, description: 'English' },
  { id: 'es-study', language: 'es-ES', date: '2026-11-18', seconds: 360, description: 'Spanish' },
  { id: 'fr-study', language: 'fr-FR', date: '2026-11-19', seconds: 480, description: 'French' }
]};
const languageNow = new Date(2026, 10, 19, 12);
const languageFilter = { language: 'all', module: 'all', mode: 'all', period: 'week', from: '2026-11-16', to: '2026-11-19' };
for (const [code, expected] of [['pt-BR', 120], ['en-US', 240], ['es-ES', 360], ['fr-FR', 480]]) {
  assert.equal(studyEntriesForLanguage(languageFixture, code).reduce((total, entry) => total + entry.seconds, 0), expected, code + ' weekly entries');
  assert.equal(studyStats(languageFixture, { ...languageFilter, language: code }, languageNow).total, expected, code + ' dashboard total');
}
assert.equal(studyEntriesForLanguage(languageFixture, 'all').reduce((total, entry) => total + entry.seconds, 0), 1200);
const weeklySource = readFileSync('src/features/study/StudyWeeklyOverview.tsx', 'utf8');
assert.match(dashboardSource, /useEffect\(\(\) => \{\s*setFilters\(current => current\.language === language \? current : \{ \.\.\.current, language \}\);\s*\}, \[language\]\)/);
assert.match(dashboardSource, /<StudyWeeklyOverview data=\{displayData!\} language=\{filters\.language\}/);
assert.match(weeklySource, /const entries = studyEntriesForLanguage\(data, language\)/);
assert.match(weeklySource, /for \(const entry of studyEntriesForLanguage\(data, language\)\)/);
assert.doesNotMatch(weeklySource, /studyEntries\(data\)/, 'weekly chart and streak must not aggregate other study languages');
console.log('PASS: dashboard and weekly streak follow all four study languages and keep the explicit all-languages filter.');



// Rocket journey: visual-only, relative to the same historical goal percentage.
const rocketSource = readFileSync('src/features/study/StudyGoalGauges.tsx', 'utf8');
assert.match(rocketSource, /bej-rocket-journey/);
assert.match(rocketSource, /284 \* flightFraction/);
assert.match(rocketSource, /rotate\(\$\{rocketPose\.angle\}\)/, 'rocket rotation follows staged launch pose');
assert.match(rocketSource, /\$\{rocketPose\.y\}/, 'rocket climbs vertically before entering cruise');
assert.match(rocketSource, /flightFraction > 0 && <circle/, 'progress endpoint remains visible');
assert.match(rocketSource, /stroke=\{\x60url\(#bej-rocket-trail-/);
assert.match(rocketSource, /target !== undefined && target > 0 && \(!missionView \|\| isPhoneViewport\)/);
console.log('PASS: rocket and colored trail use the existing historical goal fraction.');

// Rocket animation starts when the goal section enters the viewport.
assert.match(rocketSource, /IntersectionObserver/);
assert.match(rocketSource, /requestAnimationFrame/);
assert.match(rocketSource, /prefers-reduced-motion/);
assert.match(rocketSource, /fraction \* flightProgress/);
console.log('PASS: rocket journey animates on visibility and honors reduced motion.');

// Tapping or keyboard-activating the planet replays the flight.
assert.match(rocketSource, /onClick=\{launchFlight\}/);
assert.match(rocketSource, /onKeyDown=\{event =>/);
assert.match(rocketSource, /event\.key === "Enter" \|\| event\.key === " "/);
assert.match(rocketSource, /cancelAnimationFrame\(flightFrameRef\.current\)/);
console.log('PASS: planet supports mouse, touch and keyboard replay without overlapping animations.');

// The historical gauge is now a needle speedometer animated with the rocket journey.
const speedometerSource = readFileSync('src/features/study/StudySpeedometer.tsx', 'utf8');
assert.match(rocketSource, /import \{ StudySpeedometer \} from/);
assert.match(rocketSource, /<StudySpeedometer percentage=\{percentage\} progress=\{flightProgress\}/);
assert.match(speedometerSource, /rotate\(\$\{angle\} 120 115\)/);
assert.match(speedometerSource, /Math\.min\(1, percentage \/ 100\)\) \* progress/);
assert.match(speedometerSource, /Math\.round\(percentage\)/);
console.log('PASS: historical goal speedometer needle follows scroll animation and displays goal percentage.');

// Three-stage takeoff pauses at 0° and 45° before the horizontal cruise.
assert.match(rocketSource, /elapsedMs <= 500/);
assert.match(rocketSource, /elapsedMs <= 750/);
assert.match(rocketSource, /elapsedMs <= 1000/);
assert.match(rocketSource, /elapsedMs <= 1250/);
assert.match(rocketSource, /angle: 45, y: 39/);
assert.match(rocketSource, /angle: 90, y: 29/);
assert.match(rocketSource, /LAUNCH_DURATION_MS = 1500/);
assert.match(rocketSource, /CRUISE_DURATION_MS = 1800/);
assert.match(rocketSource, /elapsedMs - LAUNCH_DURATION_MS/);
assert.match(rocketSource, /setLaunchElapsedMs\(0\)/);
console.log('PASS: rocket holds at launch, climbs through 45 degrees, then cruises horizontally.');

// Planetary mission coexists with the original journey and is toggled by the speedometer.
const missionSource = readFileSync('src/features/study/StudyPlanetMission.tsx', 'utf8');
assert.match(rocketSource, /useState\(false\)/);
assert.match(rocketSource, /setMissionView\(previous => !previous\)/);
assert.match(rocketSource, /\(!missionView \|\| isPhoneViewport\) && <div className="bej-rocket-journey"/);
assert.match(missionSource, /Missão Espacial BEJ/);
assert.match(missionSource, /const PLANETS/);
assert.match(missionSource, /name: "Netuno", at: 1/);
assert.match(missionSource, /name: "Lua", at: 0\.05/);
assert.match(missionSource, /const routePoint/);
assert.match(missionSource, /const routeTo/);
assert.match(missionSource, /crater|\["Lua", "Marte", "Mercúrio", "Vênus"\]/i);
assert.match(missionSource, /onReplay/);
console.log('PASS: speedometer switches between classic journey and cratered planetary mission.');

// The marker follows the path while the rocket remains offset, linked by a dashed tether.
assert.match(missionSource, /const rocketX =/);
assert.match(missionSource, /const cruiseY =/);
assert.match(missionSource, /headingRadians/);
assert.match(missionSource, /cx=\{position\.x\} cy=\{position\.y\} r="5\.5" fill="#22c55e"/);
assert.match(missionSource, /x1=\{position\.x\} y1=\{position\.y\} x2=\{rocketX\} y2=\{rocketY\}/);
assert.match(missionSource, /strokeDasharray="4 5"/);
assert.match(missionSource, /translate\(\$\{rocketX\} \$\{rocketY\}\)/);
console.log('PASS: green marker follows planetary route and rocket flies offset with dashed tether.');

// Space tributes remain decorative milestones, with keyboard-accessible facts.
assert.match(missionSource, /function SpaceTribute/);
assert.match(missionSource, /kind="webb"/);
assert.match(missionSource, /kind="voyager"/);
assert.match(missionSource, /James Webb Space Telescope/);
assert.match(missionSource, /Voyager 1/);
assert.match(missionSource, /onKeyDown=\{event =>/);
assert.match(missionSource, /selectedTribute &&/);
console.log('PASS: James Webb and Voyager 1 SVG tributes show accessible facts.');

// Switching views restarts the flight clock, not the saved study progress.
assert.match(rocketSource, /const switchMissionView = \(\) => \{/);
assert.match(rocketSource, /setMissionView\(previous => !previous\);\s*launchFlight\(\);/);
assert.match(rocketSource, /onClick=\{switchMissionView\}/);
console.log('PASS: switching between mission views restarts the animation on click.');

// Phone viewports use only the classic journey; tablet/desktop retain the switch.
assert.match(rocketSource, /matchMedia\("\(max-width: 600px\)"\)/);
assert.match(rocketSource, /if \(media\.matches\) setMissionView\(false\)/);
assert.match(rocketSource, /if \(isPhoneViewport\) return/);
assert.match(rocketSource, /disabled=\{isPhoneViewport\}/);
assert.match(rocketSource, /missionView && !isPhoneViewport && <StudyPlanetMission/);
assert.match(rocketSource, /\(!missionView \|\| isPhoneViewport\)/);
console.log('PASS: phone viewports show classic journey only.');

// The ranking opens on studied time, and the weekly total/average omit zero units.
assert.match(dashboardSource, /useState<ModuleValueMode>\("time"\)/);
assert.match(weeklySource, /if \(!hours\) return `\$\{minutes\}min`/);
assert.match(weeklySource, /if \(!minutes\) return `\$\{hours\}h`/);
assert.match(weeklySource, /\{time\(weekTotal\)\}/);
assert.match(weeklySource, /\{time\(Math\.round\(dailyAverage\)\)\}/);
console.log('PASS: ranking defaults to hours and weekly total/average suppress zero units.');


const youtubeData = {
  byModule: { shadowing: 120, "youtube-shadowing": 300 },
  byExtraCategory: { other: 90 },
  byOtherSubcategory: { shadowing: 90 },
};
const youtubeChart = moduleChartValues(youtubeData, { module: 'all', origin: 'all', extraCategory: 'all', extraSubcategory: 'all' });
assert.equal(youtubeChart.shadowing, 510, 'all three Shadowing sources appear in one row');
assert.equal(youtubeChart['youtube-shadowing'], undefined, 'YouTube Shadowing does not duplicate the ranking');
assert.equal(moduleChartValues(youtubeData, { module: 'youtube-shadowing', origin: 'internal', extraCategory: 'all', extraSubcategory: 'all' }).shadowing, 300);
assert.equal(moduleChartValues(youtubeData, { module: 'all', origin: 'external', extraCategory: 'all', extraSubcategory: 'all' }).shadowing, 90);
console.log('PASS: YouTube Shadowing merges with both existing sources in the dashboard.');
