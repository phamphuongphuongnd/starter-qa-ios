import { BOM, csvCell, csvLine, toCsv } from '../csv';

describe('csvCell', () => {
  it('empty for null / undefined, numbers as they are, non-finite numbers empty', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(Number.NaN)).toBe('');
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('quotes a comma, a quote or a line break (quotes doubled); plain text stays bare', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(csvCell('cr\r\nlf')).toBe('"cr\r\nlf"');
  });

  it('keeps Vietnamese, emoji and other scripts untouched', () => {
    expect(csvCell('Tiếng Việt có dấu ồ ữ 🎉 日本語')).toBe('Tiếng Việt có dấu ồ ữ 🎉 日本語');
  });

  it.each([
    ['=1+1', "'=1+1"],
    ['+SUM(A1)', "'+SUM(A1)"],
    ['-2+3', "'-2+3"],
    ['@cmd', "'@cmd"],
    ['  =HYPERLINK("x")', `"'  =HYPERLINK(""x"")"`],
    ['\tTAB', "'\tTAB"],
    ['\rCR', `"'\rCR"`],
    ['＝1+1', "'＝1+1"],
    ['=a,b', `"'=a,b"`],
  ])('CSV injection: %j → %j', (input, out) => {
    expect(csvCell(input)).toBe(out);
  });

  it('a plain number written as text stays a number', () => {
    expect(csvCell('-12.50')).toBe('-12.50');
    expect(csvCell('+5')).toBe("'+5");
    expect(csvCell('-')).toBe("'-");
  });
});

describe('toCsv', () => {
  it('BOM + header + rows, CRLF after every line', () => {
    expect(toCsv(['a', 'b'], [[1, 'x,y'], [null, '=1']])).toBe(`${BOM}a,b\r\n1,"x,y"\r\n,'=1\r\n`);
    expect(csvLine(['a', 2, null])).toBe('a,2,');
  });
});
