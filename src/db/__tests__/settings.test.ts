/** @jest-environment node */
import { getSetting, updateSettings } from '../repos/settings';
import { rawRun } from '../raw';
import { makeTestDb } from '../testing/testDb';

describe('settings (first-open flag)', () => {
  it('defaults to not onboarded, keeps what is written', () => {
    const db = makeTestDb();
    expect(getSetting(db, 'onboarded')).toBe(false);
    updateSettings(db, { onboarded: true });
    expect(getSetting(db, 'onboarded')).toBe(true);
    updateSettings(db, { onboarded: false });
    expect(getSetting(db, 'onboarded')).toBe(false);
  });

  it('an unreadable or wrong-type value reads as the default', () => {
    const db = makeTestDb();
    rawRun(db, 'insert into "settings" ("key", "value") values (?, ?)', ['onboarded', '{broken']);
    expect(getSetting(db, 'onboarded')).toBe(false);
    rawRun(db, 'update "settings" set "value" = ?', ['"yes"']);
    expect(getSetting(db, 'onboarded')).toBe(false);
  });
});
