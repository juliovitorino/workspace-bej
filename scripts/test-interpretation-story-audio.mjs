import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const helper = stripTypeScriptTypes(readFileSync("src/features/study/storyAudioPlayback.ts", "utf8"))
  .replace(/\bexport (?=function )/g, "");
const service = stripTypeScriptTypes(readFileSync("src/features/study/studyAudio.ts", "utf8"))
  .replace(/^import .*;$/gm, "")
  .replace(/\bexport (?=function )/g, "");

function harness({ width = 1440, height = 900, reducedMotion = false } = {}) {
  const speech = [], starts = [], scrolls = [], media = [];
  let revision = 0, active = null, finished = 0, errors = 0;
  let throws = false;
  const api = {};
  const context = vm.createContext({
    api,
    studyTracker: { media: (...args) => media.push(args) },
    cancelNeuralExampleAudio() {},
    window: {
      innerWidth: width, innerHeight: height, visualViewport: { height },
      matchMedia: () => ({ matches: reducedMotion }),
      speechSynthesis: {
        speak(utterance) {
          if (throws) throw new Error("Speech not available");
          speech.push(utterance);
        },
        cancel() {}
      }
    }
  });
  vm.runInContext(helper + "\n" + service + "\nObject.assign(api, { storyAudioSegments, playStoryAudio, scrollToSpokenParagraph, speakStudyAudio, cancelStudyAudio });", context);
  function play(title = "Title", paragraphs = [{ text: " First " }, { text: " " }, { text: "Third" }]) {
    revision++;
    api.cancelStudyAudio();
    const current = revision;
    api.playStoryAudio({
      segments: api.storyAudioSegments(title, paragraphs),
      isCurrent: () => current === revision,
      createUtterance: text => ({ text }),
      speak: (utterance, cancelled) => api.speakStudyAudio(utterance, false, cancelled),
      onParagraphStart(index) {
        active = index;
        starts.push(index);
        api.scrollToSpokenParagraph({
          getBoundingClientRect: () => ({ height: index === 2 ? 550 : 90 }),
          scrollIntoView: options => scrolls.push({ ...options })
        });
      },
      onParagraphEnd() { active = null; },
      onFinish() { active = null; finished++; },
      onError() { active = null; errors++; }
    });
  }
  const event = { isTrusted: true };
  return {
    api, play, speech, starts, scrolls, media,
    get active() { return active; }, get finished() { return finished; }, get errors() { return errors; },
    start: (i) => speech[i].onstart(event), end: (i) => speech[i].onend(event),
    fail: (i, error) => speech[i].onerror({ ...event, error }),
    stop() { revision++; api.cancelStudyAudio(); active = null; },
    throwOnSpeak() { throws = true; }
  };
}

test("title stays first and actual paragraph start advances the cursor, skipping empty paragraphs", () => {
  const h = harness();
  h.play();
  assert.equal(h.speech[0].text, "Title");
  assert.deepEqual(h.starts, []);
  h.start(0); h.end(0);
  assert.equal(h.speech[1].text, "First");
  assert.deepEqual(h.starts, []);
  h.start(1); h.start(1);
  assert.deepEqual(h.starts, [0]);
  assert.equal(h.active, 0);
  h.end(1);
  assert.equal(h.active, null);
  assert.equal(h.speech[2].text, "Third");
  h.start(2);
  assert.deepEqual(h.starts, [0, 2]);
  assert.equal(h.active, 2);
  h.end(2);
  assert.equal(h.active, null);
  assert.equal(h.finished, 1);
  assert.equal(h.speech.length, 3);
  assert.equal(h.media.filter(([, playing]) => playing).length, 4); // duplicate start remains the service's existing behaviour
});

test("desktop centres the spoken paragraph; phone preserves the beginning of tall text", () => {
  for (const [dimensions, block] of [[{ width: 1440, height: 900 }, "center"], [{ width: 390, height: 650 }, "start"]]) {
    const h = harness(dimensions);
    h.play(); h.start(0); h.end(0); h.start(1); h.end(1); h.start(2);
    assert.deepEqual(h.scrolls, [
      { behavior: "smooth", block: "center", inline: "nearest" },
      { behavior: "smooth", block, inline: "nearest" }
    ]);
  }
});

test("reduced motion preference disables scroll animation", () => {
  const h = harness({ reducedMotion: true });
  h.play("", [{ text: "First" }]); h.start(0);
  assert.equal(h.scrolls[0].behavior, "instant");
});

test("manual stop or a new story prevents obsolete events from restarting playback", () => {
  const h = harness();
  h.play(); h.start(0); h.end(0); h.start(1);
  h.stop(); h.end(1); h.start(1);
  assert.equal(h.active, null);
  assert.equal(h.speech.length, 2);
  h.play("New", [{ text: "New paragraph" }]); h.end(1);
  h.start(2); h.end(2); h.start(3);
  assert.equal(h.speech[3].text, "New paragraph");
  assert.deepEqual(h.starts, [0, 0]);
});

test("another audio player cancels the full story even if the browser never sends an error", () => {
  const h = harness();
  h.play(); h.start(0); h.end(0); h.start(1);
  h.api.speakStudyAudio({ text: "Individual" });
  assert.equal(h.active, null);
  assert.equal(h.finished, 1);
  h.end(1); h.start(1);
  assert.equal(h.speech.length, 3);
  assert.equal(h.speech[2].text, "Individual");
});

test("speech errors stop the sequence, while cancellation is not reported as an error", () => {
  const h = harness(); h.play(); h.fail(0, "network");
  assert.equal(h.errors, 1);
  assert.equal(h.speech.length, 1);
  const interrupted = harness(); interrupted.play(); interrupted.fail(0, "interrupted");
  assert.equal(interrupted.finished, 1);
  assert.equal(interrupted.errors, 0);
  const unavailable = harness(); unavailable.throwOnSpeak(); unavailable.play();
  assert.equal(unavailable.errors, 1);
});

test("an empty story finishes without queuing speech or scrolling", () => {
  const h = harness(); h.play(" ", [{ text: "" }]);
  assert.equal(h.finished, 1);
  assert.deepEqual(h.speech, []);
  assert.deepEqual(h.scrolls, []);
});
