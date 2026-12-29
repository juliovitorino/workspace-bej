import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish, fullBlocks } from "../src/components/framework/english.ts";
import { inspect } from "../src/components/framework/inspection.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";

const example = "you couldn't've read this book before me, but I also think jane wouldn't have liked that.";
const expectedLabels = [
  "[<Subject>]", "[modal verb]", "[not]", "[auxiliary verb]",
  "[verb past participle]", "<complement | object>", "[connectors]",
  "[<Subject>]", "[adverb_addition]", "[verb infinitive]", "[<Subject>]",
  "[modal verb]", "[not]", "[auxiliary verb]", "[verb past participle]",
  "<complement | object>",
];
for (const mode of ["Auto", "Full", "Simplified"]) {
  test(mode + ": coordinated and implicit embedded clauses from free writing", () => {
    const [a] = analyzeEnglish(example, mode);
    assert.equal(a.tense, "Modal Perfect · Present Simple · Modal Perfect");
    assert.equal(a.kind, "Compound-complex sentence");
    assert.deepEqual(fullBlocks(a.parts).map(b => b.label), expectedLabels);
    assert(a.parts.every(p => p.status === "valid"));
    assert.deepEqual(a.parts.filter(p => p.role === "Subject").map(p => p.text), ["you", "I", "jane"]);
    assert.equal(a.parts.find(p => p.text === "also").slot, "adverb_addition");
    assert.equal(a.parts.find(p => p.clauseStart === "embedded").text, "jane");
    assert.equal(a.parts.at(-1).role, "Direct object");
    if (mode === "Auto") {
      assert.equal(a.framework, "Full");
      assert.equal(a.reason, "Oração subordinada substantiva");
    }
    const [expanded] = analyzeEnglish(example.replace("couldn't've", "could not have").replace("wouldn't", "would not"), mode);
    assert.equal(expanded.tense, a.tense);
    assert.equal(expanded.kind, a.kind);
    assert.deepEqual(fullBlocks(expanded.parts).map(b => [b.label, b.status]), fullBlocks(a.parts).map(b => [b.label, b.status]));
  });
  test(mode + ": content-clause boundaries and demonstratives", () => {
    for (const [sentence, subject, explicit] of [
      ["I think that Jane would not have liked that.", "Jane", true],
      ["I think Jane likes it.", "Jane", false],
      ["I know that the team has worked hard.", "the team", true],
      ["I think that people work here.", "people", true],
      ["I think John and Mary are here.", "John and Mary", false],
      ["I think that works.", "that", false],
    ]) {
      const [a] = analyzeEnglish(sentence, mode);
      assert.equal(a.parts.find(p => p.clauseStart === "embedded")?.text, subject, sentence);
      assert.equal(a.parts.some(p => p.text === "that" && p.role === "Subordinating conjunction"), explicit, sentence);
      assert(a.parts.every(p => p.status === "valid"), sentence);
    }
    for (const sentence of ["I know that decision.", "I like that book.", "I liked that.", "I know Jane."]) {
      const [a] = analyzeEnglish(sentence, mode);
      assert(!a.parts.some(p => p.clauseStart === "embedded"), sentence);
      assert(a.parts.every(p => p.status === "valid"), sentence);
    }
  });
  test(mode + ": validation and addition/frequency adverbs in clauses", () => {
    const [badAgreement] = analyzeEnglish("I think Jane have eaten.", mode);
    const have = badAgreement.parts.find(p => p.text === "have");
    assert.equal(have.status, "error");
    assert.match(have.note, /has/);
    const [badParticiple] = analyzeEnglish("I think Jane would have went.", mode);
    const went = badParticiple.parts.find(p => p.text === "went");
    assert.equal(went.status, "error");
    assert.match(went.note, /gone/);
    const [adverbs] = analyzeEnglish("I also usually work.", mode);
    assert.deepEqual(adverbs.parts.filter(p => p.role === "Adverb").map(p => p.slot), ["adverb_addition", "adverb_habit"]);
    assert(adverbs.parts.every(p => p.status === "valid"));
    assert(analyzeEnglish("I think Jane would", mode)[0].parts.some(p => p.status === "pending"));
  });
}

test("Inspector retains all three clause groups", () => {
  const [a] = analyzeEnglish(example);
  const { groups, counts } = inspect(a);
  assert.equal(groups.length, 3);
  assert.equal(groups[2].title, "Oração subordinada");
  assert.equal(counts.valid, a.parts.length);
  assert.deepEqual(groups.flatMap(g => g.parts), a.parts);
});

test("Catalog chunks cannot mask the modal-perfect operator chain", () => {
  const a = analyzeEnglish(example);
  const active = { id: "have", examples: [{ enIntent: "have" }] };
  const external = [{ id: "extra", examples: ["wouldn't have liked", "couldn't've", "also"].map(enIntent => ({ enIntent })) }];
  const [refined] = inspectIntention(example, active, a, undefined, external).refined;
  assert.equal(refined.parts.filter(p => p.text === "have" && p.role === "Auxiliary").length, 2);
  assert.equal(refined.parts.find(p => p.text === "liked").role, "Past participle");
  assert(refined.parts.every(p => p.status === "valid"));
  assert(!refined.parts.some(p => p.role === "Chunk"));
});

test("Incremental typing through an embedded clause remains safe", () => {
  for (let i = 1; i <= example.length; i++) assert.doesNotThrow(() => analyzeEnglish(example.slice(0, i)));
});
