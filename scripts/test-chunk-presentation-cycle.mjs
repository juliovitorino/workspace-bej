import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHUNK_AUDIO_RESET_DELAY_MS, startChunkPresentationCycle } from '../src/utils/chunkPresentationCycle.ts';

// Deterministic browser-like timers, including recurring progress ticks.
function harness(t, { audioEnabled = true, durationMs = 10000 } = {}) {
  let now = 0, nextId = 0;
  const timers = new Map();
  const add = (fn, delay, repeat = false) => {
    const id = ++nextId;
    timers.set(id, { fn, delay, repeat, at: now + delay });
    return id;
  };
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (fn, delay) => add(fn, delay));
  t.mock.method(globalThis, 'setInterval', (fn, delay) => add(fn, delay, true));
  t.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));
  t.mock.method(globalThis, 'clearInterval', id => timers.delete(id));
  const advanceBy = ms => {
    const until = now + ms;
    while (true) {
      const entry = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!entry || entry[1].at > until) break;
      const [id, timer] = entry;
      now = timer.at;
      if (timer.repeat) timer.at += timer.delay;
      else timers.delete(id);
      timer.fn();
    }
    now = until;
  };
  const state = { audioEnabled, durationMs, remainingRef: { current: durationMs },
    deadlineRef: { current: null }, audioStartTimerRef: { current: null },
    current: true, locked: false, remaining: durationMs, playing: false, starts: [],
    stops: [], advances: [], advanceBy, timers, cleanup: null };
  state.stopAudio = () => {
    if (state.audioStartTimerRef.current !== null) clearTimeout(state.audioStartTimerRef.current);
    state.audioStartTimerRef.current = null;
    state.playing = false;
    state.stops.push(now);
  };
  state.start = () => {
    state.cleanup = startChunkPresentationCycle({
      durationMs, audioEnabled: state.audioEnabled,
      remainingRef: state.remainingRef, deadlineRef: state.deadlineRef,
      audioStartTimerRef: state.audioStartTimerRef,
      isCurrent: () => state.current,
      isLocked: () => state.locked,
      stopAudio: state.stopAudio,
      speak: () => {
        assert.equal(state.playing, false, 'previous audio must be stopped');
        assert.equal(state.deadlineRef.current, null, 'clock must not run before playback request');
        assert.equal(now - state.stops.at(-1), 150);
        state.playing = true;
        state.starts.push(now);
      },
      onRemaining: left => { state.remaining = left; },
      onAdvance: () => state.advances.push(now)
    });
  };
  state.next = () => {
    state.cleanup();
    state.remainingRef.current = durationMs;
    state.remaining = durationMs;
    state.start();
  };
  return state;
}

test('35 consecutive cards restart audio and receive the entire configured duration', t => {
  assert.equal(CHUNK_AUDIO_RESET_DELAY_MS, 150);
  const h = harness(t);
  h.start();
  for (let card = 0; card < 35; card++) {
    assert.equal(h.remaining, h.durationMs);
    assert.equal(h.deadlineRef.current, null);
    assert.equal(h.timers.size, 1);
    h.advanceBy(149);
    assert.equal(h.starts.length, card);
    assert.equal(h.remaining, h.durationMs);
    h.advanceBy(1);
    assert.equal(h.starts.length, card + 1);
    assert.equal(h.deadlineRef.current, h.starts.at(-1) + h.durationMs);
    assert.equal(h.timers.size, 1);
    h.advanceBy(h.durationMs - 1);
    assert.equal(h.advances.length, card);
    h.advanceBy(1);
    assert.equal(h.advances.at(-1) - h.starts.at(-1), h.durationMs);
    assert.equal(h.timers.size, 0);
    if (card < 34) h.next();
  }
  h.cleanup();
  assert.equal(h.playing, false);
});

