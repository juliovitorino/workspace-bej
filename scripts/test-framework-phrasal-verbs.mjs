import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish, fullBlocks } from "../src/components/framework/english.ts";
import { groupPhrasalVerbs } from "../src/components/framework/phrasalVerbs.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";

const show = (text, catalog, mode = "Auto") => analyzeEnglish(text, mode).flatMap(a =>
  groupPhrasalVerbs(fullBlocks(a.parts), text, catalog));
const hit = (s) => show(s).find(b => b.phrasal);
for (const mode of ["Auto", "Full", "Simplified"]) {
  test(mode + ": longest continuous phrasal verb and unmodified grammar", () => {
    const s = "they get around to joining after meeting to solve the last problem";
    const a = analyzeEnglish(s, mode);
    const before = structuredClone(a);
    const blocks = fullBlocks(a[0].parts);
    const original = structuredClone(blocks);
    const result = groupPhrasalVerbs(blocks, s);
    assert.equal(result.find(b => b.phrasal)?.block.text, "get around to");
    assert.equal(result.at(-1).block.text, "joining after meeting to solve the last problem");
    assert.deepEqual(a, before);
    assert.deepEqual(blocks, original);
  });
}
for (const [s, name, object] of [
  ["I turned it off yesterday.", "turn off", "it"],
  ["She turns the television off.", "turn off", "the television"],
  ["Turn the television off.", "turn off", "the television"],
  ["She will pick me up.", "pick up", "me"],
  ["I will figure it out.", "figure out", "it"],
  ["He gave it up.", "give up", "it"],
  ["They ran out of money.", "run out of", ""],
  ["I look after him.", "look after", ""],
  ["I turned off the light.", "turn off", ""],
]) {
  test(s, () => {
    const result = hit(s);
    assert.equal(result?.phrasal.name, name);
    assert.equal(result.phrasal.separated, Boolean(object));
    assert.equal(result.phrasal.pieces.filter(p => p.role === "object").map(p => p.text).join(" "), object);
  });
}
test("Avoid false grouping across punctuation, directional phrases and clauses", () => {
  for (const s of ["I turned it, off.", "I get around town.", "She looked up the street.",
    "He turned and walked off."]) {
    assert.equal(hit(s), undefined, s);
  }
});
test("Preserve uncertainty and errors instead of certifying a whole expression", () => {
  const result = hit("I turned it off yesterday.");
  assert.equal(result.block.status, "valid");
  assert.equal(result.phrasal.pieces[0].block.status, "valid");
  const uncertain = fullBlocks(analyzeEnglish("I turned it off yesterday.")[0].parts);
  uncertain.find(b => b.text === "turned").status = "unknown";
  const grouped = groupPhrasalVerbs(uncertain, "I turned it off yesterday.").find(b => b.phrasal);
  assert.equal(grouped.block.status, "unknown");
  assert.equal(grouped.phrasal.pieces[0].block.status, "unknown");
  const blocks = fullBlocks(analyzeEnglish("She gets around to studying.")[0].parts);
  blocks.find(b => b.text === "gets").status = "error";
  assert.equal(groupPhrasalVerbs(blocks, "She gets around to studying.").find(b => b.phrasal).block.status, "error");
});
test("Catalog annotation preserves the original intention chunk", () => {
  const intention = { id: "around", category: "phrasal-verbs", intention: "Get around to doing something",
    pattern: "subject + get/got/gotten around to + verb in -ing",
    examples: [{ enIntent: "I got around to" }] };
  const sentence = "I got around to reviewing the code.";
  const a = inspectIntention(sentence, intention, analyzeEnglish(sentence), undefined, [intention]);
  const result = groupPhrasalVerbs(fullBlocks(a.refined[0].parts), sentence, [intention]).find(b => b.phrasal);
  assert.equal(result.block.text, "I got around to");
  assert.equal(result.phrasal.embedded.match, "got around to");
  assert.deepEqual(result.phrasal.origins, ["around"]);
  assert.ok(result.block.label.startsWith("[chunk]"));
});
test("A literal catalog entry is supported without guessing separability", () => {
  const catalog = [{ id: "example", category: "phrasal-verbs", pattern: "walk away + context" }];
  const s = "They walk away silently.";
  assert.equal(show(s, catalog).find(b => b.phrasal)?.phrasal.name, "walk away");
});
test("A separated phrasal verb inside an existing chunk retains every word", () => {
  const source = { role: "Chunk", text: "I turned it off", status: "valid" };
  const blocks = [{ source, text: source.text, label: "[chunk]", status: source.status }];
  const result = groupPhrasalVerbs(blocks, source.text)[0];
  assert.equal(result.block.text, source.text);
  assert.equal(result.phrasal.embedded.before, "I");
  assert.deepEqual(result.phrasal.pieces.map(p => [p.text, p.role]), [
    ["turned", "verb"], ["it", "object"], ["off", "particle"]
  ]);
});

