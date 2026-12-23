/**
 * What the services need from the phone, as plain interfaces: Jest passes fakes (./testing/fakes.ts), the
 * app passes expo-file-system / expo-image-manipulator (./native/*.ts — never imported by Jest).
 */
import type { AppDb } from '@/db/types';

/**
 * Files of the app, by path RELATIVE to the document directory (`photos/n-….jpg`). Synchronous like expo-file-system's
 * File / Directory API.
 */
export interface FileStore {
  exists(path: string): boolean;
  /** Bytes, 0 when missing. */
  size(path: string): number;
  /** Every file under `dir` (recursive) as relative paths; [] when missing. */
  list(dir: string): string[];
  /** Bytes of everything under `dir` in one go, 0 when missing. Asking each file holds up the screen (B-09). */
  dirSize(dir: string): number;
  /**
   * Copies a file the app made elsewhere (camera, picker, cache) into `path` (folders created).
   * Resolves only once the file is completely in place — callers await it before writing the row that points at it
   * (expo-file-system's `move()` is a Promise; not awaiting it lost frames / files, 2D 2026-12-09).
   * The original stays: call the returned function to delete it once the row is written, never before (B-08).
   */
  importFile(fromUri: string, path: string): Promise<() => void>;
  /** A small text file (the delete-all mark, the restore journal); null when missing or unreadable. */
  readText(path: string): string | null;
  /** Writes a small text file before returning (synchronous). Throws when it can't (phone full). */
  writeText(path: string, text: string): void;
  /** Missing is fine. */
  deleteFile(path: string): void;
  /** Missing is fine. */
  deleteDir(path: string): void;
  /** Absolute file:// uri of a relative path (for Image / Video / share). */
  uri(path: string): string;
  /** Free space on the phone (bytes). */
  freeBytes(): number;
}

export interface ImageTools {
  /** 512 px JPEG thumbnail of a photo in the app (relative paths). false = couldn't (the grid shows the photo itself). */
  makeThumb(fromPath: string, toPath: string, maxEdge: number): Promise<boolean>;
}

export interface Clock {
  now(): Date;
}

/** Everything a service call needs. */
export interface AppDeps {
  db: AppDb;
  files: FileStore;
  images: ImageTools;
  clock: Clock;
  /** A short random token for file names (no two saves collide). */
  token(): string;
  /** The phone's ISO country; null = unknown. */
  region(): string | null;
}