test('manual mute starts immediately and unmute preserves unused progress', t => {
  const h = harness(t, { audioEnabled: false });
  h.start();
  assert.equal(h.deadlineRef.current, 10000);
  h.advanceBy(3200);
  h.cleanup();
  assert.equal(h.remainingRef.current, 6800);
  h.audioEnabled = true;
  h.start();
  h.advanceBy(149);
  assert.equal(h.remaining, 6800);
  assert.equal(h.starts.length, 0);
  h.advanceBy(1);
  assert.equal(h.deadlineRef.current, 10150);
  h.advanceBy(6800);
  assert.equal(h.advances.length, 1);
  h.cleanup();
});

test('pause during reset or playback keeps the remaining time and resumes once', t => {
  const h = harness(t);
  h.start();
  h.advanceBy(75);
  const obsolete = h.timers.get(h.audioStartTimerRef.current).fn;
  h.cleanup();
  assert.equal(h.remainingRef.current, 10000);
  h.advanceBy(1000);
  obsolete();
  assert.equal(h.starts.length, 0);
  assert.equal(h.timers.size, 0);
  h.start();
  h.advanceBy(150 + 2500);
  h.cleanup();
  assert.equal(h.remainingRef.current, 7500);
  h.advanceBy(500);
  h.start();
  h.advanceBy(150 + 7500);
  assert.equal(h.starts.length, 2);
  assert.equal(h.advances.length, 1);
  h.cleanup();
});

test('locked phrase repeats with a fresh reset and unlocking permits navigation', t => {
  const h = harness(t, { durationMs: 2000 });
  h.locked = true;
  h.start();
  h.advanceBy(2150);
  assert.equal(h.remaining, 2000);
  assert.equal(h.deadlineRef.current, null);
  assert.equal(h.starts.length, 1);
  h.advanceBy(150);
  assert.equal(h.starts.length, 2);
  h.locked = false;
  h.advanceBy(2000);
  assert.equal(h.advances.length, 1);
  h.cleanup();
});

test('rapid navigation, mute during reset and close cannot start an obsolete phrase', t => {
  const h = harness(t);
  h.start();
  const obsolete = h.timers.get(h.audioStartTimerRef.current).fn;
  h.advanceBy(30);
  h.next();
  obsolete();
  assert.equal(h.starts.length, 0);
  h.advanceBy(30);
  h.cleanup();
  h.audioEnabled = false;
  h.start();
  h.advanceBy(500);
  assert.equal(h.starts.length, 0);
  assert.equal(h.remaining, 9500);
  h.cleanup();
  h.advanceBy(20000);
  assert.equal(h.starts.length, 0);
  assert.equal(h.advances.length, 0);
  assert.equal(h.timers.size, 0);
});

test('celebration cleanup leaves no playback and next card restarts after the break', t => {
  const h = harness(t);
  h.start();
  h.advanceBy(10150);
  h.cleanup();
  h.advanceBy(8400);
  assert.equal(h.starts.length, 1);
  assert.equal(h.timers.size, 0);
  h.next();
  h.advanceBy(150);
  assert.equal(h.starts.length, 2);
  h.cleanup();
});

test('shared presentation uses the synchronized cycle only for the two chunk modules', () => {
  const presentation = readFileSync('src/features/daily-phrases/DailyPhrasesPresentation.tsx', 'utf8');
  const chunks = readFileSync('src/components/ChunkFlashcards.tsx', 'utf8');
  assert.match(presentation, /presentationKind === "chunks" && \(durationKey === "chunk-favorites" \|\| durationKey === "chunk-flashcards"\)/);
  assert.match(presentation, /return startChunkPresentationCycle\(/);
  assert.equal(presentation.match(/if \(resetChunkAudio\) return;/g)?.length, 2);
  assert.match(presentation, /const AUDIO_START_DELAY_MS = 350;/);
  assert.match(chunks, /durationKey=\{mode === "favorites" \? "chunk-favorites" : "chunk-flashcards"\}/);
  assert.match(chunks, /if \(!walking && !presenting\) cancelStudyAudio\(\)/);
});
