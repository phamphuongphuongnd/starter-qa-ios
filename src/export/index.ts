/**
 * PDF / CSV export, the phone's instance (screens import this; Jest mocks ./native). README.md: how to export the app's own
 * rows.
 */
import { appDeps } from '@/db/app';

import { expoExportPort } from './native';
import { notesSource } from './notesSource';
import { paperFor, type Paper } from './pdf';
import { runExport, type ExportOptions, type ExportResult } from './service';

export { ExportError, LIMITS, type ExportKind, type ExportProgress, type ExportResult, type ExportTarget } from './service';
export { PAPERS, type Paper } from './pdf';

/** A4, or Letter in the US, Canada, Mexico, the Philippines and a few more. */
export const defaultPaper = (): Paper => paperFor(appDeps.region());

/** STARTER demo: every note → PDF / CSV → share sheet or a folder. */
export const exportNotes = (opts: ExportOptions): Promise<ExportResult> => runExport(notesSource(appDeps), appDeps, expoExportPort, opts);