for (const [sentence, name, kind, suggestion] of [
  ["I turned off it.", "turn off", "separable", "I turned it off."],
  ["I turned off it", "turn off", "separable", "I turned it off"],
  ["I turned off it today", "turn off", "separable", "I turned it off today"],
  ["Turn off it!", "turn off", "separable", "Turn it off!"],
  ["Do you turn off it?", "turn off", "separable", "Do you turn it off?"],
  ["She has picked up me already.", "pick up", "separable", "She has picked me up already."],
  ["I wake up myself.", "wake up", "separable", "I wake myself up."],
  ["I look him after.", "look after", "inseparable", "I look after him."],
  ["I looked forward it to.", "look forward to", "inseparable", "I looked forward to it."],
  ["I got around it to.", "get around to", "inseparable", "I got around to it."],
  ["I ran it out of.", "run out of", "inseparable", "I ran out of it."],
  ["I found out it.", "find out", "separable", "I found it out."],
]) {
  test("Pronoun-order correction: " + sentence, () => {
    const analyses = analyzeEnglish(sentence);
    const blocks = fullBlocks(analyses[0].parts);
    const original = structuredClone(blocks);
    const result = groupPhrasalVerbs(blocks, sentence).find(b => b.phrasal?.issue);
    assert.equal(result?.phrasal.name, name);
    assert.equal(result.block.status, "error");
    assert.equal(result.phrasal.issue.kind, kind);
    assert.equal(result.phrasal.issue.suggestion, suggestion);
    assert.deepEqual(blocks, original);
    assert.ok(result.phrasal.pieces.some(p => p.role === "object"));
  });
}
test("No pronoun-order error for valid or ambiguous contexts", () => {
  for (const sentence of [
    "I turned it off.", "I turned off the light.", "I turned off her light.",
    "I picked up her new bag.", "I found out you were right.",
    "I figured out it was broken.", "I found out it", "I look after him.",
    "I got around to it.", "I looked forward to it.", "I look him for help.",
    "I put him up with the other guests.", "He showed him up.",
    "I get it over with.", "I got it around to everyone.", "I turned it, off.",
    "I turned off, it was late.", "I turned off. It stopped working.",
    "She wakes herself up."
  ]) {
    const results = analyzeEnglish(sentence).flatMap(a => groupPhrasalVerbs(fullBlocks(a.parts), sentence));
    assert.ok(!results.some(b => b.phrasal?.issue), sentence);
  }
});
test("Do not infer inseparability from a catalog-only entry", () => {
  const sentence = "They walk him away.";
  const catalog = [{ id: "example", category: "phrasal-verbs", pattern: "walk away + context" }];
  assert.ok(!show(sentence, catalog).some(b => b.phrasal?.issue));
});
test("Incorrect embedded chunk is marked red without rewriting text", () => {
  const sentence = "I turned off it.";
  const source = { role: "Chunk", text: "I turned off it", status: "valid" };
  const blocks = [{ source, text: source.text, label: "[chunk]", status: source.status }];
  const result = groupPhrasalVerbs(blocks, sentence)[0];
  assert.equal(result.block.text, source.text);
  assert.equal(result.block.status, "error");
  assert.equal(result.phrasal.issue.suggestion, "I turned it off.");
  assert.equal(result.phrasal.embedded.before, "I");
  assert.deepEqual(result.phrasal.pieces.map(p => p.role), ["verb", "particle", "object"]);
  assert.equal(blocks[0].status, "valid");
});
