/** S-25 Export notes: real screen, real export service and notes on an in-memory database, a fake phone port. */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../testing/mocks').windowDimensions());
jest.mock('expo-router', () => require('../testing/mocks').expoRouter());
jest.mock('react-native-safe-area-context', () => require('../testing/mocks').safeArea());
jest.mock('react-native-screens', () => require('../testing/mocks').screens());
jest.mock('react-native-gesture-handler', () => require('../testing/mocks').gestures());
jest.mock('expo-haptics', () => require('../testing/mocks').haptics());
jest.mock('expo-sqlite', () => require('../testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('../testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('../testing/mocks').crypto());
jest.mock('expo-localization', () => require('../testing/mocks').localization());
const mockAwake = { on: 0, fail: false };
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async () => {
    if (mockAwake.fail) throw new Error('no wake lock');
    mockAwake.on++;
  },
  deactivateKeepAwake: async () => {
    if (mockAwake.fail) throw new Error('no wake lock');
    mockAwake.on--;
  },
}));
jest.mock('../afterModal', () => ({ modalGone: async () => {} }));
jest.mock('@/export/native', () => ({ EXPORT_DIR: 'export', expoExportPort: require('@/export/testing/fakePort').makeFakeExportPort() }));

/* eslint-disable import/first -- after the mocks */
import { appDeps } from '@/db/app';
import { deleteAllRows } from '@/db/repos/data';
import { insertNote } from '@/db/repos/notes';
import { updateSettings } from '@/db/repos/settings';
import type { FakeFiles } from '@/db/services/testing/fakes';
import { ExportError, LIMITS } from '@/export';
import type { FakeExportPort } from '@/export/testing/fakePort';
import { routes } from '@/routes';
import { act } from 'react';

import { ExportScreen, exportErrorText, progressText, progressValue } from '../ExportScreen';
import { SettingsScreen } from '../SettingsScreen';
import { allByLabel, allById, byId, byLabel, doubleTap, LOOKS, render, settle, silentButtons, tap, tapLink, texts, unmount, written } from '../testing/harness';
import { nav } from '../testing/mocks';
/* eslint-enable import/first */

const port = (require('@/export/native') as { expoExportPort: FakeExportPort }).expoExportPort;
const files = appDeps.files as FakeFiles;
const AT = '2026-12-14T09:00:00.000Z';
const addNotes = (n: number) => {
  for (let i = 0; i < n; i++) insertNote(appDeps.db, { title: `Note ${i + 1}`, body: '', amountCents: null, date: '2026-12-14', photoPath: null, createdAt: AT, updatedAt: AT });
};
const selected = (n: { props: { accessibilityState?: { selected?: boolean } } }) => n.props.accessibilityState?.selected;

beforeEach(() => {
  deleteAllRows(appDeps.db);
  updateSettings(appDeps.db, { onboarded: true });
  files.files.clear();
  files.free = 10_000_000_000;
  nav.reset();
  port.reset();
  mockAwake.on = 0;
  mockAwake.fail = false;
});
afterEach(unmount);

describe('Settings row', () => {
  it('"Export notes" opens the export screen', async () => {
    const c = await render(<SettingsScreen />);
    await tapLink(byId(c, 'row-export'));
    expect(nav.push).toHaveBeenCalledWith(routes.exportNotes());
  });
});

