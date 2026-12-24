/**
 * PDF page around the app's own body (A008 shell, A006 / A010 lessons). Pure: the phone prints it in ./native.ts.
 * - Paper: A4, or US Letter where Letter is the norm (`paperFor(region)`); `@page` and expo-print get the same size.
 * - No running header / footer: a repeating <tfoot> lands mid-page on the last page on Android (A008 B-57), and WebView
 *   printing has no page counters. The title, count and export time are on page 1 instead.
 * - Items never split across pages when they fit on one (`break-inside: avoid`); headings stay with what follows (A006 B-29).
 * - Long words / links wrap (`overflow-wrap: anywhere`); emoji through the system colour emoji font.
 */
import { html, raw, type HtmlValue } from './html';

export type Paper = 'a4' | 'letter';
export const PAPERS: readonly Paper[] = ['a4', 'letter'];

/** Points (1/72 in), what expo-print takes as width / height. */
export const PAPER_SIZE: Record<Paper, { width: number; height: number }> = {
  a4: { width: 595, height: 842 },
  letter: { width: 612, height: 792 },
};

/** Countries where US Letter is the usual paper (everyone else: A4). */
const LETTER_REGIONS = new Set(['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR', 'GT', 'CR', 'PA', 'DO', 'SV', 'NI', 'HN', 'BZ']);

export const paperFor = (region: string | null | undefined): Paper => (region && LETTER_REGIONS.has(region.toUpperCase()) ? 'letter' : 'a4');

/** Page margins in points: `@page` on Android, expo-print's `margins` on iOS (WebKit ignores `@page` margins there). */
export const MARGIN = { top: 40, bottom: 40, left: 34, right: 34 };

const FONT = '-apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif, "Apple Color Emoji", "Noto Color Emoji"';

export const pdfCss = (paper: Paper) => `
@page { size: ${paper === 'a4' ? 'A4' : 'letter'}; margin: ${MARGIN.top}pt ${MARGIN.right}pt ${MARGIN.bottom}pt ${MARGIN.left}pt; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; }
body { font-family: ${FONT}; font-size: 10.5pt; line-height: 1.4; overflow-wrap: anywhere;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: tabular-nums; }
h1 { font-size: 16pt; margin: 0 0 2pt; break-after: avoid; page-break-after: avoid; }
.sub { margin: 0 0 10pt; color: #444; font-size: 9.5pt; }
.notice { border: 1px solid #999; border-radius: 3pt; padding: 4pt 6pt; margin: 0 0 10pt; font-size: 9.5pt; }
.item { display: flow-root; border-top: 1px solid #bbb; padding: 6pt 0; break-inside: avoid; page-break-inside: avoid; }
.item img { float: right; max-width: 30mm; max-height: 30mm; margin: 0 0 4pt 8pt; border-radius: 2pt; }
.meta { color: #444; font-size: 9pt; }
.title { font-weight: 700; font-size: 11pt; margin: 1pt 0; }
.amount { font-weight: 700; }
.body { margin-top: 2pt; }
.muted { color: #666; font-size: 8.5pt; }
`;

export interface PdfPageInput {
  title: string;
  /** Second line, e.g. "500 notes · exported Dec 23, 2026, 9:30 AM". */
  subtitle?: string | null;
  /** Boxed line above the items, e.g. "The PDF has the newest 2,000 of 2,400 notes". */
  notice?: string | null;
  body: HtmlValue;
  paper: Paper;
}

/** Whole HTML document. */
export function pdfPage(input: PdfPageInput): string {
  return html`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${input.title}</title><style>${raw(pdfCss(input.paper))}</style></head>
<body><main><h1>${input.title}</h1>${input.subtitle ? html`<p class="sub">${input.subtitle}</p>` : ''}${
    input.notice ? html`<p class="notice">${input.notice}</p>` : ''
  }${input.body}</main></body></html>`.value;
}

/** A small picture for an item: `data:` URI of the app's own file (expo-print's WebView loads no file:// pictures). */
export function picture(base64: string, path: string, alt: string): HtmlValue {
  const type = /\.png$/i.test(path) ? 'image/png' : 'image/jpeg';
  return html`<img src="${raw(`data:${type};base64,${base64.replace(/[^A-Za-z0-9+/=]/g, '')}`)}" alt="${alt}">`;
}
