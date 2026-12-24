/**
 * Export rows as a PDF or a CSV file, then the share sheet or a folder the user picks. Pure: the phone's side is a port
 * (./native.ts), Jest passes a fake. What gets exported is an `ExportSource` (the demo: ./notesSource.ts).
 *
 * Order: earlier exports leave the cache → rows read (none → `empty`, no file made) → file built a chunk at a time
 * (progress, Cancel, the screen keeps drawing) → PDF printed (≤ `printMs`, else `too_slow`: A006 B-76) → share / save.
 * The shared copy stays in the cache until the next export or "Delete all": the receiving app may still be reading it
 * after the share sheet closed (Android). A copy saved into a folder is removed from the cache at once.
 */
import type { AppDeps } from '@/db/services/ports';

import { BOM, csvLine, type Cell } from './csv';
import { exportFileName } from './format';
import { html, raw, type HtmlValue } from './html';
import { picture, pdfPage, type Paper } from './pdf';

export type ExportKind = 'pdf' | 'csv';
export type ExportTarget = 'share' | 'folder';

export const EXPORT_TYPES: Record<ExportKind, { mimeType: string; UTI: string }> = {
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
  csv: { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' },
};

export interface ExportSource<T> {
  /** File name start: `Starter-notes` → `Starter-notes-2026-12-23-0930.pdf`. Never user text (A008 B-49). */
  baseName: string;
  /** Every row, in file order (the PDF keeps the first `pdfRows`). */
  rows(): T[];
  csvHeader(): string[];
  csvRow(row: T): Cell[];
  pdfTitle(): string;
  pdfSubtitle(total: number, at: Date): string;
  /** "The PDF has the first 2,000 of 2,400 …": only when rows were left out of the PDF. */
  pdfCapped(shown: number, total: number): string;
  /** One item. `pic`: the picture to show, or null; `leftOut`: the row has one, but it did not fit in this PDF. */
  pdfItem(row: T, pic: HtmlValue | null, leftOut: boolean): HtmlValue;
  /** App-relative path of the row's small picture (a thumbnail), or null. */
  picturePath?(row: T): string | null;
  /** Alt text of a picture. */
  pictureAlt?(row: T): string;
}

export type ExportStep = 'reading' | 'printing' | 'saving';
export interface ExportProgress {
  step: ExportStep;
  done: number;
  total: number;
}

export type ExportResult =
  | { status: 'empty' }
  | { status: 'cancelled' }
  /** Share sheet shown and closed (NOT that the file was saved: Android can't tell, A008 B-68). */
  | { status: 'shared'; fileName: string; rows: number; capped: boolean }
  | { status: 'saved'; fileName: string; rows: number; capped: boolean }
  /** No share sheet on this device. */
  | { status: 'not_shared' };

export type ExportErrorCode = 'too_slow' | 'no_space' | 'failed';
export class ExportError extends Error {
  constructor(
    readonly code: ExportErrorCode,
    readonly cause?: unknown,
  ) {
    super(`export ${code}`);
    this.name = 'ExportError';
  }
}

export interface ExportPort {
  /** Earlier exports out of the cache folder. Never throws. */
  clear(): void;
  /** Writes `text` (UTF-8) to the cache folder as `fileName`; returns its uri. */
  writeText(fileName: string, text: string): Promise<string>;
  /** App-relative file → base64; null when it can't be read. */
  readBase64(path: string): Promise<string | null>;
  /** HTML → temporary PDF file uri. */
  print(html: string, paper: Paper): Promise<string>;
  /** Moves the printed file into the cache folder as `fileName`; returns its uri. */
  keep(tempUri: string, fileName: string): Promise<string>;
  /** Removes a file this export made. Never throws. */
  drop(uri: string): void;
  /** false = no share sheet on this device. */
  share(uri: string, kind: ExportKind, dialogTitle: string): Promise<boolean>;
  /** Folder picker → copy as `fileName` (never over a file: "name (2)"); the name it got, null = cancelled. */
  saveToFolder(uri: string, fileName: string, kind: ExportKind): Promise<string | null>;
  /** Lets the screen draw between chunks. */
  pause(): Promise<void>;
}

export const LIMITS = {
  /** Rows in one PDF (A006 B-76: ~8,000 rows hung the WebView at 2.9 GB). The CSV always has every row. */
  pdfRows: 2000,
  /** Pictures in one PDF and their bytes together (each is decoded to a bitmap while printing). */
  pictures: 200,
  pictureBytes: 8 * 1024 * 1024,
  /** A picture bigger than this is not a thumbnail: left out. */
  onePicture: 400 * 1024,
  /** Printing longer than this → `too_slow`. */
  printMs: 120_000,
  /** Rows per chunk between progress / Cancel checks. */
  chunk: 25,
  /** Less free space than this when something fails → `no_space`. */
  lowSpace: 50 * 1024 * 1024,
};
export type ExportLimits = typeof LIMITS;

export interface ExportOptions {
  kind: ExportKind;
  target: ExportTarget;
  paper: Paper;
  /** Share sheet title (Android). */
  dialogTitle: string;
  onProgress?: (p: ExportProgress) => void;
  /** Cancel asked: checked between chunks and after printing. */
  cancelled?: () => boolean;
  limits?: Partial<ExportLimits>;
}

class Cancelled extends Error {}

function lowSpace(deps: AppDeps, limits: ExportLimits): boolean {
  try {
    return deps.files.freeBytes() < limits.lowSpace;
  } catch {
    return false;
  }
}

/** Waits for `p` at most `ms`; a result that comes later is handed to `late` (its file removed). */
function within<T>(p: Promise<T>, ms: number, late: (v: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let over = false;
    const timer = setTimeout(() => {
      over = true;
      reject(new ExportError('too_slow'));
    }, ms);
    p.then(
      (v) => {
        if (over) return late(v);
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        if (over) return;
        clearTimeout(timer);
        reject(e as Error);
      },
    );
  });
}

