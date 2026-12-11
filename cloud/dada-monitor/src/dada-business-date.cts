export const AFTER_MIDNIGHT_UNTIL = "04:00";

// Compare theater-local wall time, not UTC; only call on the requested business-day inventory.
export function isShowForBusinessDate(localDateTime: string, businessDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate) || typeof localDateTime !== "string") return false;
  const day = new Date(`${businessDate}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== businessDate) return false;
  const local = /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(localDateTime);
  if (!local) return false;
  if (local[1] === businessDate) return true;
  day.setUTCDate(day.getUTCDate() + 1);
  return local[1] === day.toISOString().slice(0,10) && local[2] < AFTER_MIDNIGHT_UNTIL;
}
