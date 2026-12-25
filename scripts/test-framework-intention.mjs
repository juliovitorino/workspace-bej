import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeEnglish,
  fullBlocks,
} from "../src/components/framework/english.ts";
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

const catalog = (...chunks) => ({
  examples: chunks.map((enIntent) => ({ enIntent })),
});
const show = (text, intention) =>
  check(text, intention).refined.flatMap((a) => fullBlocks(a.parts));
const greeting = catalog("long time no see");
const intro = {
  ...catalog("Believe it or not"),
  validationPatterns: [String.raw`\bbelieve\s+it\b`],
};
test("Chunks: whole greeting, capitalization and apostrophes", () => {
  const blocks = show("Long time no see!", greeting);
  assert.deepEqual(
    blocks.map((b) => [b.label, b.text, b.status]),
    [["[chunk]", "Long time no see", "valid"]],
  );
  assert.equal(
    show("I’ve got this!", catalog("I've got this"))[0].label,
    "[chunk]",
  );
  assert.equal(
    show("It slipped my mind.", catalog("it slipped my mind"))[0].label,
    "[chunk]",
  );
});
test("Chunks: no invented, partial, cross-sentence or unrelated match", () => {
  for (const [s, i] of [
    ["Believe it.", intro],
    ["Long time no see!", intro],
    ["Long time no seeing.", greeting],
    ["Long time. No see!", greeting],
    ["Long time no see!", { pattern: "Long time no see!" }],
  ]) {
    assert(!show(s, i).some((b) => b.label === "[chunk]"));
  }
});
test("Chunks: preserve subject, verb and object around an expression", () => {
  for (const s of [
    "Believe it or not, I passed the exam.",
    "I, believe it or not, passed the exam.",
    "I passed the exam, believe it or not.",
  ]) {
    const result = show(s, intro);
    assert.equal(result.filter((b) => b.label === "[chunk]").length, 1);
    assert.deepEqual(
      result.filter((b) => b.label !== "[chunk]").map((b) => b.label),
      ["[<Subject>]", '[verb + "ED"]', "<complement | object>"],
    );
  }
  assert(
    show("Believe it or not, she go home.", intro).some(
      (b) => b.status === "error",
    ),
  );
});
test("Chunks: separate a required infinitive and its diagnostics", () => {
  const i = { ...hard, ...catalog("I find it hard to") };
  assert.deepEqual(
    show("I find it hard to understand her.", i).map((b) => [b.label, b.text]),
    [
      ["[chunk]", "I find it hard to"],
      ["[verb infinitive]", "understand"],
      ["<complement | object>", "her"],
    ],
  );
  assert.equal(show("I find it hard to", i)[1].status, "missing");
  assert.equal(show("I find it hard to went home.", i)[1].status, "error");
});
test("Chunks: only accept a structural variation backed by the active rule", () => {
  const i = {
    ...catalog("I find it hard to"),
    pattern: "subject + find(s)/found + it + hard to + base verb",
    validationPatterns: [
      String.raw`\b(?:find|finds|found)\s+it\s+(?:hard|difficult)\s+to\s+[a-z]+\b`,
    ],
  };
  assert.equal(
    show("She found it difficult to speak.", i)[0].text,
    "She found it difficult to",
  );
  assert(
    !show("She found it easy to speak.", i).some((b) => b.label === "[chunk]"),
  );
});
test("Chunks: longest match and independent sentences", () => {
  const blocks = show(
    "Long time no see! I work. Long time no see!",
    catalog("long time", "long time no see"),
  );
  assert.deepEqual(
    blocks.filter((b) => b.label === "[chunk]").map((b) => b.text),
    ["Long time no see", "Long time no see"],
  );
  assert(blocks.some((b) => b.text === "work"));
});

