/** @jest-environment node */
/** The demo source on a real (in-memory) database, run through the export service with a fake port. */
import { insertNote } from '@/db/repos/notes';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';

import { BOM } from '../csv';
import { csvDateTime } from '../format';
import { centsText, NOTES_EXPORT_BASE, notesSource } from '../notesSource';
import { runExport } from '../service';
import { b64, makeFakeExportPort } from '../testing/fakePort';

const AT = '2026-12-15T02:30:00.000Z';
const port = makeFakeExportPort();
let deps: TestDeps;

const add = (row: Partial<Parameters<typeof insertNote>[1]> = {}) =>
  insertNote(deps.db, { title: 'Title', body: '', amountCents: null, date: '2026-12-15', photoPath: null, createdAt: AT, updatedAt: AT, ...row });

beforeEach(() => {
  port.reset();
  deps = makeTestDeps({ now: '2026-12-23T09:30:00' });
});

it('centsText: a plain number for spreadsheets', () => {
  expect(centsText(0)).toBe('0.00');
  expect(centsText(5)).toBe('0.05');
  expect(centsText(123456)).toBe('1234.56');
  expect(centsText(-1250)).toBe('-12.50');
  expect(centsText(99.6)).toBe('1.00');
});

it('CSV: header, every note newest first, Vietnamese / emoji / commas / line breaks / formulas safe, local times', async () => {
  add({ title: 'Older', date: '2026-12-01' });
  add({ title: 'Chợ Bến Thành, "đi chợ" 🛒', body: 'Dòng 1\nDòng 2', amountCents: -1250, date: '2026-12-20', photoPath: 'photos/n-1.jpg', remindAt: '2026-12-24T08:05' });
  add({ title: '=HYPERLINK("http://x")', date: '2026-12-10' });
  const out = await runExport(notesSource(deps), deps, port, { kind: 'csv', target: 'share', paper: 'a4', dialogTitle: 'Export' });
  expect(out).toEqual({ status: 'shared', fileName: `${NOTES_EXPORT_BASE}-2026-12-23-0930.csv`, rows: 3, capped: false });
  const local = csvDateTime(new Date(AT));
  expect(port.cache.get(`file:///cache/export/${NOTES_EXPORT_BASE}-2026-12-23-0930.csv`)).toBe(
    BOM +
      'Date,Title,Note,Amount,Photo,Reminder,Created,Updated\r\n' +
      `2026-12-20,"Chợ Bến Thành, ""đi chợ"" 🛒","Dòng 1\nDòng 2",-12.50,yes,2026-12-24 08:05,${local},${local}\r\n` +
      `2026-12-10,"'=HYPERLINK(""http://x"")",,,no,,${local},${local}\r\n` +
      `2026-12-01,Older,,,no,,${local},${local}\r\n`,
  );
});

it('PDF: title, count + export time, each note with date, amount, body, reminder; thumbnail embedded', async () => {
  deps.files.files.set('photos/n-1.jpg', new Uint8Array(3_000));
  deps.files.files.set('photos/n-1.thumb.jpg', new Uint8Array(300));
  add({ title: 'With <photo>', body: 'a\nb', amountCents: 123456, date: '2026-12-20', photoPath: 'photos/n-1.jpg', remindAt: '2026-12-24T18:05' });
  add({ title: 'Plain', date: '2026-12-01' });
  await runExport(notesSource(deps), deps, port, { kind: 'pdf', target: 'share', paper: 'a4', dialogTitle: 'Export' });
  const doc = port.printed[0]!.html;
  expect(doc).toContain('<h1>Notes</h1><p class="sub">2 notes · exported Dec 23, 2026, 9:30 AM</p>');
  expect(doc).toContain(
    `<article class="item"><img src="data:image/jpeg;base64,${b64('photos/n-1.thumb.jpg')}" alt="Photo of the note"><div class="meta">Dec 20, 2026 · <span class="amount">$1,234.56</span></div><div class="title">With &lt;photo&gt;</div><div class="body">a<br>b</div><div class="meta">Reminder: Dec 24, 2026, 6:05 PM</div></article>`,
  );
  expect(doc).toContain('<article class="item"><div class="meta">Dec 1, 2026</div><div class="title">Plain</div></article>');
});

it('PDF: no thumbnail → the photo itself when small; a big one is said to be left out', async () => {
  deps.files.files.set('photos/small.jpg', new Uint8Array(1_000));
  deps.files.files.set('photos/big.jpg', new Uint8Array(5_000_000));
  add({ title: 'Small', photoPath: 'photos/small.jpg', date: '2026-12-02' });
  add({ title: 'Big', photoPath: 'photos/big.jpg', date: '2026-12-01' });
  await runExport(notesSource(deps), deps, port, { kind: 'pdf', target: 'share', paper: 'letter', dialogTitle: 'Export' });
  const doc = port.printed[0]!.html;
  expect(doc).toContain(`base64,${b64('photos/small.jpg')}`);
  expect(doc).toContain('<div class="title">Big</div><div class="muted">Photo not included in this PDF</div>');
});

it('PDF: one note → singular; more than a PDF holds → the newest ones and a notice with commas', async () => {
  add({ title: 'Only' });
  await runExport(notesSource(deps), deps, port, { kind: 'pdf', target: 'share', paper: 'a4', dialogTitle: 'Export' });
  expect(port.printed[0]!.html).toContain('<p class="sub">1 note · exported');
  for (let i = 0; i < 4; i++) add({ title: `N${i}`, date: `2026-12-1${i}` });
  const out = await runExport(notesSource(deps), deps, port, { kind: 'pdf', target: 'share', paper: 'a4', dialogTitle: 'Export', limits: { pdfRows: 2 } });
  expect(out).toMatchObject({ rows: 2, capped: true });
  expect(port.printed[1]!.html).toContain('<p class="notice">This PDF has the newest 2 of 5 notes. The CSV export has them all.</p>');
  expect(port.printed[1]!.html).toContain('N3');
  expect(port.printed[1]!.html).not.toContain('N0');
});

it('no notes → empty', async () => {
  await expect(runExport(notesSource(deps), deps, port, { kind: 'pdf', target: 'share', paper: 'a4', dialogTitle: 'Export' })).resolves.toEqual({ status: 'empty' });
});
