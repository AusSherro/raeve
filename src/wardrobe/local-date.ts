/**
 * Today's date on the server's clock, as midnight UTC. Calendar dates are
 * stored and formatted in UTC, so reading "today" from the UTC clock would be
 * a day behind each morning east of Greenwich.
 */
export function todayAsUtcDate(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}
