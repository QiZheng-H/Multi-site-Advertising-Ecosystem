export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Beijing business date (YYYY-MM-DD) for an instant. */
export function businessDateOf(instant = new Date()) {
  const date = instant instanceof Date ? instant : new Date(instant);
  return new Date(date.getTime() + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC instant at which a Beijing business day starts. */
export function startOfBeijingDay(dateString) {
  return new Date(Date.parse(`${dateString}T00:00:00.000Z`) - BEIJING_OFFSET_MS);
}

/** UTC instant just after a Beijing business day ends (exclusive). */
export function endOfBeijingDayExclusive(dateString) {
  return new Date(Date.parse(`${dateString}T00:00:00.000Z`) - BEIJING_OFFSET_MS + DAY_MS);
}

/** UTC instant of the last millisecond of a Beijing business day. */
export function endOfBeijingDay(dateString) {
  return new Date(endOfBeijingDayExclusive(dateString).getTime() - 1);
}

export function addDaysToDate(dateString, days) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function differenceInBusinessDays(fromDate, toDate) {
  return Math.round((Date.parse(`${toDate}T00:00:00.000Z`) - Date.parse(`${fromDate}T00:00:00.000Z`)) / DAY_MS);
}

export function iso(instant = new Date()) {
  return new Date(instant).toISOString();
}

export function plusSeconds(instant, seconds) {
  return new Date(new Date(instant).getTime() + seconds * 1000);
}

export function isIsoDateString(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function isValidInstant(value) {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

/** A compact Beijing date + time for logs and admin tables. */
export function formatBeijing(instant) {
  if (!instant) return null;
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getTime() + BEIJING_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19);
}
