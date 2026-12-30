const DAY = 24 * 60 * 60 * 1000;

/** How long ago a day was, in words: "today", "3 days ago", "2 months ago". */
export function timeAgo(date: Date, locale: string, now = new Date()): string {
  const midnight = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  // Rounded, because a day is an hour longer or shorter when the clocks change.
  const days = Math.round((midnight(now) - midnight(new Date(date))) / DAY);
  const words = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (days < 14) return words.format(-days, 'day');
  if (days < 60) return words.format(-Math.floor(days / 7), 'week');
  if (days < 730) return words.format(-Math.floor(days / 30.4), 'month');
  return words.format(-Math.floor(days / 365), 'year');
}
