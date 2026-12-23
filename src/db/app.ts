/**
 * The phone's instances: `appDeps` (real database, expo-file-system, clock) for every service call, plus the live hooks
 * the screens read with. Jest imports the repos / services directly with fakes (services/testing/fakes.ts), never this.
 * Hooks re-run their query on a write to the tables they name (useLive; 'use no memo', fact react-compiler-use-no-memo).
 * STARTER: add the app's hooks here (one per screen query).
 */
import { getRandomBytes } from 'expo-crypto';
import { getLocales } from 'expo-localization';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { localDate, type IsoDate } from '@/domain/dates';

import { db } from './client';
import { getNote, listNotes } from './repos/notes';
import { getSettings, type AppSettings } from './repos/settings';
import { expoFileStore, expoImageTools } from './services/native/expoFiles';
import type { AppDeps } from './services/ports';
import type { NoteRow } from './types';
import { useLive } from './useLive';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const appDeps: AppDeps = {
  db,
  files: expoFileStore,
  images: expoImageTools,
  clock: { now: () => new Date() },
  token: () => hex(getRandomBytes(4)),
  region: () => getLocales()[0]?.regionCode ?? null,
};

/** The phone's local day; changes at midnight, when the app comes back, and when the clock or time zone is changed. */
export function useToday(): IsoDate {
  const [today, setToday] = useState(() => localDate(new Date()));
  useEffect(() => {
    // Setting the same string again re-renders nothing.
    const check = () => setToday(localDate(new Date()));
    const timer = setInterval(check, 30_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  return today;
}

export function useSettings(): AppSettings {
  'use no memo';
  return useLive(() => getSettings(db), [], ['settings']);
}

/** STARTER demo: every note, newest first. */
export function useNotes(): NoteRow[] {
  'use no memo';
  return useLive(() => listNotes(db), [], ['notes']);
}

export function useNote(id: number | null): NoteRow | null {
  'use no memo';
  return useLive(() => (id == null ? null : getNote(db, id)), [id], ['notes']);
}
