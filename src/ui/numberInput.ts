/**
 * Number fields: money text ⇄ integer cents (product.md §5.0: number keyboard, 2 decimals, "$" fixed left), miles ⇄
 * tenths (1 decimal), time step. Pure: unit-tested in __tests__/numberInput.test.ts.
 */

/** Largest amount a field accepts ($99,999,999.99) — keeps cents a safe integer and the layout sane. */
export const MAX_CENTS = 9_999_999_999;

/**
 * What the user may have typed so far, cleaned while typing: digits, ',' and one '.', at most 2 decimals after the '.';
 * '$' / spaces dropped. "$12" → "12", "1.2.3" → "1.23", "1,650.509" → "1,650.50".
 * A comma is KEPT as typed and read on Save (parseMoney): changing it while typing made the same keys give two amounts —
 * "1,234" key by key became "1.23" (STARTER BB-17, black-box retest). A leading minus is kept so Save says it is wrong
 * instead of saving $5.00 for "-5" (BB-17).
 */
export function cleanMoneyTyping(text: string): string {
  const minus = /^\s*[-\u2212]/.test(text) ? '-' : '';
  let s = text.replace(/[^0-9.,]/g, '');
  const dot = s.indexOf('.');
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/[.,]/g, '');
  const [whole, dec] = s.split('.');
  const w = (whole ?? '').replace(/^0+(?=\d)/, '');
  return minus + (dec === undefined ? w : `${w}.${dec.slice(0, 2)}`);
}

export type MoneyParse = { cents: number | null; error?: 'invalid' | 'tooLarge' };

/**
 * Field text → cents. Empty → null (no error: "required" is the screen's rule). Commas (BB-17): groups of three are
 * thousands ("1,234" → 1234, "1,234.56"); one comma with at most 2 digits after it and no '.' is the decimal point
 * ("12,50" → 12.50, "12," → 12); any other comma is an error, never a silent guess.
 */
export function parseMoney(text: string): MoneyParse {
  let s = text.replace(/[\s$]/g, '');
  if (s === '') return { cents: null };
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d*,\d{0,2}$/.test(s)) s = s.replace(',', '.');
  if (!/^\d*(\.\d{0,2})?$/.test(s) || s === '.') return { cents: null, error: 'invalid' };
  const [whole, dec = ''] = s.split('.');
  const cents = Number(whole || '0') * 100 + Number(dec.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return { cents: null, error: 'tooLarge' };
  return { cents };
}

/** Cents → field text when not focused: "1,650.00" (always 2 decimals, commas, no '$' — the field shows it). */
export function formatMoneyField(cents: number | null | undefined): string {
  if (cents == null) return '';
  const abs = Math.abs(Math.round(cents));
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '-' : ''}${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/** Cents → text while editing: "1650.5" stays as typed; from a stored value "1650" / "1650.50". */
export function editMoneyField(cents: number | null | undefined): string {
  if (cents == null) return '';
  const abs = Math.abs(Math.round(cents));
  const rest = abs % 100;
  return `${Math.floor(abs / 100)}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

// ---------------------------------------------------------------- miles (1 decimal, stored as tenths)

/** Largest distance a field accepts (9,999.9 mi). */
export const MAX_TENTHS = 99_999;

/** Miles typed so far: digits and one '.', at most 1 decimal. "12.55" → "12.5", "1,200" → "1200". */
export function cleanMilesTyping(text: string): string {
  let s = text.replace(/[^0-9.]/g, '');
  const dot = s.indexOf('.');
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
  const [whole, dec] = s.split('.');
  const w = (whole ?? '').replace(/^0+(?=\d)/, '');
  return dec === undefined ? w : `${w}.${dec.slice(0, 1)}`;
}

export type MilesParse = { tenths: number | null; error?: 'invalid' | 'tooLarge' };

/** "12.5" → 125 tenths. Empty → null. */
export function parseMiles(text: string): MilesParse {
  const s = text.replace(/[\s,]/g, '');
  if (s === '') return { tenths: null };
  if (!/^\d*(\.\d?)?$/.test(s) || s === '.') return { tenths: null, error: 'invalid' };
  const [whole, dec = ''] = s.split('.');
  const tenths = Number(whole || '0') * 10 + Number(dec || '0');
  if (!Number.isSafeInteger(tenths) || tenths > MAX_TENTHS) return { tenths: null, error: 'tooLarge' };
  return { tenths };
}

/** 125 → "12.5", 120 → "12" (as the user would type it). */
export function formatMilesField(tenths: number | null | undefined): string {
  if (tenths == null) return '';
  const t = Math.round(Math.abs(tenths));
  return t % 10 === 0 ? String(t / 10) : `${Math.floor(t / 10)}.${t % 10}`;
}

// ---------------------------------------------------------------- times (5-minute step)

/** Minute of day snapped to the 5-minute step of the time picker (product.md §5.0): 607 → 605, 608 → 610. */
export function snapToStep(minuteOfDay: number, step = 5): number {
  return (Math.round(minuteOfDay / step) * step) % (24 * 60);
}
