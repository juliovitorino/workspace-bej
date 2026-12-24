export type MonthlyPeriod = "current" | "previous" | "3" | "6" | "12";

export function parseMonthlyPeriod(value: string | null): MonthlyPeriod {
  return value === "current" || value === "previous" || value === "3" || value === "6" ? value : "12";
}

type Entry = { date: string; seconds: number };

// Local calendar months, independent of day length, leap years and UTC offsets.
export function monthlyOverview<T extends Entry>(
  entries: readonly T[],
  year: number,
  month: number,
  selection: MonthlyPeriod,
  matches: (entry: T) => boolean,
) {
  const hasPrevious = entries.some(e => e.seconds > 0 && e.date.startsWith(`${year - 1}-`));
  const period = selection === "previous" && !hasPrevious ? "12" : selection;
  const annual = period === "current" || period === "previous";
  const count = annual ? 12 : Number(period);
  const start = annual ? (year - Number(period === "previous")) * 12 : year * 12 + month - count + 1;
  const months = Array.from({length: count}, (_, offset) => {
    const key = start + offset;
    return {key, year: Math.floor(key / 12), month: key % 12, seconds: 0, moduleSeconds: 0};
  });
  for (const entry of entries) {
    const m = Number(entry.date.slice(5, 7));
    if (m < 1 || m > 12 || entry.seconds <= 0) continue;
    const bucket = months[Number(entry.date.slice(0, 4)) * 12 + m - 1 - start];
    if (!bucket) continue;
    bucket.seconds += entry.seconds;
    if (matches(entry)) bucket.moduleSeconds += entry.seconds;
  }
  return {
    hasPrevious, period,
    crossesYear: months[0].year !== months[count - 1].year,
    months: months.filter(item => item.seconds > 0),
  };
}
