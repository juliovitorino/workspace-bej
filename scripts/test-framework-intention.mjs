import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish } from "../src/components/framework/english.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";
import { validateIntention } from "../src/services/intentionValidator.ts";
const hard = {
  intention: "Acho difícil",
  pattern: "I find it hard to + verb",
  validationPatterns: [String.raw`\bI\s+find\s+it\s+hard\s+to\b`],
};
const check = (s, i = hard) => inspectIntention(s, i, analyzeEnglish(s));
test("Align fixed tokens, verb and free complement without mutating the analysis", () => {
  const text = "I find it hard to understand native speakers.";
  const grammar = analyzeEnglish(text);
  const before = structuredClone(grammar);
  const result = inspectIntention(
    text,
    hard,
    grammar,
    validateIntention(text, hard),
  );
  assert.equal(result.state, "found");
  assert.equal(result.hits, 6);
  assert.equal(result.required, 6);
  assert.equal(result.complement, "native speakers");
  assert.equal(result.matched, "I find it hard to understand");
  assert.ok(
    result.refined[0].parts.some(
      (p) => p.role === "Infinitive complement" && p.text === "to understand",
    ),
  );
  assert.deepEqual(grammar, before);
});
test("Prefix rule is not sufficient for a required verb", () => {
  const r = check("I find it hard to");
  assert.equal(r.rule.status, "found");
  assert.equal(r.state, "pending");
  assert.equal(check("I find it hard to.").state, "review");
  assert.equal(
    check("I find it hard to went home.").refined[0].parts.find(
      (p) => p.status === "error",
    ).text,
    "to went",
  );
});
test("Missing it is identified without autocorrection", () => {
  const r = check("I find hard to understand native speakers.");
  assert.equal(r.state, "review");
  assert.equal(r.rows.find((p) => p.state === "missing").expected, "it");
  assert.equal(r.hits, 5);
});
test("An authorized alternative takes precedence over the literal pattern", () => {
  const i = {
    pattern: "subject + find(s)/found + it + hard to + base verb",
    validationPatterns: [
      String.raw`\b(?:find|finds|found)\s+it\s+(?:hard|difficult)\s+to\s+[a-z]+\b`,
    ],
  };
  assert.equal(check("She found it difficult to speak.", i).state, "found");
  assert.equal(check("I find it hard to study.", i).hits, 6);
});
test("A different expression does not make a grammatical sentence incorrect", () => {
  const i = {
    pattern: "It slipped + possessive + mind",
    validationPatterns: [String.raw`\bIt\s+slipped\s+my\s+mind\b`],
  };
  assert.equal(check("It slipped my mind.", i).hits, 4);
  const s = "I forgot about it.";
  assert.equal(check(s, i).state, "missing");
  assert.deepEqual(check(s, i).refined, analyzeEnglish(s));
});
test("Example chunks, apostrophes, unavailable rules and boundaries", () => {
  assert.equal(
    check("I’ve got this!", { examples: [{ enIntent: "I've got this" }] })
      .state,
    "found",
  );
  assert.equal(
    check("I work.", { pattern: "subject + verb (present/past/future)" }).state,
    "unavailable",
  );
  assert.notEqual(check("I find it. Hard to work.").state, "found");
  assert.equal(check("I work. I find it hard to speak.").state, "found");
});
