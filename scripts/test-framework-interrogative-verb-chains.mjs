import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish, fullBlocks } from "../src/components/framework/english.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";
import { groupPhrasalVerbs } from "../src/components/framework/phrasalVerbs.ts";

const parse = (text, mode = "Auto") => analyzeEnglish(text, mode)[0];
const blocks = a => fullBlocks(a.parts).map(b => [b.text, b.label, b.status]);
const surface = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const cases = [
  ["What have your choices been?", "your choices", "Present Perfect"],
  ["How have your children been?", "your children", "Present Perfect"],
  ["What has your biggest challenge been?", "your biggest challenge", "Present Perfect"],
  ["What have the choices of your students been?", "the choices of your students", "Present Perfect"],
  ["Where have your parents gone?", "your parents", "Present Perfect"],
  ["What had your initial expectations been?", "your initial expectations", "Past Perfect"],
  ["What have your friends been doing?", "your friends", "Present Perfect Continuous"],
  ["What will your team have achieved?", "your team", "Future Perfect"],
  ["What could your team have done?", "your team", "Modal Perfect"],
  ["What will your parents have been doing?", "your parents", "Future Perfect Continuous"],
  ["When will the work have been completed?", "the work", "Future Perfect Passive"],
  ["Why has your team been delayed?", "your team", "Present Perfect Passive"],
  ["Had the team already arrived?", "the team", "Past Perfect"],
  ["Why haven't your parents arrived?", "your parents", "Present Perfect"],
  ["What could your team not have done?", "your team", "Modal Perfect"],
  ["What have your parents been working on?", "your parents", "Present Perfect Continuous"],
  ["Have the books been being repaired?", "the books", "Present Perfect Continuous Passive"],
  ["How many books have your children read?", "your children", "Present Perfect"],
  ["Who have your friends invited?", "your friends", "Present Perfect"],
  ["Which book have your students chosen?", "your students", "Present Perfect"],
  ["Which students have arrived?", "Which students", "Present Perfect"],
  ["Which of your friends have arrived?", "Which of your friends", "Present Perfect"],
  ["How many people have been invited?", "How many people", "Present Perfect Passive"],
  ["What has happened?", "What", "Present Perfect"],
  ["Who has been there?", "Who", "Present Perfect"],
  ["What were your options?", "your options", "Past Simple"],
  ["Does your brother work here?", "your brother", "Present Simple"],
  ["What should your team be doing?", "your team", "Modal Continuous"],
  ["How long had the team been waiting?", "the team", "Past Perfect Continuous"],
];

