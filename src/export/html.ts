/**
 * Safe HTML for the PDFs (A008 src/pdf/shell.ts, A010 src/pdf/html.ts): `html\`<p>${value}</p>\`` escapes every value; nest
 * trusted fragments (other `html` results, `raw`) freely. Never log HTML (it holds the user's notes).
 */
export class SafeHtml {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

/** Text for element content and quoted attribute values. null / undefined → ''. */
export function escapeHtml(value: unknown): string {
  if (value == null) return '';
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Markup the app itself wrote (CSS, a data: URI it built). Never user text. */
export const raw = (markup: string) => new SafeHtml(markup);

export type HtmlValue = SafeHtml | string | number | boolean | null | undefined | readonly HtmlValue[];

function render(v: HtmlValue): string {
  if (v instanceof SafeHtml) return v.value;
  if (Array.isArray(v)) return (v as readonly HtmlValue[]).map(render).join('');
  if (v === true || v === false) return '';
  return escapeHtml(v);
}

/** Tagged template: values escaped, arrays joined, SafeHtml as it is; `false` / `true` print nothing (`cond && html\`…\``). */
export function html(strings: TemplateStringsArray, ...values: HtmlValue[]): SafeHtml {
  let out = strings[0]!;
  values.forEach((v, i) => {
    out += render(v) + strings[i + 1]!;
  });
  return new SafeHtml(out);
}

/** Text with its line breaks kept. */
export function multiline(text: string | null | undefined): SafeHtml {
  return new SafeHtml(escapeHtml(text ?? '').replace(/\r\n?|\n/g, '<br>'));
}