export async function runExport<T>(source: ExportSource<T>, deps: AppDeps, port: ExportPort, opts: ExportOptions): Promise<ExportResult> {
  const limits = { ...LIMITS, ...opts.limits };
  const check = () => {
    if (opts.cancelled?.()) throw new Cancelled();
  };
  const report = (step: ExportStep, done: number, total: number) => opts.onProgress?.({ step, done, total });
  let made: string | null = null;
  try {
    port.clear();
    const rows = source.rows();
    if (rows.length === 0) return { status: 'empty' };
    const at = deps.clock.now();
    const fileName = exportFileName(source.baseName, opts.kind, at);
    const taken = opts.kind === 'pdf' ? rows.slice(0, limits.pdfRows) : rows;
    const capped = taken.length < rows.length;

    // Built a chunk at a time: progress, Cancel and a screen that keeps drawing.
    const parts: string[] = [];
    let pictures = 0;
    let pictureBytes = 0;
    const pictureOf = async (row: T): Promise<{ pic: HtmlValue | null; leftOut: boolean }> => {
      const path = source.picturePath?.(row) ?? null;
      if (!path) return { pic: null, leftOut: false };
      const size = deps.files.size(path);
      if (size <= 0) return { pic: null, leftOut: false }; // file gone: nothing to say
      if (size > limits.onePicture || pictures >= limits.pictures || pictureBytes + size > limits.pictureBytes) return { pic: null, leftOut: true };
      const data = await port.readBase64(path);
      if (!data) return { pic: null, leftOut: true };
      pictures++;
      pictureBytes += size;
      return { pic: picture(data, path, source.pictureAlt?.(row) ?? ''), leftOut: false };
    };
    report('reading', 0, taken.length);
    for (let i = 0; i < taken.length; i += limits.chunk) {
      check();
      for (const row of taken.slice(i, i + limits.chunk)) {
        if (opts.kind === 'csv') parts.push(csvLine(source.csvRow(row)));
        else {
          const { pic, leftOut } = await pictureOf(row);
          parts.push(html`${source.pdfItem(row, pic, leftOut)}`.value);
        }
      }
      report('reading', Math.min(i + limits.chunk, taken.length), taken.length);
      await port.pause();
    }
    check();

    try {
      if (opts.kind === 'csv') {
        made = await port.writeText(fileName, BOM + [csvLine(source.csvHeader()), ...parts].join('\r\n') + '\r\n');
      } else {
        const doc = pdfPage({
          title: source.pdfTitle(),
          subtitle: source.pdfSubtitle(rows.length, at),
          notice: capped ? source.pdfCapped(taken.length, rows.length) : null,
          body: raw(parts.join('')),
          paper: opts.paper,
        });
        parts.length = 0;
        report('printing', 0, 1);
        const temp = await within(port.print(doc, opts.paper), limits.printMs, (late) => port.drop(late));
        if (opts.cancelled?.()) {
          port.drop(temp);
          throw new Cancelled();
        }
        made = await port.keep(temp, fileName);
      }
    } catch (e) {
      if (e instanceof Cancelled || e instanceof ExportError) throw e;
      throw new ExportError(lowSpace(deps, limits) ? 'no_space' : 'failed', e);
    }
    check();

    report('saving', 0, 1);
    if (opts.target === 'share') {
      const shown = await port.share(made, opts.kind, opts.dialogTitle);
      return shown ? { status: 'shared', fileName, rows: taken.length, capped } : { status: 'not_shared' };
    }
    const savedAs = await port.saveToFolder(made, fileName, opts.kind);
    port.drop(made);
    made = null;
    return savedAs === null ? { status: 'cancelled' } : { status: 'saved', fileName: savedAs, rows: taken.length, capped };
  } catch (e) {
    if (made) port.drop(made);
    if (e instanceof Cancelled) return { status: 'cancelled' };
    if (e instanceof ExportError) throw e;
    throw new ExportError(lowSpace(deps, limits) ? 'no_space' : 'failed', e);
  }
}