for (const mode of ["Auto", "Full", "Simplified"]) {
  test(mode + ": screenshot, independent nominal subjects and operator chain", () => {
    const a = parse(cases[0][0], mode);
    assert.deepEqual(blocks(a), [
      ["What", "[ WH ]", "valid"],
      ["have", "[auxiliary verb]", "valid"],
      ["your choices", "[<Subject>]", "valid"],
      ["been", "[verb past participle]", "valid"],
    ]);
    assert.equal(a.tense, "Present Perfect");
    assert.equal(a.kind, "Question");
    assert.deepEqual(a.attempts, mode === "Auto" ? ["Simplified", "Full"] : [mode]);
    for (const [text, subject, tense] of cases) {
      const result = parse(text, mode);
      assert.equal(result.kind, "Question", text);
      assert.equal(result.tense, tense, text);
      assert.equal(result.parts.find(p => p.role === "Subject")?.text, subject, text);
      assert(result.parts.every(p => p.status === "valid"), text + ": " + JSON.stringify(result.parts));
      assert(fullBlocks(result.parts).every(b => b.status === "valid"), text);
      assert.equal(surface(result.parts.map(p => p.text).join(" ")), surface(text), text);
    }
  });
  test(mode + ": agreement, morphology and incomplete questions stay diagnostic", () => {
    for (const [s, wrong, fix] of [
      ["What has your choices been?", "has", "have"],
      ["What have your biggest challenge been?", "have", "has"],
      ["Where had your parents went?", "went", "gone"],
      ["What could your friends have went?", "went", "gone"],
      ["What have your choices be?", "be", "been"],
      ["Which students has arrived?", "has", "have"],
    ]) {
      const p = parse(s, mode).parts.find(p => p.text === wrong);
      assert.equal(p?.status, "error", s);
      assert(p.note.endsWith(fix), s);
    }
    assert.equal(parse("What has your team florped?", mode).parts.find(p => p.text === "florped").status, "unknown");
    for (const s of ["What have your friends", "What have your friends been", "Why have your choices been?"]) {
      const a = parse(s, mode);
      assert(a.parts.some(p => p.status === "pending"), s);
      assert.equal(a.parts[1].role, "Auxiliary", s);
      assert(a.parts.some(p => p.role === "Subject"), s);
    }
    for (const [s, tense] of [
      ["I have a car.", "Present Simple"],
      ["I have been studying.", "Present Perfect Continuous"],
      ["I will have finished.", "Future Perfect"],
      ["I will have been studying.", "Future Perfect Continuous"],
      ["I could have finished.", "Modal Perfect"],
    ]) assert.equal(parse(s, mode).tense, tense, s);
  });
  test(mode + ": phrasal verbs and pronoun order survive inversion", () => {
    for (const [s, expected] of [
      ["What have your friends turned off?", "valid"],
      ["Why have your friends turned it off?", "valid"],
      ["Why have your friends turned off it?", "error"],
    ]) {
      const a = parse(s, mode);
      const grouped = groupPhrasalVerbs(fullBlocks(a.parts), s);
      assert.equal(grouped.find(b => b.phrasal?.name === "turn off")?.block.status, expected);
      assert.equal(a.tense, "Present Perfect");
    }
  });
}

test("Catalog and active pattern respect the operator chain and multiword subject", () => {
  const sentence = cases[0][0];
  const catalog = ["been", "have", "your choices", "what have your choices been"].map(enIntent => ({ id: enIntent, examples: [{ enIntent }] }));
  for (const active of catalog) {
    const result = inspectIntention(sentence, active, analyzeEnglish(sentence), undefined, catalog).refined[0];
    assert.deepEqual(blocks(result), blocks(parse(sentence)));
  }
  const active = { id: "pattern", pattern: "what + have + subject + been", examples: [{ enIntent: "what have your choices been" }] };
  const aligned = inspectIntention(sentence, active, analyzeEnglish(sentence), {status: "found", matchedText: sentence.slice(0,-1)}, catalog);
  assert.equal(aligned.hits, 4);
  assert.equal(aligned.required, 4);
  assert.equal(aligned.rows[2].actual, "your choices");

  const ordinary = { id: "greeting", examples: [{ enIntent: "How are you" }] };
  const greeting = "How are you?";
  assert.equal(inspectIntention(greeting, ordinary, analyzeEnglish(greeting)).refined[0].parts[0].role, "Chunk");

  const lexical = { id: "advantage", examples: [{ enIntent: "taken advantage of" }] };
  const s = "What could your friends have taken advantage of?";
  const refined = inspectIntention(s, lexical, analyzeEnglish(s), undefined, [...catalog, lexical]).refined[0];
  assert.equal(refined.tense, "Modal Perfect");
  assert(refined.parts.some(p => p.role === "Chunk" && p.text === "taken advantage of"));
  assert(refined.parts.some(p => p.role === "Auxiliary" && p.text === "have"));
});

test("Inverted negative contractions preserve scope and agreement", () => {
  for (const s of ["Why haven't your parents arrived?", "Why haven’t your parents arrived?"]) {
    const a = parse(s);
    assert.deepEqual(blocks(a), [
      ["Why", "[ WH ]", "valid"], ["have", "[auxiliary verb]", "valid"],
      ["n't", "[not]", "valid"], ["your parents", "[<Subject>]", "valid"],
      ["arrived", "[verb past participle]", "valid"],
    ]);
  }
});
