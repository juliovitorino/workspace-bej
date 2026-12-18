// All rows share one positioned parent whose first pixel is at the guide.
type Row = Pick<HTMLElement, "offsetTop" | "offsetHeight">;
export function capturePosition(rows: Row[], y: number) {
  const index = rows.findIndex(row => row.offsetTop + row.offsetHeight > y);
  if (index < 0) return null;
  const row = rows[index];
  return {index, fraction: Math.max(0, y - row.offsetTop) / Math.max(1, row.offsetHeight)};
}

export function restorePosition(rows: Row[], anchor: NonNullable<ReturnType<typeof capturePosition>>) {
  const row = rows[anchor.index];
  return row ? row.offsetTop + anchor.fraction * row.offsetHeight : undefined;
}

export function paragraphPosition(rows: Row[], y: number, direction: 1 | -1) {
  if (direction === 1) return rows.find(row => row.offsetTop > y + 1)?.offsetTop;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].offsetTop < y - 1) return rows[i].offsetTop;
  }
  return 0;
}
