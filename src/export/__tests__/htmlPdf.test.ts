import { escapeHtml, html, multiline, raw, SafeHtml } from '../html';
import { MARGIN, PAPER_SIZE, paperFor, pdfCss, pdfPage, picture } from '../pdf';

describe('html', () => {
  it('escapes values; SafeHtml, arrays and booleans as documented', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    const inner = html`<b>${'<i>'}</b>`;
    expect(html`<p>${inner}${[1, '<', [raw('<br>')]]}${true}${false}${null}${undefined}</p>`.value).toBe('<p><b>&lt;i&gt;</b>1&lt;<br></p>');
    expect(String(new SafeHtml('x'))).toBe('x');
  });

  it('multiline keeps every kind of line break', () => {
    expect(multiline('a\nb\r\nc\rd<e>').value).toBe('a<br>b<br>c<br>d&lt;e&gt;');
    expect(multiline(null).value).toBe('');
    expect(multiline(undefined).value).toBe('');
  });
});

describe('pdf', () => {
  it('paperFor: Letter in the US and its neighbours, A4 elsewhere or unknown', () => {
    expect(paperFor('US')).toBe('letter');
    expect(paperFor('ca')).toBe('letter');
    expect(paperFor('VN')).toBe('a4');
    expect(paperFor('GB')).toBe('a4');
    expect(paperFor(null)).toBe('a4');
    expect(paperFor(undefined)).toBe('a4');
    expect(paperFor('')).toBe('a4');
  });

  it('page sizes in points, the same size in @page', () => {
    expect(PAPER_SIZE.a4).toEqual({ width: 595, height: 842 });
    expect(PAPER_SIZE.letter).toEqual({ width: 612, height: 792 });
    expect(pdfCss('a4')).toContain('size: A4;');
    expect(pdfCss('letter')).toContain('size: letter;');
    expect(pdfCss('a4')).toContain(`margin: ${MARGIN.top}pt`);
  });

  it('pdfPage: escaped title, optional subtitle and notice, body as given; nothing that repeats per page (B-57)', () => {
    const full = pdfPage({ title: 'Notes <1>', subtitle: 'sub & co', notice: 'only 2,000', body: html`<article>${'x'}</article>`, paper: 'a4' });
    expect(full).toMatch(/^<!DOCTYPE html>/);
    expect(full).toContain('<meta charset="utf-8">');
    expect(full).toContain('<title>Notes &lt;1&gt;</title>');
    expect(full).toContain('<h1>Notes &lt;1&gt;</h1><p class="sub">sub &amp; co</p><p class="notice">only 2,000</p><article>x</article>');
    expect(full).not.toMatch(/tfoot|position:\s*fixed/);
    expect(full).toContain('break-inside: avoid');
    expect(full).toContain('Noto Color Emoji');
    const bare = pdfPage({ title: 'T', body: '', paper: 'letter' });
    expect(bare).not.toContain('class="sub"');
    expect(bare).not.toContain('class="notice"');
    expect(bare).toContain('size: letter');
  });

  it('picture: data URI by extension, stray characters dropped, alt escaped', () => {
    expect(html`${picture('QUJD\n"<x>', 'photos/a.thumb.jpg', 'a "b"')}`.value).toBe('<img src="data:image/jpeg;base64,QUJDx" alt="a &quot;b&quot;">');
    expect(html`${picture('QUJD', 'photos/a.thumb.PNG', '')}`.value).toContain('data:image/png;base64,QUJD');
  });
});