describe('Export notes', () => {
  it('no notes: says so, no buttons, nothing made', async () => {
    const c = await render(<ExportScreen />);
    expect(texts(c)).toEqual(expect.arrayContaining(['No notes to export', 'Add a note first, then come back here.']));
    expect(allById(c, 'export-share')).toHaveLength(0);
    expect(port.calls).toEqual([]);
  });

  it('count, PDF chosen, paper from the region (VN → A4); CSV hides the paper size', async () => {
    addNotes(2);
    const c = await render(<ExportScreen />);
    expect(byId(c, 'export-count').props.children ?? texts(byId(c, 'export-count'))).toBeTruthy();
    expect(texts(c)).toContain('2 notes');
    expect(selected(byId(c, 'kind-pdf'))).toBe(true);
    expect(selected(byLabel(c, 'A4'))).toBe(true);
    await tap(byId(c, 'kind-csv'));
    expect(selected(byId(c, 'kind-csv'))).toBe(true);
    expect(allByLabel(c, 'A4')).toHaveLength(0);
  });

  it('PDF → Letter → Share: printed on Letter, shared, the phone kept awake only meanwhile', async () => {
    addNotes(3);
    const c = await render(<ExportScreen />);
    await tap(byLabel(c, 'Letter'));
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c)).toContain('Making the PDF…');
    expect(byId(c, 'export-share').props.accessibilityState?.disabled).toBe(true);
    expect(mockAwake.on).toBe(1);
    // Back waits while exporting.
    await act(async () => nav.leave());
    await settle();
    expect(nav.left).toBe(0);
    expect(texts(c)).toContain('Exporting. Wait for it to finish, or tap Cancel.');
    // A second tap does nothing.
    await tap(byId(c, 'export-folder'));
    release();
    await settle();
    expect(port.printed.map((p) => p.paper)).toEqual(['letter']);
    expect(port.shared).toHaveLength(1);
    expect(port.shared[0]!.title).toBe('Export notes');
    expect(allById(c, 'export-progress')).toHaveLength(0);
    expect(mockAwake.on).toBe(0);
    nav.leave();
    expect(nav.left).toBe(1);
  });

  it('share sheet open: "Almost done…", no Cancel (nothing left to stop)', async () => {
    addNotes(1);
    const c = await render(<ExportScreen />);
    let close!: () => void;
    port.holdShare = new Promise<void>((r) => (close = r));
    await tap(byId(c, 'kind-csv'));
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c)).toContain('Almost done…');
    expect(allById(c, 'export-cancel')).toHaveLength(0);
    close();
    await settle();
    expect(allById(c, 'export-progress')).toHaveLength(0);
  });

  it('a double tap makes one file', async () => {
    addNotes(1);
    const c = await render(<ExportScreen />);
    await doubleTap(byId(c, 'export-share'));
    await settle();
    expect(port.printed).toHaveLength(1);
    expect(port.shared).toHaveLength(1);
  });

  it('CSV → Save to a folder: says the name it was saved as', async () => {
    addNotes(1);
    port.folderAnswer = 'Starter-notes-x (2).csv';
    const c = await render(<ExportScreen />);
    await tap(byId(c, 'kind-csv'));
    await tap(byId(c, 'export-folder'));
    await settle();
    expect(texts(c)).toContain('Saved as Starter-notes-x (2).csv');
    expect(port.calls.some((c2) => c2.startsWith('write Starter-notes-'))).toBe(true);
  });

  it('folder picker cancelled or share sheet closed: nothing said', async () => {
    addNotes(1);
    port.folderAnswer = null;
    const c = await render(<ExportScreen />);
    await tap(byId(c, 'export-folder'));
    await settle();
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c).filter((s) => /Saved|Couldn't|isn't/.test(s))).toEqual([]);
  });

  it('Cancel while making the file: stops, nothing shared; Cancel greys out once tapped', async () => {
    addNotes(2);
    const c = await render(<ExportScreen />);
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    await tap(byId(c, 'export-share'));
    await settle();
    await tap(byId(c, 'export-cancel'));
    expect(byId(c, 'export-cancel').props.accessibilityState?.disabled).toBe(true);
    release();
    await settle();
    expect(port.shared).toEqual([]);
    expect(allById(c, 'export-progress')).toHaveLength(0);
    expect(byId(c, 'export-share').props.accessibilityState?.disabled).toBe(false);
  });

  it('no share sheet → a dialog that points to the folder', async () => {
    addNotes(1);
    port.canShare = false;
    const c = await render(<ExportScreen />);
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c)).toContain("Sharing isn't available on this phone. Use Save to a folder.");
    await tap(byLabel(c, 'OK'));
    expect(texts(c)).not.toContain("Sharing isn't available on this phone. Use Save to a folder.");
  });

  it('errors: a full phone, a failure; the dialog closes', async () => {
    addNotes(1);
    port.failPrint = true;
    files.free = 0;
    const c = await render(<ExportScreen />);
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c)).toEqual(expect.arrayContaining(["Couldn't export", 'Your phone is full. Free up some space, then try again.']));
    await tap(byLabel(c, 'OK'));
    expect(texts(c)).not.toContain("Couldn't export");
    files.free = 10_000_000_000;
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c)).toContain('Something went wrong. Try again.');
  });

  it('notes deleted elsewhere in the meantime → "no notes", no file', async () => {
    addNotes(1);
    const c = await render(<ExportScreen />);
    deleteAllRows(appDeps.db); // no change event yet: the screen still shows 1 note
    await tap(byId(c, 'export-share'));
    await settle();
    expect(texts(c)).toContain('There are no notes to export.');
    await written(['notes']);
    expect(texts(c)).toContain('No notes to export');
  });

  it('more notes than a PDF holds: says so under the paper size (PDF only)', async () => {
    const max = LIMITS.pdfRows;
    LIMITS.pdfRows = 2;
    try {
      addNotes(3);
      const c = await render(<ExportScreen />);
      expect(texts(c)).toContain('A PDF holds up to 2 notes. Choose CSV to export all 3.');
      await tap(byId(c, 'kind-csv'));
      expect(texts(c).some((s) => s.startsWith('A PDF holds'))).toBe(false);
    } finally {
      LIMITS.pdfRows = max;
    }
  });

  it('format and paper do not change while exporting; a failing wake lock changes nothing', async () => {
    addNotes(1);
    mockAwake.fail = true;
    const c = await render(<ExportScreen />);
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    await tap(byId(c, 'export-share'));
    await settle();
    await tap(byId(c, 'kind-csv'));
    await tap(byLabel(c, 'Letter'));
    expect(selected(byId(c, 'kind-pdf'))).toBe(true);
    expect(selected(byLabel(c, 'A4'))).toBe(true);
    release();
    await settle();
    expect(port.printed.map((p) => p.paper)).toEqual(['a4']);
  });

  it('leaving the screen mid-export: the PDF is thrown away, nothing shared', async () => {
    addNotes(3);
    const c = await render(<ExportScreen />);
    let release!: () => void;
    port.holdPrint = new Promise<void>((r) => (release = r));
    await tap(byId(c, 'export-share'));
    await settle();
    await unmount();
    release();
    await settle();
    expect(port.shared).toEqual([]);
    expect(port.cache.size).toBe(0);
  });

  it.each(LOOKS)('$scheme $width dp × $fontScale: renders, every button has a name', async (look) => {
    addNotes(3);
    const c = await render(<ExportScreen />, look);
    expect(texts(c).length).toBeGreaterThan(5);
    expect(silentButtons(c)).toHaveLength(0);
    expect(allByLabel(c, /undefined|export:/)).toHaveLength(0);
  });
});

