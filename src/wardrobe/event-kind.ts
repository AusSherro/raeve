import type { DressLevel } from './suggest/outfit-engine';

export const EVENT_KINDS = [
  'wedding',
  'party',
  'dinner',
  'date',
  'show',
  'work',
  'family',
  'other',
] as const;

export type EventKind = (typeof EVENT_KINDS)[number];

/** How dressed up a suggestion for it starts out. */
export const DRESS_FOR: Partial<Record<string, DressLevel>> = {
  wedding: 'formal',
  party: 'smart',
  dinner: 'smart',
  date: 'smart',
  work: 'smart',
};
