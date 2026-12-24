/**
 * The phone's ExportPort: expo-print (HTML → PDF in the cache), expo-file-system 58 (every write / move awaited), the
 * backup block's share sheet (src/backup/shareNative.ts: iPad anchored, no "….pdf.pdf" on iOS) and folder copy
 * (src/backup/native.ts `copyToPickedFolder`). Jest never loads this file. Never logs HTML or file contents.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';

import { copyToPickedFolder } from '@/backup/native';
import { shareFile } from '@/backup/shareNative';

import { MARGIN, PAPER_SIZE } from './pdf';
import { EXPORT_TYPES, type ExportPort } from './service';

/** cache/export: the last export only (emptied at the start of each one and by "Delete all"). */
export const EXPORT_DIR = 'export';

function folder(): Directory {
  const d = new Directory(Paths.cache, EXPORT_DIR);
  d.create({ idempotent: true, intermediates: true });
  return d;
}

export const expoExportPort: ExportPort = {
  clear() {
    try {
      const d = new Directory(Paths.cache, EXPORT_DIR);
      if (d.exists) d.delete();
    } catch {
      // Cache only: the next export or the OS cleans it.
    }
  },
  async writeText(fileName, text) {
    const f = new File(folder(), fileName);
    if (f.exists) f.delete();
    f.create();
    await f.write(text);
    return f.uri;
  },
  async readBase64(path) {
    try {
      return await new File(Paths.document, path).base64();
    } catch {
      return null;
    }
  },
  async print(html, paper) {
    const { uri } = await Print.printToFileAsync({ html, ...PAPER_SIZE[paper], margins: MARGIN });
    return uri;
  },
  async keep(tempUri, fileName) {
    const target = new File(folder(), fileName);
    await new File(tempUri).move(target, { overwrite: true });
    return target.uri;
  },
  drop(uri) {
    try {
      const f = new File(uri);
      if (f.exists) f.delete();
    } catch {
      // Cache only.
    }
  },
  share: (uri, kind, dialogTitle) => shareFile(uri, { ...EXPORT_TYPES[kind], dialogTitle }),
  saveToFolder: (uri, fileName, kind) => copyToPickedFolder(uri, fileName, EXPORT_TYPES[kind].mimeType),
  pause: () => new Promise<void>((r) => setTimeout(r, 0)),
};
