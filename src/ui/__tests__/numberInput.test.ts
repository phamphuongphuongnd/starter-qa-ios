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
    expect(cleanMoneyTyping('1,650.509')).toBe('1650.50');
    expect(cleanMoneyTyping('$12')).toBe('12');
    expect(cleanMoneyTyping('1.2.3')).toBe('1.23');
    expect(cleanMoneyTyping('007')).toBe('7');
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
