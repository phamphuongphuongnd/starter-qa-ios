import { makeTestDeps } from '@/db/services/testing/fakes';

import { BOM } from '../csv';
import { html } from '../html';
import { EXPORT_TYPES, ExportError, LIMITS, runExport, type ExportOptions, type ExportProgress, type ExportSource } from '../service';
import { b64, makeFakeExportPort } from '../testing/fakePort';

interface Row {
  id: number;
  name: string;
  pic?: string;
}

const source = (rows: Row[], withPictures = true): ExportSource<Row> => ({
  baseName: 'Test-rows',
  rows: () => rows,
  csvHeader: () => ['id', 'name'],
  csvRow: (r) => [r.id, r.name],
  pdfTitle: () => 'Rows',
  pdfSubtitle: (total) => `${total} rows`,
  pdfCapped: (shown, total) => `first ${shown} of ${total}`,
  pdfItem: (r, pic, leftOut) => html`<div class="r">${pic ?? ''}${r.name}${leftOut ? ' [left out]' : ''}</div>`,
  ...(withPictures ? { picturePath: (r: Row) => r.pic ?? null, pictureAlt: (r: Row) => `pic ${r.id}` } : {}),
});

const rowsOf = (n: number, pic?: (i: number) => string | undefined): Row[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `row ${i + 1}`, pic: pic?.(i) }));

const port = makeFakeExportPort();
let deps = makeTestDeps({ now: '2026-12-23T09:30:00' });
const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({ kind: 'csv', target: 'share', paper: 'a4', dialogTitle: 'Export', ...o });

beforeEach(() => {
  port.reset();
  deps = makeTestDeps({ now: '2026-12-23T09:30:00' });
});

describe('runExport — CSV', () => {
  it('no rows → empty, no file made (earlier exports still cleared)', async () => {
    await expect(runExport(source([]), deps, port, opts())).resolves.toEqual({ status: 'empty' });
    expect(port.calls).toEqual(['clear']);
  });

  it('every row, BOM + CRLF, shared under the app + date name; the copy stays for the receiving app', async () => {
    const progress: ExportProgress[] = [];
    const out = await runExport(source(rowsOf(60)), deps, port, opts({ onProgress: (p) => progress.push(p), limits: { chunk: 25 } }));
    expect(out).toEqual({ status: 'shared', fileName: 'Test-rows-2026-12-23-0930.csv', rows: 60, capped: false });
    const text = port.cache.get('file:///cache/export/Test-rows-2026-12-23-0930.csv')!;
    expect(text.startsWith(`${BOM}id,name\r\n1,row 1\r\n`)).toBe(true);
    expect(text.endsWith('60,row 60\r\n')).toBe(true);
    expect(text.split('\r\n')).toHaveLength(62);
    expect(port.shared).toEqual([{ uri: 'file:///cache/export/Test-rows-2026-12-23-0930.csv', kind: 'csv', title: 'Export' }]);
    expect(port.calls.some((c) => c.startsWith('drop'))).toBe(false);
    expect(progress.map((p) => `${p.step} ${p.done}/${p.total}`)).toEqual(['reading 0/60', 'reading 25/60', 'reading 50/60', 'reading 60/60', 'saving 0/1']);
    // CSV never reads pictures.
    expect(port.calls.some((c) => c.startsWith('read'))).toBe(false);
  });

  it('no share sheet on this device → not_shared', async () => {
    port.canShare = false;
    await expect(runExport(source(rowsOf(1)), deps, port, opts())).resolves.toEqual({ status: 'not_shared' });
  });

  it('the share sheet throwing → failed, and the file is removed', async () => {
    port.failShare = true;
    await expect(runExport(source(rowsOf(1)), deps, port, opts())).rejects.toMatchObject({ code: 'failed' });
    expect(port.cache.size).toBe(0);    deps.files.free = 0;
    await expect(runExport(source(rowsOf(1)), deps, port, opts())).rejects.toMatchObject({ code: 'no_space' });
  });

  it('writing fails with room left → failed; on a full phone → no_space', async () => {
    port.failWrite = true;
    await expect(runExport(source(rowsOf(1)), deps, port, opts())).rejects.toMatchObject({ code: 'failed' });
    deps.files.free = 1_000;
    await expect(runExport(source(rowsOf(1)), deps, port, opts())).rejects.toMatchObject({ code: 'no_space' });
    // freeBytes itself failing counts as "not full".
    deps.files.freeBytes = () => {
      throw new Error('statfs');
    };
    await expect(runExport(source(rowsOf(1)), deps, port, opts())).rejects.toMatchObject({ code: 'failed' });
  });

  it('a source that throws → failed, kept as the cause', async () => {
    const bad = { ...source(rowsOf(1)), rows: () => { throw new Error('db closed'); } };
    const e = (await runExport(bad, deps, port, opts()).catch((x: unknown) => x)) as ExportError;
    expect(e).toBeInstanceOf(ExportError);
    expect(e.code).toBe('failed');
    expect(e.name).toBe('ExportError');
    expect((e.cause as Error).message).toBe('db closed');
  });

  it('Cancel between chunks → cancelled, nothing written', async () => {
    let n = 0;
    const out = await runExport(source(rowsOf(100)), deps, port, opts({ cancelled: () => ++n > 2, limits: { chunk: 10 } }));
    expect(out).toEqual({ status: 'cancelled' });
    expect(port.calls.filter((c) => c.startsWith('write'))).toEqual([]);
  });

  it('Cancel after the last chunk, before writing → cancelled', async () => {
    let n = 0;
    // 1 chunk check + the check after the loop.
    const out = await runExport(source(rowsOf(5)), deps, port, opts({ cancelled: () => ++n >= 2 }));
    expect(out).toEqual({ status: 'cancelled' });
    expect(port.calls.filter((c) => c.startsWith('write'))).toEqual([]);
  });

  it('Cancel while the file was being written → cancelled, the file removed', async () => {
    let cancel = false;
    const write = port.writeText;
    port.writeText = async (name, text) => {
      cancel = true;
      return write(name, text);
    };
    const out = await runExport(source(rowsOf(3)), deps, port, opts({ cancelled: () => cancel }));
    port.writeText = write;
    expect(out).toEqual({ status: 'cancelled' });
    expect(port.cache.size).toBe(0);
    expect(port.calls).toContain('drop file:///cache/export/Test-rows-2026-12-23-0930.csv');
  });
});

