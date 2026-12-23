/** @jest-environment node */
import { folderLabel, readableFolderLabel } from '../folderLabel';

/**
 * The weekly backup folder's name on the backup screen (from A010 folderName.test.ts, B-76 + B-102): a raw SAF document
 * id or a Google Drive id is never shown. Every branch of src/backup/folderLabel.ts runs both ways.
 */
const SAF = 'content://com.android.externalstorage.documents/tree/';
const DRIVE = 'content://com.google.android.apps.docs.storage/tree/acc%3D6%3Bdoc%3Dencoded%3DZEWjKw-Yc2Tl';

describe('folderLabel', () => {
  it("B-102: the provider's display name wins, trimmed; a blank one is ignored", () => {
    expect(folderLabel(DRIVE, 'acc=6;doc=encoded=ZEWjKw-Yc2Tl', 'StarterQA')).toBe('StarterQA');
    expect(folderLabel(DRIVE, null, '  My backups  ')).toBe('My backups');
    expect(folderLabel(`${SAF}primary%3ADocuments`, 'primary:Documents', '   ')).toBe('Documents');
    expect(folderLabel(`${SAF}primary%3ADocuments`, 'primary:Documents', null)).toBe('Documents');
  });

  it('B-76: a SAF document id as the name → the folder itself, not "primary:Documents"', () => {
    expect(folderLabel(`${SAF}primary%3ADocuments`, 'primary:Documents')).toBe('Documents');
    expect(folderLabel(`${SAF}primary%3ADocuments%2FStarter`, 'primary:Documents/Starter')).toBe('Starter');
    expect(folderLabel(`${SAF}primary%3ADocuments%2FStarter%2F`, 'primary:Documents/Starter/')).toBe('Starter');
  });

  it('volume root: "primary:" → Internal storage; an SD card root → its volume id', () => {
    expect(folderLabel(`${SAF}primary%3A`, 'primary:')).toBe('Internal storage');
    expect(folderLabel(`${SAF}PRIMARY%3A`, 'PRIMARY:')).toBe('Internal storage');
    expect(folderLabel(`${SAF}1A2B-3C4D%3A`, '1A2B-3C4D:')).toBe('1A2B-3C4D');
  });

  it('a plain readable name stays (Drive with a real name, iOS)', () => {
    expect(folderLabel(DRIVE, 'Starter')).toBe('Starter');
    expect(folderLabel('file:///private/var/mobile/Starter/', 'Starter')).toBe('Starter');
  });

  it('no usable name → read from the tree uri', () => {
    expect(folderLabel(`${SAF}primary%3ADocuments`, null)).toBe('Documents');
    expect(folderLabel(`${SAF}1A2B-3C4D%3ABackups`, undefined)).toBe('Backups');
    // A raw name is skipped, the tree still gives the folder.
    expect(folderLabel(`${SAF}primary%3ADocuments`, 'a%20b')).toBe('Documents');
    // A tree with a /document/ part: only the tree id counts.
    expect(folderLabel(`${SAF}primary%3ADocuments/document/primary%3ADocuments%2Fx`, null)).toBe('Documents');
  });

  it('no tree → the last part of the uri when readable', () => {
    expect(folderLabel('file:///private/var/mobile/Containers/Shared/Starter/', null)).toBe('Starter');
    expect(folderLabel('file:///iCloud/Backups', '')).toBe('Backups');
  });

  it('a tree id that is not volume:path → the last readable part of the uri', () => {
    expect(folderLabel('content://com.example.provider/tree/plainfolder', null)).toBe('plainfolder');
  });

  it('Google Drive without a readable name → "Google Drive folder", never the id', () => {
    expect(folderLabel(DRIVE, 'acc=6;doc=encoded=ZEWjKw-Yc2Tl', null)).toBe('Google Drive folder');
    expect(folderLabel(DRIVE, null)).toBe('Google Drive folder');
    // Even when its last part would be readable.
    expect(folderLabel('content://com.google.android.apps.docs.storage/tree/Starter', null)).toBe('Google Drive folder');
  });

  it('another provider with only raw ids → "Chosen folder"', () => {
    expect(folderLabel('content://com.example.provider/tree/x%3Dy%3Bz', null)).toBe('Chosen folder');
    expect(folderLabel('content://com.example.provider/tree/a%2520b', null)).toBe('Chosen folder');
  });

  it('a uri that cannot be decoded is used as it is (no crash)', () => {
    expect(folderLabel('content://com.example.provider/tree/bad%E0%A4%A', null)).toBe('Chosen folder');
    expect(folderLabel('file:///x/100%', null)).toBe('100%');
  });

  it('an empty uri and no name → "Google Drive folder" (nothing to read)', () => {
    expect(folderLabel('', null)).toBe('Google Drive folder');
  });
});

describe('readableFolderLabel (labels saved by an older version)', () => {
  it('a SAF id reads the readable way; a plain name stays', () => {
    expect(readableFolderLabel('primary:Documents')).toBe('Documents');
    expect(readableFolderLabel('primary:')).toBe('Internal storage');
    expect(readableFolderLabel('Starter')).toBe('Starter');
  });

  it('a raw Drive id → "Google Drive folder" (Drive uri or none), "Chosen folder" for another provider', () => {
    expect(readableFolderLabel('acc=6;doc=encoded=abc', DRIVE)).toBe('Google Drive folder');
    expect(readableFolderLabel('acc=6;doc=encoded=abc')).toBe('Google Drive folder');
    expect(readableFolderLabel('acc=6;doc=encoded=abc', null)).toBe('Google Drive folder');
    expect(readableFolderLabel('a%20b', 'content://com.example.provider/tree/x')).toBe('Chosen folder');
  });
});
