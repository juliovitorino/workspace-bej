import type { StudySession } from "./studyStorage";

// Lossless hourly buckets. UTC start hours are stable when a device changes zone.
// Keep exact intervals and daily attribution so the local heatmap can split them
// across hours as before. UUIDs are essential for late/offline merges with v1.
type Dimension = [string, string | null, string, string, string | null, string | null];
interface Archive {
  version: 1;
  dimensions: Dimension[];
  hours: string;
  exceptions: [string | null, StudySession["dailySeconds"] | null, string | null][];
  count: number;
  seconds: number;
}
const HOUR = 3600000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// 15 bits per UTF-16 unit. Avoid surrogates, escapes, controls and delimiters.
const OFFSET = 0x3400, MORE = 0x4000;
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid hourly archive");
}

// CRC32 detects accidental corruption. It is not an authenticity check.
export function checksum(data: unknown) {
  let crc = -1;
  for (const byte of new TextEncoder().encode(JSON.stringify(data))) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (~crc >>> 0).toString(16).padStart(8, "0");
}

export function packSessions(sessions: StudySession[]) {
  const dimensions: Dimension[] = [], exceptions: Archive["exceptions"] = [];
  const indices = new Map<string, number>();
  let hours = "", seconds = 0;
  function put(n: number) {
    requireValid(Number.isSafeInteger(n) && n >= 0);
    while (n >= MORE) {
      hours += String.fromCharCode(OFFSET + MORE + n % MORE);
      n = Math.floor(n / MORE);
    }
    hours += String.fromCharCode(OFFSET + n);
  }
  const sorted = sessions.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
  let previousHour = Math.floor(Date.parse("0000-01-01T00:00:00Z") / HOUR);
  for (let i = 0; i < sorted.length;) {
    const hour = Math.floor(Date.parse(sorted[i].startedAt) / HOUR);
    let end = i + 1;
    while (end < sorted.length && Math.floor(Date.parse(sorted[end].startedAt) / HOUR) === hour) end++;
    put(hour - previousHour);
    put(end - i);
    previousHour = hour;
    for (; i < end; i++) {
      const s = sorted[i];
      const dimension: Dimension = [s.language, s.sourceLanguage ?? null, s.module, s.mode, s.category ?? null, s.subcategory ?? null];
      const key = JSON.stringify(dimension);
      if (!indices.has(key)) indices.set(key, dimensions.push(dimension) - 1);
      const start = Date.parse(s.startedAt);
      const uuid = UUID.test(s.id);
      const simpleDay = s.dailySeconds && Object.keys(s.dailySeconds).length === 1 &&
        s.dailySeconds[s.startedAt.slice(0, 10)] === s.activeSeconds;
      const days = simpleDay ? null : s.dailySeconds ?? null;
      const special = !uuid || days !== null || s.note !== undefined;
      // Header = dimension index + flags (UUID, implicit day, exception).
      put(indices.get(key)! * 8 + (uuid ? 1 : 0) + (simpleDay ? 2 : 0) + (special ? 4 : 0));
      put(start - hour * HOUR);
      put(s.activeSeconds);
      put(Date.parse(s.endedAt) - start - s.activeSeconds * 1000);
      seconds += s.activeSeconds;
      if (uuid) {
        let bits = BigInt("0x" + s.id.replaceAll("-", ""));
        for (let j = 0; j < 9; j++, bits >>= 15n) hours += String.fromCharCode(OFFSET + Number(bits & 32767n));
      }
      if (special) exceptions.push([uuid ? null : s.id, days, s.note ?? null]);
    }
  }
  const archive: Archive = { version: 1, dimensions, hours, exceptions, count: sessions.length, seconds };
  return { ...archive, crc: checksum(archive) };
}

export function unpackSessions(input: unknown, validate: (v: unknown) => StudySession): StudySession[] {
  requireValid(input && typeof input === "object");
  const { crc, ...data } = input as Archive & { crc: string };
  const { version, dimensions, hours, exceptions, count, seconds } = data;
  requireValid(version === 1 && typeof hours === "string" && Array.isArray(dimensions) && Array.isArray(exceptions));
  requireValid(Number.isSafeInteger(count) && count >= 0 && count <= 100000 && dimensions.length <= count && exceptions.length <= count);
  requireValid(crc === checksum(data));
  let pos = 0, extra = 0, total = 0;
  function digit() {
    const n = hours.charCodeAt(pos++) - OFFSET;
    requireValid(n >= 0 && n < 32768);
    return n;
  }
  function get() {
    let n = 0;
    for (let scale = 1; scale <= Number.MAX_SAFE_INTEGER; scale *= MORE) {
      const d = digit();
      n += (d % MORE) * scale;
      requireValid(Number.isSafeInteger(n));
      if (d < MORE) return n;
    }
    throw new Error("Invalid archive integer");
  }
  const rows: StudySession[] = [];
  let hour = Math.floor(Date.parse("0000-01-01T00:00:00Z") / HOUR);
  while (pos < hours.length) {
    hour += get();
    const length = get();
    requireValid(length > 0 && rows.length + length <= count);
    for (let i = 0; i < length; i++) {
      const header = get(), offset = get(), activeSeconds = get(), gap = get();
      const dim = dimensions[Math.floor(header / 8)];
      requireValid(Array.isArray(dim) && dim.length === 6 && offset < HOUR);
      const [language, sourceLanguage, module, mode, category, subcategory] = dim;
      const start = hour * HOUR + offset;
      const startedAt = new Date(start).toISOString();
      const endedAt = new Date(start + activeSeconds * 1000 + gap).toISOString();
      const parts = header & 4 ? exceptions[extra++] : [null, null, null] as const;
      requireValid(Array.isArray(parts) && parts.length === 3);
      const [legacyId, days, note] = parts;
      let id = legacyId;
      if (header & 1) {
        requireValid(legacyId === null);
        let bits = 0n;
        for (let j = 0; j < 9; j++) bits |= BigInt(digit()) << BigInt(15 * j);
        const hex = bits.toString(16).padStart(32, "0");
        requireValid(hex.length === 32);
        id = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
      }
      requireValid(!(header & 2) || days === null);
      const dailySeconds = header & 2 ? { [startedAt.slice(0,10)]: activeSeconds } : days ?? undefined;
      rows.push(validate({ id, language, sourceLanguage: sourceLanguage ?? undefined, module, mode, startedAt, endedAt,
        activeSeconds, dailySeconds, category: category ?? undefined, subcategory: subcategory ?? undefined, note: note ?? undefined }));
      total += activeSeconds;
    }
  }
  requireValid(extra === exceptions.length && rows.length === count && total === seconds);
  return rows;
}
