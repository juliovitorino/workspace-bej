import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../src/features/daily-phrases/DailyPhrasesPresentation.tsx", import.meta.url), "utf8");
const extract = (name, next) => {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(next, start);
  assert.ok(start >= 0 && end > start, `missing ${name}`);
  return source.slice(start, end);
};
const normalize = code => code
  .replace(/: PresentationCard\[\]/g, "")
  .replace(/: Set<string>/g, "")
  .replace(/: number/g, "")
  .replace(/: StudyProgress/g, "")
  .replace(/: string/g, "")
  .replace(/: unknown/g, "")
  .replace(/ as \{ count: unknown; seen: unknown \}/g, "")
  .replace(/\(id\): id is string/g, "(id)")
  .replace(/new Set<string>\(\)/g, "new Set()");
const store = new Map();
const localStorage = { getItem: key => store.get(key) ?? null };
const context = vm.createContext({ localStorage, Set, JSON, Number, Array });
vm.runInContext(normalize(extract("readProgress", "function nextUnseenIndex") + extract("nextUnseenIndex", "function previousUnseenIndex") + extract("previousUnseenIndex", "export function DailyPhrasesPresentation")), context);
const cards = ["A","B","C","D"].map(id => ({ id }));
const allowed = new Set(cards.map(card => card.id));
const read = key => context.readProgress(key, allowed);

test("repairs legacy cumulative 116 count with 2 of 4 unique IDs", () => {
  store.set("legacy", JSON.stringify({ count: 116, seen: ["A", "B", "A", "missing"] }));
  const progress = read("legacy");
  assert.equal(progress.count, 2);
  assert.deepEqual([...progress.seen], ["A", "B"]);
});
test("completed or stale saved deck starts a clean cycle", () => {
  store.set("done", JSON.stringify({ count: 116, seen: ["A", "B", "C", "D"] }));
  const progress = read("done");
  assert.equal(progress.count, 0);
  assert.equal(progress.seen.size, 0);
});
test("sequential next/previous skip already displayed IDs, including after resume", () => {
  const seen = new Set(["A", "B"]);
  assert.equal(context.nextUnseenIndex(cards, seen, 0), 2);
  assert.equal(context.previousUnseenIndex(cards, seen, 0), 3);
  assert.equal(context.nextUnseenIndex(cards, new Set(["A", "B", "C"]), 2), 3);
});
test("unique counter and reset are wired into advancement, not cumulative count", () => {
  assert.match(source, /const count = seen\.size;/);
  assert.match(source, /if \(finalCard\) persistProgress\(\{ count: 0, seen: new Set\(\) \}\)/);
  assert.doesNotMatch(source, /previousProgress\.count \+ 1/);
});
