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