describe('progress and error words', () => {
  it('progressText / progressValue for every step', () => {
    expect(progressText({ step: 'reading', done: 1250, total: 2000 })).toBe('Preparing 1,250 of 2,000 notes…');
    expect(progressText({ step: 'printing', done: 0, total: 1 })).toBe('Making the PDF…');
    expect(progressText({ step: 'saving', done: 0, total: 1 })).toBe('Almost done…');
    expect(progressValue({ step: 'reading', done: 50, total: 100 })).toBeCloseTo(0.4);
    expect(progressValue({ step: 'reading', done: 0, total: 0 })).toBe(0);
    expect(progressValue({ step: 'printing', done: 0, total: 1 })).toBe(0.85);
    expect(progressValue({ step: 'saving', done: 0, total: 1 })).toBe(1);
  });

  it('exportErrorText for every code, anything else = failed', () => {
    expect(exportErrorText(new ExportError('too_slow'))).toBe('Making the PDF took too long. Try again, or choose CSV.');
    expect(exportErrorText(new ExportError('no_space'))).toBe('Your phone is full. Free up some space, then try again.');
    expect(exportErrorText(new ExportError('failed'))).toBe('Something went wrong. Try again.');
    expect(exportErrorText(new Error('x'))).toBe('Something went wrong. Try again.');
  });
});
