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
