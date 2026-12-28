import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeEnglish,
  fullBlocks,
} from "../src/components/framework/english.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";
import { completedInput } from "../src/components/framework/inputBoundary.ts";

test("Subject after connector, negation and contracted copula", () => {
  for (const mode of ["Full", "Simplified", "Auto"]) {
    for (const text of [
      "But, the salary wasn't good.",
      "But the salary wasn’t good.",
    ]) {
      const [r] = analyzeEnglish(text, mode);
      assert.equal(r.tense, "Past Simple");
      assert.equal(r.kind, "Negative sentence");
      assert.deepEqual(
        fullBlocks(r.parts).map((b) => [b.label, b.text, b.status]),
        [
          ["[connectors]", "But", "valid"],
          ["[<Subject>]", "the salary", "valid"],
          ["[to be]", "was", "valid"],
          ["[not]", "n't", "valid"],
          ["<complement | object>", "good", "valid"],
        ],
      );
    }
  }
});
test("Complete nominal subjects and inversion", () => {
  for (const [text, subject] of [
    ["Julio is happy.", "Julio"],
    ["Many people work here.", "Many people"],
    ["My best friend works here.", "My best friend"],
    ["My brother and I are happy.", "My brother and I"],
    ["John and Mary are happy.", "John and Mary"],
    ["Learning English is hard.", "Learning English"],
    ["The cost of living is high.", "The cost of living"],
    ["The man who lives next door is nice.", "The man who lives next door"],
    ["Was the salary good?", "the salary"],
    ["Does your brother work here?", "your brother"],
    ["Why wasn't the salary good?", "the salary"],
    ["The new opportunity was good.", "The new opportunity"],
    ["That decision was important.", "That decision"],
    ["The salary ", "The salary"],
  ]) {
    const [r] = analyzeEnglish(text);
    assert.equal(
      r.parts.find((p) => p.role === "Subject")?.text,
      subject,
      text,
    );
    assert(!r.parts.some((p) => p.status === "error"), text);
  }
});
test("Agreement follows the head, including questions and coordination", () => {
  for (const [subject, correct, wrong] of [
    ["The salary", "was", "were"],
    ["The salaries", "were", "was"],
    ["The salary of the new employees", "was", "were"],
    ["The salaries of the employee", "were", "was"],
    ["John and Mary", "were", "was"],
  ]) {
    assert(
      !analyzeEnglish(subject + " " + correct + " good.")[0].parts.some(
        (p) => p.status === "error",
      ),
      subject,
    );
    const error = analyzeEnglish(
      subject + " " + wrong + " good.",
    )[0].parts.find((p) => p.status === "error");
    assert.equal(error?.text, wrong, subject);
    assert(error.note.endsWith(correct), subject);
  }
  assert.equal(
    analyzeEnglish("Were the salary good?")[0].parts[0].status,
    "error",
  );
});
test("Compound auxiliaries retain their slots with external catalog matches", () => {
  const catalog = ["had been", "have been", "will have been", "has been"].map(
    (enIntent) => ({ id: enIntent, examples: [{ enIntent }] }),
  );
  for (const s of [
    "I had been working at the bank.",
    "I have been working.",
    "I will have been working.",
    "She has been working.",
  ]) {
    for (const active of [{ id: "other" }, ...catalog]) {
      const [result] = inspectIntention(
        s,
        active,
        analyzeEnglish(s),
        undefined,
        catalog,
      ).refined;
      const labels = fullBlocks(result.parts).map((b) => b.label);
      assert(!labels.includes("[chunk]"), s);
      assert.deepEqual(
        labels.slice(
          labels.indexOf("[auxiliary verb]"),
          labels.indexOf("[verb ING]") + 1,
        ),
        ["[auxiliary verb]", "[been]", "[verb ING]"],
      );
    }
  }
});
test("Snapshot changes only on word boundaries, pasted text or clearing", () => {
  let value = "",
    snapshot = "";
  for (const ch of "The salary wasn't good.") {
    value += ch;
    const previous = snapshot;
    snapshot =
      completedInput(value, value.length, {
        data: ch,
        inputType: "insertText",
      }) ?? snapshot;
    assert.equal(snapshot, ch === " " || ch === "." ? value : previous);
  }
  for (const ch of " .,?!:;\n")
    assert.equal(completedInput("go" + ch, 3, { data: ch }), "go" + ch);
  for (const ch of ["t", "-", "’", "'"])
    assert.equal(completedInput("a" + ch, 2, { data: ch }), undefined);
  assert.equal(
    completedInput("word", 4, { inputType: "insertFromPaste" }),
    "word",
  );
  assert.equal(completedInput("test ", 5, { isComposing: true }), undefined);
  assert.equal(completedInput("hello idea", 6, { data: " " }), "hello idea");
  assert.equal(
    completedInput("", 0, { inputType: "deleteContentBackward" }),
    "",
  );
});

