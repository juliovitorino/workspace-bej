import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish, fullBlocks, normalizeContractions, selectFramework } from "../src/components/framework/english.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";
import { groupPhrasalVerbs } from "../src/components/framework/phrasalVerbs.ts";

const snapshot = (text, mode) => {
  const a = analyzeEnglish(text, mode)[0];
  return { framework: a.framework, reason: a.reason, tense: a.tense, kind: a.kind,
    parts: a.parts, blocks: fullBlocks(a.parts).map(({ text, label, status }) => ({ text, label, status })) };
};

for (const mode of ["Auto", "Full", "Simplified"]) {
  test(mode + ": modal perfect contractions are structurally identical", () => {
    for (const modal of ["should", "could", "would", "might", "must", "may", "will", "can", "shall"]) {
      for (const apostrophe of ["'", "’"]) {
        const full = "You " + modal + " have remembered to close the store.";
        const short = "You " + modal + apostrophe + "ve remembered to close the store.";
        assert.deepEqual(snapshot(short, mode), snapshot(full, mode), short);
        const a = snapshot(short, mode);
        assert.equal(a.tense, modal === "will" ? "Future Perfect" : "Modal Perfect");
        assert.deepEqual(a.blocks.map(b => b.text), ["You", modal, "have", "remembered", "to close the store"]);
        assert.equal(a.blocks[3].label, "[verb past participle]");
        assert(a.blocks.every(b => b.status === "valid"));
      }
    }
  });
  test(mode + ": passive, continuous and incorrect participles", () => {
    for (const [short, expanded, tense] of [
      ["You should've been invited.", "You should have been invited.", "Modal Perfect Passive"],
      ["You could’ve been working.", "You could have been working.", "Modal Perfect Continuous"],
      ["I'd've gone home.", "I would have gone home.", "Modal Perfect"],
      ["You should've went home.", "You should have went home.", "Modal Perfect"],
    ]) {
      const a = snapshot(short, mode);
      assert.deepEqual(a, snapshot(expanded, mode), short);
      assert.equal(a.tense, tense, short);
    }
    assert.equal(snapshot("You should've went home.", mode).parts.find(p => p.text === "went").status, "error");
    assert(snapshot("You should've", mode).parts.some(p => p.status === "pending"));
  });
  test(mode + ": subject contractions and contextual d/s", () => {
    for (const [short, expanded] of [
      ["I'm happy.", "I am happy."],
      ["They're working.", "They are working."],
      ["I've eaten.", "I have eaten."],
      ["She'll go.", "She will go."],
      ["I'd gone home.", "I had gone home."],
      ["I'd go home.", "I would go home."],
      ["He's eaten.", "He has eaten."],
      ["She's tired.", "She is tired."],
      ["He's closed the door.", "He has closed the door."],
    ]) assert.deepEqual(snapshot(short, mode), snapshot(expanded, mode), short);
  });
  test(mode + ": double negatives and plain negatives retain grammatical slots", () => {
    for (const [short, full] of [
      ["You shouldn’t’ve gone.", "You should not have gone."],
      ["You couldn't've gone.", "You could not have gone."],
      ["You wouldn't've gone.", "You would not have gone."],
      ["I can't go.", "I cannot go."],
      ["I won't go.", "I will not go."],
    ]) {
      const a = snapshot(short, mode), b = snapshot(full, mode);
      assert.equal(a.tense, b.tense);
      assert.equal(a.kind, b.kind);
      assert.deepEqual(a.blocks.map(x => [x.label, x.status]), b.blocks.map(x => [x.label, x.status]));
      if (/[’']ve/.test(short)) assert.deepEqual(a, b);
    }
  });
}

test("Normalization preserves possessives, ambiguous forms and source boundaries", () => {
  const text = "Someone's bag, John's book: I'd read it.";
  assert.equal(normalizeContractions(text).text, text);
  assert.deepEqual(normalizeContractions("You should’ve remembered.").boundaries, [0, 1, 3, 4]);
  assert.deepEqual(selectFramework("You should've remembered."), selectFramework("You should have remembered."));
  const results = analyzeEnglish("You've eaten. You should've gone.");
  assert.equal(results.length, 2);
  assert.equal(results[0].tense, "Present Perfect");
  assert.equal(results[1].tense, "Modal Perfect");
});

test("Catalog chunks keep original spelling and correct alignment after expansion", () => {
  const current = { id: "close", examples: [{ enIntent: "close the store" }] };
  const sentence = "You should’ve remembered to close the store.";
  const result = inspectIntention(sentence, current, analyzeEnglish(sentence)).refined[0];
  assert.equal(result.parts.find(p => p.role === "Chunk")?.text, "close the store");
  assert.deepEqual(result.parts.slice(0, 4).map(p => p.text), ["You", "should", "have", "remembered"]);
  const whole = { id: "whole", examples: [{ enIntent: "You should've remembered" }] };
  const matched = inspectIntention(sentence, whole, analyzeEnglish(sentence)).refined[0];
  assert.equal(matched.parts[0].text, "You should’ve remembered");
  assert.equal(matched.parts[0].role, "Chunk");
});

test("Phrasal verb grouping and pronoun-order correction retain original sentence", () => {
  for (const [sentence, error] of [
    ["You should've given it up.", false],
    ["You should've given up it.", true],
  ]) {
    const result = groupPhrasalVerbs(fullBlocks(analyzeEnglish(sentence)[0].parts), sentence);
    const hit = result.find(b => b.phrasal);
    assert.equal(hit.phrasal.name, "give up");
    assert.equal(Boolean(hit.phrasal.issue), error);
    if (error) assert.equal(hit.phrasal.issue.suggestion, "You should've given it up.");
  }
});

test("A catalog chunk containing a contracted modal retains its embedded phrasal verb", () => {
  const current = { id: "give-up", examples: [{ enIntent: "You should've given it up" }] };
  const sentence = "You should've given it up.";
  const result = inspectIntention(sentence, current, analyzeEnglish(sentence)).refined[0];
  const hit = groupPhrasalVerbs(fullBlocks(result.parts), sentence).find(b => b.phrasal);
  assert.equal(hit?.phrasal.name, "give up");
  assert.equal(hit.block.text, "You should've given it up");
  assert.equal(hit.phrasal.embedded.before, "You should've");
});
