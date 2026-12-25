import { test } from "node:test";
import assert from "node:assert/strict";
import { monthlyOverview, parseMonthlyPeriod } from "../src/features/study/monthlyPeriod.ts";

const entries = ["2026-01", "2026-02", "2026-07", "2026-08", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]
  .map(date => ({ date: date + "-01", seconds: 60, module: date.endsWith("12") ? "reading" : "other" }));
const view = (period, data = entries) => monthlyOverview(data, 2027, 0, period, e => e.module === "reading");

test("January rolling periods include the current month and exclude the next month", () => {
  for (const [period, first, count] of [["3", 10, 3], ["6", 7, 5], ["12", 1, 7]]) {
    const { months, crossesYear } = view(period);
    assert.ok(crossesYear);
    assert.equal(months[0].month, first);
    assert.equal(months.at(-1).year, 2027);
    assert.equal(months.at(-1).month, 0);
    assert.equal(months.reduce((n, m) => n + m.seconds, 0), count * 60);
    assert.equal(months.reduce((n, m) => n + m.moduleSeconds, 0), 60);
  }
});

test("Calendar years and previous-year availability", () => {
  assert.equal(view("previous").months.length, 7);
  assert.equal(view("current").months.length, 2);
  const empty = view("previous", [{date:"2026-12-31",seconds:0},{date:"2025-12-31",seconds:60}]);
  assert.equal(empty.hasPrevious, false);
  assert.equal(empty.period, "12");
  assert.deepEqual(empty.months, []);
});

test("Default, invalid and saved preferences", () => {
  for (const value of [null, "2026", "12"]) assert.equal(parseMonthlyPeriod(value), "12");
  for (const value of ["3","6","current","previous"]) assert.equal(parseMonthlyPeriod(value), value);
});