const entry = (id, ...chunks) => ({ id, intention: id, ...catalog(...chunks) });
const active = entry("acredite", "Believe it or not");
const forgotten = entry("esqueci", "it slipped my mind", "It slipped my mind");
function multi(text, items, current = active) {
  const result = inspectIntention(
    text,
    current,
    analyzeEnglish(text),
    undefined,
    items,
  );
  return { result, blocks: result.refined.flatMap((a) => fullBlocks(a.parts)) };
}
test("Catalog: identify both origins and keep the active validation independent", () => {
  const items = [active, forgotten];
  const { blocks } = multi("Believe it or not, it slipped my mind.", items);
  assert.deepEqual(
    blocks.map((b) => [
      b.label,
      b.source.chunkOrigins[0].id,
      b.source.chunkOrigins[0].active,
    ]),
    [
      ["[chunk]", "acredite", true],
      ["[chunk]", "esqueci", false],
    ],
  );
  const external = multi("It slipped my mind.", items);
  assert.equal(external.blocks[0].source.chunkOrigins.length, 1);
  assert.equal(external.result.rule.status, "missing");
  assert.equal(external.result.state, "missing");
});
test("Catalog: three chunks leave the infinitive and complement available", () => {
  const items = [
    active,
    { ...hard, ...entry("dificil", "I find it hard to") },
    entry("antes", "like I used to"),
  ];
  const { blocks } = multi(
    "Believe it or not, I find it hard to speak English like I used to.",
    items,
  );
  assert.deepEqual(
    blocks.map((b) => b.label),
    [
      "[chunk]",
      "[chunk]",
      "[verb infinitive]",
      "<complement | object>",
      "[chunk]",
    ],
  );
  assert.ok(blocks.every((b) => b.status === "valid"));
});
test("Catalog: current match wins even when it starts later, otherwise longest wins", () => {
  const short = entry("short", "slipped my mind");
  const all = [short, forgotten, entry("other", "it slipped")];
  const text = "It slipped my mind.";
  assert.equal(
    multi(text, all, short).blocks.find((b) => b.label === "[chunk]").text,
    "slipped my mind",
  );
  assert.equal(multi(text, all).blocks[0].text, "It slipped my mind");
});
test("Catalog: shared index, accents in apostrophes, duplicates and sentence boundaries", () => {
  const first = entry("first", "I've got this");
  let reads = 0;
  const items = [
    {
      id: "second",
      get examples() {
        reads++;
        return first.examples;
      },
    },
    first,
  ];
  const text = "I’ve got this!";
  assert.equal(multi(text, items).blocks[0].source.chunkOrigins.length, 2);
  assert(
    !multi("I've got. This!", items).blocks.some((b) => b.label === "[chunk]"),
  );
  assert.equal(reads, 1);
  assert(!multi(text, [forgotten]).blocks.some((b) => b.label === "[chunk]"));
});
test("Catalog: one-word chunks preserve agreement and can supply an infinitive", () => {
  const items = [
    entry("hate", "hate"),
    { ...hard, ...entry("dificil", "I find it hard to") },
  ];
  assert(
    multi("She hate her doctor.", items).blocks.some(
      (b) => b.status === "error",
    ),
  );
  assert(
    !multi("I find it hard to hate her doctor.", items).blocks.some(
      (b) => b.status === "missing",
    ),
  );
});

test("Catalog: both placements of normally preserve will and frequency_habit", () => {
  const items = [
    entry("modal", "will", "will not"),
    entry("freq", "normally"),
    entry("neg", "not"),
  ];
  const text =
    "I will not normally write this way. I normally will not write this way.";
  const { blocks } = multi(text, items);
  const expected = [
    "[<Subject>]",
    "[will]",
    "[not]",
    "[frequency_habit]",
    "[verb infinitive]",
    "<complement | object>",
  ];
  assert.deepEqual(
    blocks.map((b) => b.label),
    [
      ...expected,
      expected[0],
      expected[3],
      expected[1],
      expected[2],
      ...expected.slice(4),
    ],
  );
  assert.ok(blocks.every((b) => b.status === "valid"));
});
test("Catalog: current intention takes precedence and unknown tokens remain eligible", () => {
  const modal = entry("modal", "will");
  const current = multi("I will write.", [modal], modal).blocks;
  assert.equal(current[1].label, "[chunk]");
  assert.equal(current[1].source.chunkOrigins[0].active, true);
  assert.equal(
    multi("I xyz.", [entry("unknown", "xyz")]).blocks[1].label,
    "[chunk]",
  );
});
test("Catalog: preserve auxiliary, modal and WH roles and required verb after a chunk", () => {
  const items = [
    entry("operators", "can", "have", "do", "should", "how much", "hate"),
    { ...hard, ...entry("hard", "I find it hard to") },
  ];
  for (const text of [
    "I can write.",
    "I have been studying.",
    "Do you work?",
    "I should work.",
    "How much does it cost?",
  ]) {
    assert.deepEqual(
      multi(text, items).blocks.map((b) => b.label),
      fullBlocks(analyzeEnglish(text)[0].parts).map((b) => b.label),
    );
  }
  assert.equal(
    multi("I find it hard to hate her doctor.", items).blocks[1].label,
    "[verb infinitive]",
  );
});
