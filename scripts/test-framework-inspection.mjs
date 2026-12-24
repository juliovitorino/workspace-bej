import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish } from "../src/components/framework/english.ts";
import {
  inspect,
  unusedSlots,
} from "../src/components/framework/inspection.ts";
test("Inspector: group the city sentence without changing the source", () => {
  const [r] = analyzeEnglish(
    "I have lived in this city for three years, and I really enjoy how easy it is to get around by bus.",
  );
  const { groups, counts } = inspect(r);
  assert.deepEqual(
    groups.map((g) => g.parts.length),
    [5, 4, 5],
  );
  assert.equal(counts.valid, 14);
  assert.deepEqual(
    groups.flatMap((g) => g.parts),
    r.parts,
  );
  assert.ok(
    !unusedSlots(groups[1].parts, r.framework).includes("adverb_emphasis"),
  );
  assert.ok(unusedSlots(groups[1].parts, r.framework).includes("adverb_habit"));
});
test("Inspector: AST boundaries retain the source order and compound subject", () => {
  const [r] = analyzeEnglish(
    "Although the analysts predicted that the change would be both costly and difficult, the results surprised the board.",
  );
  const { groups, fromTree } = inspect(r);
  assert.ok(fromTree);
  assert.equal(groups.length, 3);
  assert.deepEqual(
    groups.flatMap((g) => g.parts),
    r.parts,
  );
});
test("Inspector: errors, ambiguity, incomplete input and independent sentences", () => {
  const rs = analyzeEnglish("She don't like coffee. I xyz. I have been");
  assert.deepEqual(
    rs.map((r) => inspect(r).counts.error),
    [1, 0, 0],
  );
  assert.equal(inspect(rs[1]).counts.unknown, 1);
  assert.equal(inspect(rs[2]).counts.pending, 1);
});

import { fullBlocks } from "../src/components/framework/english.ts";
const blocks = (text, mode = "Auto") =>
  fullBlocks(analyzeEnglish(text, mode)[0].parts);
test("Full Framework: WH extension and a single complement across modes", () => {
  for (const mode of ["Auto", "Simplified", "Full"]) {
    const text = "How much does it cost to hate her doctor?";
    const result = blocks(text, mode);
    assert.deepEqual(
      result.map((b) => b.label),
      [
        "[ WH ]",
        "[object:optional]",
        "[auxiliary verb]",
        "[<Subject>]",
        "[verb infinitive]",
        "<complement | object>",
      ],
    );
    assert.deepEqual(
      result.map((b) => b.text),
      ["How", "much", "does", "it", "cost", "to hate her doctor"],
    );
    assert.ok(result.every((b) => b.status === "valid"));
    assert.equal(inspect(analyzeEnglish(text, mode)[0]).groups.length, 1);
  }
});
test("Full Framework: incomplete and invalid forms after does", () => {
  const tail = blocks("How much does it").slice(-2);
  assert.deepEqual(
    tail.map((b) => b.status),
    ["missing", "pending"],
  );
  assert.equal(tail[0].label, "[verb infinitive]");
  assert.equal(blocks("How much does it costs?").at(-1).status, "error");
  assert.equal(blocks("How much does it cost?").at(-1).status, "valid");
});
test("Full Framework: optional WH, auxiliaries and frequency constraints", () => {
  assert.equal(blocks("Which book do you like?")[1].label, "[object:optional]");
  assert.equal(blocks("What color is it?")[1].label, "[object:optional]");
  assert.equal(blocks("Where do you work?")[1].label, "[auxiliary verb]");
  assert.equal(blocks("I have been studying.").at(-1).label, "[verb ING]");
  assert.equal(blocks("I usually work.")[1].label, "[frequency_habit]");
  assert.equal(blocks("I often already really work.")[1].status, "error");
  assert.equal(blocks("I often really work.")[1].status, "error");
  assert.equal(
    blocks("I was told that it was easy.")[3].label,
    "[report speech tag]",
  );
});
