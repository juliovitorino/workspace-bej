import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish } from "../src/components/framework/english.ts";
const parse = (s, f = "Full") => analyzeEnglish(s, f)[0];
const sample = "I have been studying English for two years.";
for (const mode of ["Simplified", "Full"]) {
  test(mode + " progressive input", () => {
    for (let i = 1; i <= sample.length; i++)
      assert.ok(
        !parse(sample.slice(0, i), mode).parts.some(
          (p) => p.status === "error",
        ),
        sample.slice(0, i),
      );
    const r = parse(sample, mode);
    assert.equal(r.tense, "Present Perfect Continuous");
    assert.deepEqual(
      r.parts.map((p) => p.text),
      ["I", "have", "been", "studying", "English", "for two years"],
    );
    assert.ok(r.parts.every((p) => p.status === "valid"));
    for (const s of ["I", "I have", "I have been", "I have been stu"])
      assert.ok(
        parse(s, mode).parts.some((p) => p.status === "pending"),
        s,
      );
  });
}
for (const [s, fix] of [
  ["She don't like coffee.", "doesn't"],
  ["I didn’t went to the gym yesterday.", "go"],
  ["She have a car.", "has"],
  ["I can speaks English.", "speak"],
  ["They have went home.", "gone"],
  ["He work here.", "works"],
]) {
  test(s, () =>
    assert.ok(
      parse(s)
        .parts.find((p) => p.status === "error")
        ?.note.endsWith("→ " + fix),
    ),
  );
}
test("Full tags and reported speech", () => {
  assert.equal(
    parse("She has never been to London, has she?").parts.at(-1).role,
    "Tag question",
  );
  assert.equal(
    parse("She has never been to London, has she?").parts.at(-1).status,
    "valid",
  );
  assert.ok(
    parse("He said that I could go.").parts.some(
      (p) => p.role === "Reported speech",
    ),
  );
});
test("questions and combined clauses", () => {
  assert.equal(
    parse("How long have you been studying English?").kind,
    "Question",
  );
  assert.equal(
    parse("I study because she doesn't work.").parts.filter(
      (p) => p.role === "Subject",
    ).length,
    2,
  );
  assert.equal(analyzeEnglish("I work. I sleep.", "Full").length, 2);
  assert.deepEqual(analyzeEnglish("   ", "Full"), []);
  assert.ok(parse("I xyz.").parts.some((p) => p.status === "unknown"));
});

const bridge =
  "Had the architectural blueprints been scrutinized more thoroughly before construction commenced, the structural vulnerabilities that ultimately forced the premature closure of the bridge might well have been mitigated.";
test("Auto: bridge conditional and embedded clauses", () => {
  const [r] = analyzeEnglish(bridge);
  assert.equal(r.framework, "Full");
  assert.equal(r.kind, "Third Conditional with Inversion");
  assert.equal(
    r.tense,
    "Past Perfect Passive · Simple Past · Modal Perfect Passive",
  );
  assert.deepEqual(
    r.parts.map((p) => p.text),
    [
      "Had",
      "the architectural blueprints",
      "been",
      "scrutinized",
      "more thoroughly",
      "before",
      "construction",
      "commenced",
      "the structural vulnerabilities",
      "that",
      "ultimately",
      "forced",
      "the premature closure of the bridge",
      "might",
      "well",
      "have",
      "been",
      "mitigated",
    ],
  );
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.equal(r.parts.find((p) => p.text === "that").role, "Relative pronoun");
  assert.equal(r.parts.find((p) => p.text === "well").role, "Adverb");
});
test("Auto: per sentence, reversible, explicit modes preserved", () => {
  assert.deepEqual(
    analyzeEnglish(sample + " " + bridge + " I work.").map((r) => r.framework),
    ["Simplified", "Full", "Simplified"],
  );
  assert.equal(parse(bridge, "Simplified").framework, "Simplified");
  assert.equal(parse("I work.", "Full").framework, "Full");
  assert.equal(analyzeEnglish("Had you seen it?")[0].framework, "Simplified");
  assert.equal(
    analyzeEnglish("I might well have been seen.")[0].framework,
    "Full",
  );
  assert.equal(
    analyzeEnglish("She has never been to London, has she?")[0].framework,
    "Full",
  );
});
test("Auto: another inverted conditional and incomplete input", () => {
  assert.equal(
    analyzeEnglish("Had we known, we would have stayed.")[0].kind,
    "Third Conditional with Inversion",
  );
  assert.equal(
    analyzeEnglish("Had we known, we would have")[0].parts.at(-1).status,
    "pending",
  );
  assert.equal(
    analyzeEnglish("Had we known, we would have went.")[0].parts.at(-1).status,
    "error",
  );
  for (let i = 1; i <= bridge.length; i++) analyzeEnglish(bridge.slice(0, i));
});

test("Full: omitted conjunction and demonstrative subject", () => {
  const sentence = "I didn't know that decision was so important.";
  const [r] = analyzeEnglish(sentence);
  assert.equal(r.framework, "Full");
  assert.equal(r.kind, "Complex negative sentence");
  assert.equal(r.tense, "Past Simple");
  assert.deepEqual(
    r.parts.map((p) => p.text),
    ["I", "didn't", "know", "that decision", "was", "so important"],
  );
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.match(r.parts[3].role, /demonstrative/);
  assert.match(r.parts[4].role, /Linking verb/);
  assert.equal(r.parts[5].role, "Subject complement");
});
test("Full: explicit that, agreement and unfinished complements", () => {
  const parts = (s) => analyzeEnglish(s)[0].parts;
  assert.deepEqual(
    parts("I knew that that decision was important.")
      .slice(2, 5)
      .map((p) => p.text),
    ["that", "that decision", "was"],
  );
  assert.equal(
    parts("I think that she is right.")[2].role,
    "Subordinating conjunction",
  );
  assert.equal(
    parts("I knew those decisions were important.")[2].text,
    "those decisions",
  );
  assert.equal(
    parts("I knew that decision were important.")[3].status,
    "error",
  );
  for (const s of ["I knew that decision was", "I knew that decision was so"])
    assert.equal(parts(s).at(-1).status, "pending");
  assert.equal(parts("I know that decision.").at(-1).text, "that decision");
});
