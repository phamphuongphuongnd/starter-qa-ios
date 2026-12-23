/**
 * STARTER demo sample data: notes that cover every rule the form has (photo / none, amount / none, an old day, a long
 * body), with the numbers a test or a person should then see (A010: sample data must cover every rule, with expected
 * numbers). Replace with the app's own (`product.md` §8).
 */

/** The phone's clock while the sample is loaded in Jest (local time). */
export const SAMPLE_NOW = '2026-12-15T10:00:00';

export interface SampleNote {
  key: string;
  title: string;
  body: string;
  /** What is typed in the amount field ('' = none). */
  amount: string;
  /** Saved this many days before now; the note's date is the same day. */
  daysAgo: number;
  photo: boolean;
}

export const SAMPLE_NOTES: readonly SampleNote[] = [
  { key: 'n1', title: 'Groceries', body: 'Milk, eggs, rice', amount: '23.40', daysAgo: 0, photo: true },
  { key: 'n2', title: 'Car wash', body: '', amount: '12', daysAgo: 1, photo: false },
  { key: 'n3', title: 'Birthday ideas', body: 'A long note.\n'.repeat(40).trim(), amount: '', daysAgo: 3, photo: false },
  { key: 'n4', title: 'Receipt — new chair', body: 'Keep for the warranty', amount: '149.99', daysAgo: 10, photo: true },
  { key: 'n5', title: 'Last year', body: 'From before the new year', amount: '0.50', daysAgo: 400, photo: true },
];

/** What the sample adds up to. */
export const SAMPLE_EXPECT = {
  notes: SAMPLE_NOTES.length,
  /** Note photos (each also has its thumbnail file). */
  photos: SAMPLE_NOTES.filter((n) => n.photo).length,
  /** Sum of the amounts, in cents. */
  totalCents: 2340 + 1200 + 14999 + 50,
} as const;
