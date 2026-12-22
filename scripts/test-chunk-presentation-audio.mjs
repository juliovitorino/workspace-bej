import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';

// Execute the real service in a browser-like environment. Only the two
// external service imports are replaced, not the playback implementation.
const source = stripTypeScriptTypes(readFileSync('src/features/study/neuralExampleAudio.ts', 'utf8'))
  .replace(/import \{ studyTracker \} from "[^"]+";/, '')
  .replace(/import \{ cancelStudyAudio, speakStudyAudio \} from "[^"]+";/, '')
  .replace(/\bexport (?=(?:async )?function |const )/g, '');
const exports = '\nObject.assign(api, { playNeuralExampleAudio, cancelNeuralExampleAudio, preparePresentationMedia, disposePresentationMedia, setNeuralVoice });';

function harness() {
  const players = [], speech = [], sources = [], timers = new Map(), plays = [];
  let now = 0, timerId = 0, gesture = false, failures = 0, hang = false;
  let permissionRequired = true;
  const session = { type: 'auto' };
  class AudioMock {
    constructor(url = '') { this.src = url; this.currentTime = 0; players.push(this); }
    getAttribute(name) { return name === 'src' ? this.src : null; }
    removeAttribute() { this.src = ''; }
    load() { this.loads = (this.loads ?? 0) + 1; }
    pause() { this.paused = true; }
    play() {
      plays.push({ player: this, url: this.src });
      if (gesture) this.unlocked = true;
      if (permissionRequired && !this.unlocked) return Promise.reject(Error('NotAllowedError'));
      if (this.src.startsWith('data:')) return Promise.resolve();
      if (failures > 0) { failures--; return Promise.reject(Error('Playback failed')); }
      if (hang) return new Promise(() => {});
      this.paused = false;
      this.onplaying?.();
      return Promise.resolve();
    }
  }
  const api = {};
  const context = vm.createContext({
    api, Audio: AudioMock, navigator: { userAgent: 'iPhone', audioSession: session },
    localStorage: { getItem: () => null, setItem() {} },
    studyTracker: { media() {} },
    window: { speechSynthesis: { getVoices: () => [], cancel() {} } },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    cancelStudyAudio: () => api.cancelNeuralExampleAudio(),
    speakStudyAudio: utterance => { speech.push(utterance); utterance.onstart?.(); },
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: now + ms }); return timerId; },
    clearTimeout: id => timers.delete(id)
  });
  vm.runInContext(source + exports, context);
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  const advance = async ms => {
    const until = now + ms;
    while (true) {
      const entry = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!entry || entry[1].at > until) break;
      const [id, timer] = entry;
      now = timer.at; timers.delete(id); timer.fn(); await flush();
    }
    now = until;
  };
  const prepare = () => {
    gesture = true;
    const player = api.preparePresentationMedia();
    gesture = false;
    return player;
  };
  const example = id => ({ id, exampleItem: `Phrase ${id}`, intent: '',
    mp3: { cedar: `/audio/en-US/cedar/${id}-cedar.mp3`, marin: `/audio/en-US/marin/${id}-marin.mp3` } });
  const play = async (value, player, language = 'en-US') => {
    await api.playNeuralExampleAudio({ example: value, language, presentationMedia: player,
      onSource: result => sources.push(JSON.parse(JSON.stringify(result))) });
    await flush();
  };
  return { api, prepare, example, play, advance, players, plays, speech, sources, timers, session,
    reject: count => { failures = count; }, hang: () => { hang = true; },
    allowLegacy: () => { permissionRequired = false; } };
}

test('actual start gesture primes one silent element, then 35 recordings reuse it', async () => {
  const h = harness();
  const media = h.prepare();
  assert.equal(h.players.length, 1);
  assert.ok(media.unlocked);
  assert.equal(h.session.type, 'playback');
  const wav = Buffer.from(h.plays[0].url.split(',')[1], 'base64');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(40), 400);
  assert.ok(wav.subarray(44).every(sample => sample === 128));
  for (let i = 0; i < 35; i++) {
    const example = h.example(i);
    await h.play(example, media);
    assert.equal(h.plays.at(-1).player, media);
    assert.equal(media.src, example.mp3.cedar);
    assert.deepEqual(h.sources.at(-1), { type: 'mp3', voice: 'cedar' });
    assert.equal(h.timers.size, 0);
    media.onended();
    assert.equal(media.src, example.mp3.cedar, 'preserve the authorized media after ending');
  }
  assert.equal(h.players.length, 1);
  assert.equal(h.speech.length, 0);
  assert.equal(h.sources.length, 35);
  h.api.disposePresentationMedia(media);
  assert.equal(media.src, '');
});

