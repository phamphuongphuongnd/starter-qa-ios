import {
  cleanMilesTyping,
  cleanMoneyTyping,
  editMoneyField,
  formatMilesField,
  formatMoneyField,
  parseMiles,
  parseMoney,
  snapToStep,
} from '../numberInput';

describe('money field (product.md §5.0: 2 decimals, "$" fixed)', () => {
  it('cleans typing', () => {
    expect(cleanMoneyTyping('1,650.509')).toBe('1,650.50');
    expect(cleanMoneyTyping('$12')).toBe('12');
    expect(cleanMoneyTyping('1.2.3')).toBe('1.23');
    expect(cleanMoneyTyping('007')).toBe('7');
  });
  it('BB-17: commas are kept while typing and read on Save — key by key and pasted give the same amount', () => {
    // Typing key by key: every prefix stays as typed (the old cleaner turned "1," into "1." and then cut "1,234" to "1.23").
    const keys = (txt: string) => [...txt].reduce((field, k) => cleanMoneyTyping(field + k), '');
    for (const typed of ['1,234', '1,234.56', '12,50', '12,', '1,650', '1,234,567.8']) expect(keys(typed)).toBe(cleanMoneyTyping(typed));
    const cents = (txt: string) => parseMoney(keys(txt));
    expect(['1,234', '1,234.56', '1,234,567.8', '12,50', '12,5', '12,', '0,99'].map(cents)).toEqual([
      { cents: 123400 },
      { cents: 123456 },
      { cents: 123456780 },
      { cents: 1250 },
      { cents: 1250 },
      { cents: 1200 },
      { cents: 99 },
    ]);
    for (const bad of ['1,2345', '12,345,6', '1,23,456', ',', '12,50,1']) expect([bad, cents(bad).error]).toEqual([bad, 'invalid']);
    expect(cleanMoneyTyping('-5')).toBe('-5');
    expect(cleanMoneyTyping('\u22125')).toBe('-5');
    expect(parseMoney('-5')).toEqual({ cents: null, error: 'invalid' });
  });
  it('parses to cents', () => {
    expect(parseMoney('12.5')).toEqual({ cents: 1250 });
    expect(parseMoney('')).toEqual({ cents: null });
    expect(parseMoney('.')).toEqual({ cents: null, error: 'invalid' });
    expect(parseMoney('999999999').error).toBe('tooLarge');
  });
  it('formats', () => {
    expect(formatMoneyField(107642)).toBe('1,076.42');
    expect(formatMoneyField(null)).toBe('');
    expect(editMoneyField(165000)).toBe('1650');
    expect(editMoneyField(1250)).toBe('12.50');
  });
});

describe('miles field (1 decimal, tenths)', () => {
  it('cleans typing to one decimal', () => {
    expect(cleanMilesTyping('12.55')).toBe('12.5');
    expect(cleanMilesTyping('1,200')).toBe('1200');
    expect(cleanMilesTyping('0.')).toBe('0.');
  });
  it('parses to tenths', () => {
    expect(parseMiles('12.5')).toEqual({ tenths: 125 });
    expect(parseMiles('12')).toEqual({ tenths: 120 });
    expect(parseMiles('12.')).toEqual({ tenths: 120 });
    expect(parseMiles('')).toEqual({ tenths: null });
    expect(parseMiles('1.25').error).toBe('invalid');
    expect(parseMiles('10000').error).toBe('tooLarge');
  });
  it('formats', () => {
    expect(formatMilesField(125)).toBe('12.5');
    expect(formatMilesField(120)).toBe('12');
    expect(formatMilesField(null)).toBe('');
  });
});

describe('time step', () => {
  it('snaps to 5 minutes', () => {
    expect(snapToStep(607)).toBe(605);
    expect(snapToStep(608)).toBe(610);
    expect(snapToStep(1438)).toBe(1440 % 1440);
  });
});

describe('branches (white-box 2026-12-23)', () => {
  it('numberInput:40 / :84 no digit before the point: ".5" is $0.50 and 0.5 mi', () => {
    expect(parseMoney('.5')).toEqual({ cents: 50 });
    expect(parseMoney('$.05')).toEqual({ cents: 5 });
    expect(parseMiles('.5')).toEqual({ tenths: 5 });
  });
  it('numberInput:50 a negative amount shows its minus (a refund shown back)', () => {
    expect(formatMoneyField(-150)).toBe('-1.50');
    expect(formatMoneyField(-123456789)).toBe('-1,234,567.89');
  });
  it('numberInput:55 no stored amount: the field opens empty for editing', () => {
    expect(editMoneyField(null)).toBe('');
    expect(editMoneyField(undefined)).toBe('');
  });
});