test("Initial address stays separate from the subject in a modal question", () => {
  for (const text of ["Baby can I hold you tonight?", "Baby, can I hold you tonight?", "Mom, can I go?"]) {
    const [r] = analyzeEnglish(text);
    assert.equal(r.framework, "Full");
    assert.equal(r.kind, "Question");
    const blocks = fullBlocks(r.parts);
    assert.deepEqual(blocks.slice(0, 4).map(b => b.label),
      ["[vocative]", "[modal verb]", "[<Subject>]", "[verb infinitive]"]);
    assert(blocks.every(b => b.status === "valid"));
  }
  assert.equal(analyzeEnglish("Baby is happy.")[0].parts[0].role, "Subject");
});

test("Free writing: catalog chunk, two objects, conditional and misplaced pronoun", () => {
  const text = "Baby can I hold you tonight? maybe if I told you the right words, you would be me mine.";
  const active = { id: "free-writing", intention: "Escrita Livre", english: "" };
  const catalog = [{ id: "maybe", intention: "Talvez", examples: [{ enIntent: "Maybe" }] }];
  const [, r] = inspectIntention(text, active, analyzeEnglish(text), undefined, catalog).refined;
  assert.equal(r.kind, "Second Conditional");
  assert.equal(r.tense, "Past Simple · Modal");
  assert.notEqual(r.reason, "Discurso indireto");
  const blocks = fullBlocks(r.parts);
  assert.equal(blocks[0].label, "[chunk]");
  assert.deepEqual(blocks.filter(b => b.text === "you").map(b => b.label),
    ["<complement | object>", "[<Subject>]"]);
  assert.equal(blocks.find(b => b.text === "the right words").label, "<complement | object>");
  assert.deepEqual(blocks.filter(b => b.status !== "valid").map(b => b.text), ["me"]);
  assert.match(blocks.find(b => b.text === "me").note, /mine/);
  const corrected = analyzeEnglish(text.replace("me mine", "mine"))[1];
  assert(fullBlocks(corrected.parts).every(b => b.status === "valid"));
});

test("Recipients do not trigger reported speech without an embedded clause", () => {
  for (const text of ["I told you the truth.", "I told him a story.", "I told you that story."]) {
    const [r] = analyzeEnglish(text);
    assert.notEqual(r.reason, "Discurso indireto");
    assert.equal(r.parts[2].role, "Indirect object");
    assert(!r.parts.some(p => p.role === "Reported speech"));
  }
  for (const marker of ["that ", ""]) {
    const [r] = analyzeEnglish("I told you " + marker + "I was tired.");
    assert.equal(r.parts.filter(p => p.role === "Subject").length, 2);
    assert.equal(r.parts.some(p => p.role === "Reported speech"), !!marker);
    assert(fullBlocks(r.parts).every(b => b.status === "valid"));
  }
});

test("Articles cannot fill a verb slot and pronoun checks require a copula", () => {
  for (const article of ["the", "a", "an"]) {
    const [r] = analyzeEnglish("I will " + article + " apple.");
    assert(!r.parts.some(p => p.text === article && p.role === "Main verb"));
    assert(r.parts.some(p => p.status === "error"));
  }
  assert(!analyzeEnglish("She gave me hers.")[0].parts.some(p => p.status === "error"));
  assert(analyzeEnglish("You would be mine.")[0].parts.every(p => p.status === "valid"));
});

test("Conditional type depends on both clauses and preserves inversion", () => {
  for (const [sentence, kind] of [
    ["If you work, you will win.", "First Conditional"],
    ["If I were you, I would go.", "Second Conditional"],
    ["I would go if I had time.", "Second Conditional"],
    ["If I had known, I would have gone.", "Third Conditional"],
  ]) {
    const [r] = analyzeEnglish(sentence);
    assert.equal(r.kind, kind);
    assert(!r.parts.some(p => p.status === "error"));
  }
  assert(!analyzeEnglish("I wonder if you would help.")[0].kind.includes("Conditional"));
});
