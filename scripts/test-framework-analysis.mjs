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
