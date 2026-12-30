import { timeAgo } from './time-ago';

describe('timeAgo', () => {
  const now = new Date(2026, 11, 29, 9);
  const ago = (...day: [number, number, number, number?]) =>
    timeAgo(new Date(...day), 'en', now);

  it('counts calendar days, not hours', () => {
    expect(ago(2026, 11, 29, 1)).toBe('today');
    expect(ago(2026, 11, 28, 23)).toBe('yesterday');
    expect(ago(2026, 11, 22)).toBe('7 days ago');
  });

  it('uses larger steps for longer ago', () => {
    expect(ago(2026, 11, 8)).toBe('3 weeks ago');
    expect(ago(2026, 6, 20)).toBe('5 months ago');
    expect(ago(2023, 5, 1)).toBe('3 years ago');
  });

  it('follows the language', () => {
    expect(timeAgo(new Date(2026, 11, 26), 'de', now)).toBe('vor 3 Tagen');
  });
});
