/** Jest stand-in for the phone's ExportPort (./native.ts): files in a Map, every call recorded. */
import type { ExportKind, ExportPort } from '../service';
import type { Paper } from '../pdf';

export interface FakeExportPort extends ExportPort {
  /** uri → content (text, or the HTML that was printed). */
  cache: Map<string, string>;
  calls: string[];
  printed: { html: string; paper: Paper }[];
  shared: { uri: string; kind: ExportKind; title: string }[];
  /** What the next calls do. */
  canShare: boolean;
  /** Folder picker answer: a name, null = cancelled; '' = the picked name. */
  folderAnswer: string | null;
  failWrite: boolean;
  failPrint: boolean;
  failShare: boolean;
  failFolder: boolean;
  /** Holds printing back until resolved. */
  holdPrint: Promise<void> | null;
  /** Keeps the share sheet open until resolved. */
  holdShare: Promise<void> | null;
  /** Pictures the port can't read. */
  unreadable: Set<string>;
  reset(): void;
}

/** What the fake reads for a picture: the path itself in base64. */
export const b64 = (path: string) => Buffer.from(path).toString('base64');

export function makeFakeExportPort(): FakeExportPort {
  let n = 0;
  const port: FakeExportPort = {
    cache: new Map(),
    calls: [],
    printed: [],
    shared: [],
    canShare: true,
    folderAnswer: '',
    failWrite: false,
    failPrint: false,
    failShare: false,
    failFolder: false,
    holdPrint: null,
    holdShare: null,
    unreadable: new Set(),
    reset() {
      Object.assign(port, { canShare: true, folderAnswer: '', failWrite: false, failPrint: false, failShare: false, failFolder: false, holdPrint: null, holdShare: null });
      port.cache.clear();
      port.unreadable.clear();
      port.calls.length = 0;
      port.printed.length = 0;
      port.shared.length = 0;
    },
    clear() {
      port.calls.push('clear');
      for (const k of [...port.cache.keys()]) if (k.startsWith('file:///cache/export/')) port.cache.delete(k);
    },
    async writeText(fileName, text) {
      port.calls.push(`write ${fileName}`);
      if (port.failWrite) throw new Error('disk full');
      const uri = `file:///cache/export/${fileName}`;
      port.cache.set(uri, text);
      return uri;
    },
    async readBase64(path) {
      port.calls.push(`read ${path}`);
      return port.unreadable.has(path) ? null : b64(path);
    },
    async print(html, paper) {
      port.calls.push(`print ${paper}`);
      if (port.holdPrint) await port.holdPrint;
      if (port.failPrint) throw new Error('webview died');
      port.printed.push({ html, paper });
      const uri = `file:///cache/Print/${++n}.pdf`;
      port.cache.set(uri, html);
      return uri;
    },
    async keep(tempUri, fileName) {
      port.calls.push(`keep ${fileName}`);
      const uri = `file:///cache/export/${fileName}`;
      port.cache.set(uri, port.cache.get(tempUri)!);
      port.cache.delete(tempUri);
      return uri;
    },
    drop(uri) {
      port.calls.push(`drop ${uri}`);
      port.cache.delete(uri);
    },
    async share(uri, kind, title) {
      port.calls.push(`share ${uri}`);
      if (port.holdShare) await port.holdShare;
      if (port.failShare) throw new Error('share failed');
      if (!port.canShare) return false;
      port.shared.push({ uri, kind, title });
      return true;
    },
    async saveToFolder(uri, fileName) {
      port.calls.push(`folder ${fileName}`);
      if (port.failFolder) throw new Error('provider full');
      if (port.folderAnswer === null) return null;
      return port.folderAnswer || fileName;
    },
    pause: () => new Promise<void>((r) => setTimeout(r, 0)),
  };
  return port;
}