test('missing MP3 uses TTS; next recording still uses the same element and selected voice', async () => {
  const h = harness();
  const media = h.prepare();
  await h.play({ ...h.example('no-audio'), mp3: undefined }, media);
  assert.deepEqual(h.sources.at(-1), { type: 'tts', reason: 'no-mp3' });
  h.api.setNeuralVoice('marin');
  await h.play(h.example('recorded'), media);
  assert.deepEqual(h.sources.at(-1), { type: 'mp3', voice: 'marin' });
  assert.equal(media.src, h.example('recorded').mp3.marin);
  assert.equal(h.players.length, 1);
});

test('initial MP3 rejection retries the same authorized player before synthesis', async () => {
  const h = harness();
  const media = h.prepare();
  h.reject(1);
  await h.play(h.example('retry'), media);
  assert.equal(h.sources.length, 0);
  assert.equal(h.speech.length, 0);
  await h.advance(149);
  assert.equal(h.sources.length, 0);
  await h.advance(1);
  assert.deepEqual(h.sources, [{ type: 'mp3', voice: 'cedar' }]);
  assert.equal(h.players.length, 1);
  assert.equal(h.speech.length, 0);
  assert.equal(h.timers.size, 0);
});

test('two MP3 failures fall back to TTS with an explicit failure reason', async () => {
  const h = harness();
  const media = h.prepare();
  h.reject(2);
  await h.play(h.example('broken'), media);
  await h.advance(150);
  assert.deepEqual(h.sources, [{ type: 'tts', reason: 'mp3-failed' }]);
  assert.equal(h.speech.length, 1);
  assert.equal(h.timers.size, 0);
});

test('pending playback has a bounded retry and fallback, and cancellation invalidates it', async () => {
  const h = harness();
  const media = h.prepare();
  h.hang();
  await h.play(h.example('slow'), media);
  await h.advance(1800);
  assert.equal(h.sources.length, 0);
  await h.advance(150 + 1800);
  assert.deepEqual(h.sources, [{ type: 'tts', reason: 'mp3-failed' }]);
  await h.play(h.example('cancel'), media);
  const obsolete = media.onplaying;
  h.api.cancelNeuralExampleAudio();
  await h.advance(10000);
  obsolete();
  assert.equal(h.sources.length, 1);
  assert.equal(h.timers.size, 0);
});

test('cancelling during retry cannot start the obsolete MP3', async () => {
  const h = harness();
  const media = h.prepare();
  h.reject(1);
  await h.play(h.example('obsolete'), media);
  h.api.cancelNeuralExampleAudio();
  await h.play(h.example('current'), media);
  await h.advance(1000);
  assert.equal(media.src, h.example('current').mp3.cedar);
  assert.equal(h.sources.length, 1);
  assert.equal(h.speech.length, 0);
});

test('legacy player still creates a new element and immediately falls back on failure', async () => {
  const h = harness();
  h.allowLegacy();
  await h.play(h.example('daily-one'), undefined);
  const first = h.players[0];
  await h.play(h.example('daily-two'), undefined);
  assert.equal(h.players.length, 2);
  assert.equal(first.src, '');
  h.reject(1);
  await h.play(h.example('daily-three'), undefined);
  assert.deepEqual(h.sources.at(-1), { type: 'tts', reason: 'mp3-failed' });
  assert.equal(h.timers.size, 0);
});

test('chunk entry point prepares the media on click and passes it only to chunk presentation', () => {
  const chunks = readFileSync('src/components/ChunkFlashcards.tsx', 'utf8');
  const presentation = readFileSync('src/features/daily-phrases/DailyPhrasesPresentation.tsx', 'utf8');
  assert.match(chunks, /function startPresentation\(\) \{[\s\S]*?preparePresentationMedia\(\);[\s\S]*?setPresenting\(true\);/);
  assert.match(chunks, /onClick=\{startPresentation\} aria-label="Iniciar modo apresentação dos chunks"/);
  assert.match(chunks, /presentationMedia=\{presentationMediaRef.current\}/);
  assert.match(presentation, /presentationMedia: chunkMode \? media : undefined/);
  assert.match(chunks, /matches\.find\(example => example.id === favoriteId\)/);
});

// The audio-source callback is diagnostic-only; never render a label over
// the presentation control bar or store it in presentation state.
test('presentation does not render the temporary audio source indicator', () => {
  const presentation = readFileSync('src/features/daily-phrases/DailyPhrasesPresentation.tsx', 'utf8');
  assert.doesNotMatch(presentation, /playedSource|setPlayedSource|Sintetizador ·|Gravação MP3 reproduzida/);
  assert.match(presentation, /presentationMedia: chunkMode \? media : undefined/);
});