describe('runExport — folder', () => {
  it('saved under the name the folder gave; the cache copy removed', async () => {
    port.folderAnswer = 'Test-rows-2026-12-23-0930 (2).csv';
    await expect(runExport(source(rowsOf(2)), deps, port, opts({ target: 'folder' }))).resolves.toEqual({
      status: 'saved',
      fileName: 'Test-rows-2026-12-23-0930 (2).csv',
      rows: 2,
      capped: false,
    });
    expect(port.cache.size).toBe(0);
  });

  it('folder picker cancelled → cancelled, the cache copy removed', async () => {
    port.folderAnswer = null;
    await expect(runExport(source(rowsOf(2)), deps, port, opts({ target: 'folder' }))).resolves.toEqual({ status: 'cancelled' });
    expect(port.cache.size).toBe(0);
  });

  it('the folder refusing the copy → failed, the cache copy removed', async () => {
    port.failFolder = true;
    await expect(runExport(source(rowsOf(2)), deps, port, opts({ target: 'folder' }))).rejects.toMatchObject({ code: 'failed' });
    expect(port.cache.size).toBe(0);
  });
});

describe('runExport — PDF', () => {
  const pdf = (o: Partial<ExportOptions> = {}) => opts({ kind: 'pdf', ...o });

  it('prints one page set on the chosen paper, kept under the app + date name, shared', async () => {
    const progress: string[] = [];
    const out = await runExport(source(rowsOf(3)), deps, port, pdf({ paper: 'letter', onProgress: (p) => progress.push(p.step) }));
    expect(out).toEqual({ status: 'shared', fileName: 'Test-rows-2026-12-23-0930.pdf', rows: 3, capped: false });
    expect(port.printed).toHaveLength(1);
    const doc = port.printed[0]!;
    expect(doc.paper).toBe('letter');
    expect(doc.html).toContain('<h1>Rows</h1><p class="sub">3 rows</p><div class="r">row 1</div><div class="r">row 2</div><div class="r">row 3</div>');
    expect(doc.html).not.toContain('class="notice"');
    expect(port.shared[0]).toEqual({ uri: 'file:///cache/export/Test-rows-2026-12-23-0930.pdf', kind: 'pdf', title: 'Export' });
    expect([...port.cache.keys()]).toEqual(['file:///cache/export/Test-rows-2026-12-23-0930.pdf']);
    expect(progress).toEqual(['reading', 'reading', 'printing', 'saving']);
  });

  it('more rows than a PDF holds → the first ones, a notice, capped (A006 B-76)', async () => {
    const out = await runExport(source(rowsOf(7)), deps, port, pdf({ limits: { pdfRows: 5 } }));
    expect(out).toMatchObject({ status: 'shared', rows: 5, capped: true });
    expect(port.printed[0]!.html).toContain('<p class="sub">7 rows</p><p class="notice">first 5 of 7</p>');
    expect(port.printed[0]!.html).not.toContain('row 6');
  });

  it('pictures: thumbnails embedded within the count and byte budget; the rest said to be left out', async () => {
    const big = new Uint8Array(LIMITS.onePicture + 1);
    deps.files.files.set('p/1.jpg', new Uint8Array(100));
    deps.files.files.set('p/2.png', new Uint8Array(100));
    deps.files.files.set('p/3.jpg', big);
    deps.files.files.set('p/4.jpg', new Uint8Array(100));
    deps.files.files.set('p/5.jpg', new Uint8Array(100));
    port.unreadable.add('p/5.jpg');
    const pics = ['p/1.jpg', 'p/2.png', 'p/3.jpg', 'p/gone.jpg', undefined, 'p/5.jpg', 'p/4.jpg'];
    await runExport(source(rowsOf(7, (i) => pics[i])), deps, port, pdf({ limits: { pictures: 2 } }));
    const doc = port.printed[0]!.html;
    expect(doc).toContain(`<img src="data:image/jpeg;base64,${b64('p/1.jpg')}" alt="pic 1">row 1</div>`);
    expect(doc).toContain(`<img src="data:image/png;base64,${b64('p/2.png')}" alt="pic 2">row 2</div>`);
    expect(doc).toContain('>row 3 [left out]</div>'); // too big for a thumbnail
    expect(doc).toContain('>row 4</div>'); // file gone: nothing said
    expect(doc).toContain('>row 5</div>'); // no picture
    expect(doc).toContain('>row 6 [left out]</div>'); // count used up (unread)
    expect(doc).toContain('>row 7 [left out]</div>'); // count used up
    expect(port.calls.filter((c) => c.startsWith('read'))).toEqual(['read p/1.jpg', 'read p/2.png']);
  });

  it('byte budget: a picture that would go over it is left out; one the port cannot read too', async () => {
    deps.files.files.set('a.jpg', new Uint8Array(60));
    deps.files.files.set('b.jpg', new Uint8Array(60));
    deps.files.files.set('c.jpg', new Uint8Array(10));
    port.unreadable.add('c.jpg');
    await runExport(source(rowsOf(3, (i) => ['a.jpg', 'b.jpg', 'c.jpg'][i])), deps, port, pdf({ limits: { pictureBytes: 100 } }));
    const doc = port.printed[0]!.html;
    expect(doc).toContain('alt="pic 1">row 1</div>');
    expect(doc).toContain('>row 2 [left out]</div>');
    expect(doc).toContain('>row 3 [left out]</div>');
  });

  it('a source without pictures and without alt text', async () => {
    deps.files.files.set('a.jpg', new Uint8Array(60));
    const noAlt = { ...source(rowsOf(1, () => 'a.jpg')), pictureAlt: undefined };
    await runExport(noAlt, deps, port, pdf());
    expect(port.printed[0]!.html).toContain('alt="">row 1');
    await runExport(source(rowsOf(1, () => 'a.jpg'), false), deps, port, pdf());
    expect(port.printed[1]!.html).toContain('<div class="r">row 1</div>');
  });

  it('printing longer than printMs → too_slow; the late file is removed when it comes', async () => {
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    const run = runExport(source(rowsOf(1)), deps, port, pdf({ limits: { printMs: 20 } }));
    await expect(run).rejects.toMatchObject({ code: 'too_slow' });
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(port.calls.filter((c) => c.startsWith('drop file:///cache/Print/'))).toHaveLength(1);
    expect(port.cache.size).toBe(0);
  });

  it('printing that fails late (after too_slow) changes nothing', async () => {
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    port.failPrint = true;
    const run = runExport(source(rowsOf(1)), deps, port, pdf({ limits: { printMs: 20 } }));
    await expect(run).rejects.toMatchObject({ code: 'too_slow' });
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(port.cache.size).toBe(0);
  });

  it('printing fails → failed (no_space on a full phone)', async () => {
    port.failPrint = true;
    await expect(runExport(source(rowsOf(1)), deps, port, pdf())).rejects.toMatchObject({ code: 'failed' });
    deps.files.free = 0;
    await expect(runExport(source(rowsOf(1)), deps, port, pdf())).rejects.toMatchObject({ code: 'no_space' });
  });

  it('Cancel while printing → cancelled, the printed file removed, nothing shared', async () => {
    let cancel = false;
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    const run = runExport(source(rowsOf(1)), deps, port, pdf({ cancelled: () => cancel }));
    await new Promise((r) => setTimeout(r, 10));
    cancel = true;
    release();
    await expect(run).resolves.toEqual({ status: 'cancelled' });
    expect(port.cache.size).toBe(0);
    expect(port.shared).toEqual([]);
  });

  it('an earlier export is cleared first', async () => {
    port.cache.set('file:///cache/export/old.pdf', 'old');
    await runExport(source(rowsOf(1)), deps, port, pdf());
    expect(port.cache.has('file:///cache/export/old.pdf')).toBe(false);
  });
});

it('EXPORT_TYPES: the share sheet types', () => {
  expect(EXPORT_TYPES.pdf).toEqual({ mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  expect(EXPORT_TYPES.csv).toEqual({ mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
});
