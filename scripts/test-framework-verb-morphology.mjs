import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish, fullBlocks } from "../src/components/framework/english.ts";
import { createVerbMorphology } from "../src/components/framework/verbMorphology.ts";

const parse = (text, mode) => analyzeEnglish(text, mode)[0];
const check = (text, word, mode, status, fix) => {
  const r = parse(text, mode);
  const p = r.parts.find(p => p.text.toLowerCase() === word);
  assert.equal(p?.status, status, text + " (" + mode + ")");
  if (fix) assert.ok(p.note.endsWith("→ " + fix), p.note);
  return r;
};

for (const mode of ["Auto", "Full", "Simplified"]) {
  test(mode + ": user's example and ordinary modal-perfect participles", () => {
    const s = "she could not have added the boat at the beach.";
    const r = check(s, "added", mode, "valid");
    assert.equal(r.tense, "Modal Perfect");
    assert.equal(r.kind, "Negative sentence");
    assert.deepEqual(fullBlocks(r.parts).map(p => [p.text, p.label, p.status]), [
      ["she", "[<Subject>]", "valid"], ["could", "[modal verb]", "valid"],
      ["not", "[not]", "valid"], ["have", "[auxiliary verb]", "valid"],
      ["added", "[verb past participle]", "valid"],
      ["the boat at the beach", "<complement | object>", "valid"],
    ]);
    for (const word of ["repaired", "turned", "picked", "admitted", "hopped", "hiked",
      "swum", "gone", "swung", "debugged", "diagnosed", "canceled", "cancelled",
      "travelled", "traveled", "dreamed", "dreamt", "learnt", "learned"]) {
      const result = check("She could have " + word + ".", word, mode, "valid");
      assert(result.parts.every(p => p.status === "valid"));
    }
    const contracted = check("She could've repaired the boat.", "repaired", mode, "valid");
    assert.deepEqual(contracted.parts, parse("She could have repaired the boat.", mode).parts);
  });
  test(mode + ": invalid morphology has a grounded local correction", () => {
    for (const [wrong, right] of [
      ["add", "added"], ["addeded", "added"], ["repair", "repaired"],
      ["went", "gone"], ["swam", "swum"], ["admited", "admitted"],
      ["stoped", "stopped"], ["goed", "gone"], ["addeding", "added"],
    ]) {
      const r = check("She could have " + wrong + ".", wrong, mode, "error", right);
      assert.equal(r.tense, "Modal Perfect");
    }
    check("She didn't added.", "added", mode, "error", "add");
    check("She is addeding.", "addeding", mode, "error", "adding");
    check("She repair cars.", "repair", mode, "error", "repairs");
  });
  test(mode + ": uncertain words never pass merely because of a suffix", () => {
    for (const word of ["florped", "xyz", "red", "florpized"])
      check("She could have " + word + ".", word, mode, "unknown");
    check("She florped the boat.", "florped", mode, "unknown");
    check("The boat was florped.", "florped", mode, "unknown");
    check("She has florped.", "florped", mode, "unknown");
  });
  test(mode + ": base, finite, perfect, progressive and passive forms", () => {
    for (const [text, word] of [
      ["She repairs cars.", "repairs"], ["She repaired the boat.", "repaired"],
      ["She will repair it.", "repair"], ["She has repaired it.", "repaired"],
      ["She is repairing it.", "repairing"], ["The boat was repaired.", "repaired"],
      ["They have swum.", "swum"], ["Add a boat.", "add"],
      ["You should've turned it off.", "turned"], ["She is canceling it.", "canceling"],
      ["She wants to repair it.", "repair"],
    ]) {
      const r = parse(text, mode);
      assert(r.parts.every(p => p.status === "valid"), text + " (" + mode + "): " + JSON.stringify(r.parts));
      assert(r.parts.some(p => p.text.toLowerCase().includes(word)));
    }
  });
  test(mode + ": morphology does not turn complements into verbs", () => {
    for (const [text, tense] of [
      ["I have time.", "Present Simple"], ["I had time.", "Past Simple"],
      ["You would be mine.", "Modal"], ["I was tired.", "Past Simple"],
      ["The boat is red.", "Present Simple"], ["I have a repair shop.", "Present Simple"],
    ]) {
      const r = parse(text, mode);
      assert(r.parts.every(p => p.status === "valid"), text + " (" + mode + ")");
      assert.equal(r.tense, tense);
    }
  });
}

test("Explicit paradigms win over secondary conjugation and unknown stems stay unknown", () => {
  const custom = ["debug", "debugs", "debugged", "debugged", "debugging"];
  const resolve = createVerbMorphology(new Map(custom.map(form => [form, custom])));
  assert.equal(resolve("debugged"), custom);
  assert.equal(resolve("florped"), undefined);
  assert.equal(resolve("florpized"), undefined);
  assert.deepEqual(resolve("swum"), ["swim", "swims", "swam", "swum", "swimming"]);
  assert.deepEqual(resolve("addeded"), ["add", "adds", "added", "added", "adding"]);
  assert.deepEqual(resolve("turned"), ["turn", "turns", "turned", "turned", "turning"]);
});
