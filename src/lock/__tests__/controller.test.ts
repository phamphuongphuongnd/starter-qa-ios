/** Lock store, leaving on purpose, and the two prompt flows (unlock; confirm before turning App lock on / off). */
import { confirmOwner, createLockStore, lockStore, unlockApp, withLockSuspended, type AuthAdapter, type AuthResult } from '../controller';
import type { AuthCapability } from '../lock';

const TEXT = { prompt: 'Unlock', cancel: 'Cancel' };

function fakeAdapter(cap: AuthCapability, answer: AuthResult = 'success') {
  const calls: string[] = [];
  let suspendedDuringPrompt = -1;
  const adapter: AuthAdapter & { store?: ReturnType<typeof createLockStore> } = {
    capability: async () => (calls.push('capability'), cap),
    authenticate: async (text) => {
      calls.push(`authenticate:${text.prompt}/${text.cancel}`);
      suspendedDuringPrompt = adapter.store?.get().suspended ?? -1;
      return answer;
    },
    cancel: async () => void calls.push('cancel'),
  };
  return { adapter, calls, suspendedDuringPrompt: () => suspendedDuringPrompt };
}

describe('lock store', () => {
  it('notifies on a change only, and stops after unsubscribe', () => {
    const store = createLockStore();
    const l = jest.fn();
    const off = store.subscribe(l);
    store.dispatch({ type: 'unlocked' }); // no change
    expect(l).not.toHaveBeenCalled();
    store.dispatch({ type: 'start', settings: { appLock: true } });
    expect(l).toHaveBeenCalledTimes(1);
    off();
    store.dispatch({ type: 'unlocked' });
    expect(l).toHaveBeenCalledTimes(1);
    expect(store.get().locked).toBe(false);
  });

  it('the app store starts open', () => {
    expect(lockStore.get()).toMatchObject({ locked: false, suspended: 0 });
  });
});

describe('withLockSuspended', () => {
  it('holds the lock off while the sheet is open, also when it throws; the app store by default', async () => {
    const store = createLockStore();
    await expect(withLockSuspended(async () => store.get().suspended, store)).resolves.toBe(1);
    await expect(withLockSuspended(() => Promise.reject(new Error('picker')), store)).rejects.toThrow('picker');
    expect(store.get().suspended).toBe(0);
    await expect(withLockSuspended(async () => lockStore.get().suspended)).resolves.toBe(1);
    expect(lockStore.get().suspended).toBe(0);
  });
});

describe('unlockApp', () => {
  it('success: closes a left-over prompt first, asks while suspended, unlocks', async () => {
    const store = createLockStore();
    store.dispatch({ type: 'start', settings: { appLock: true } });
    const f = fakeAdapter({ biometric: 'fingerprint', deviceSecure: true });
    f.adapter.store = store;
    await expect(unlockApp(f.adapter, TEXT, store)).resolves.toBe('success');
    expect(f.calls).toEqual(['capability', 'cancel', 'authenticate:Unlock/Cancel']);
    expect(f.suspendedDuringPrompt()).toBe(1);
    expect(store.get()).toMatchObject({ locked: false, suspended: 0 });
  });

  it.each(['cancel', 'lockout', 'failed', 'unavailable'] as const)('%s: stays locked', async (answer) => {
    const store = createLockStore();
    store.dispatch({ type: 'start', settings: { appLock: true } });
    await expect(unlockApp(fakeAdapter({ biometric: null, deviceSecure: true }, answer).adapter, TEXT, store)).resolves.toBe(answer);
    expect(store.get().locked).toBe(true);
  });

  it('the screen lock was removed: nothing left to ask → opens without a prompt', async () => {
    const store = createLockStore();
    store.dispatch({ type: 'start', settings: { appLock: true } });
    const f = fakeAdapter({ biometric: null, deviceSecure: false });
    await expect(unlockApp(f.adapter, TEXT, store)).resolves.toBe('no_method');
    expect(f.calls).toEqual(['capability']);
    expect(store.get().locked).toBe(false);
  });

  it('uses the app store by default', async () => {
    lockStore.dispatch({ type: 'start', settings: { appLock: true } });
    await unlockApp(fakeAdapter({ biometric: 'face', deviceSecure: true }).adapter, TEXT);
    expect(lockStore.get().locked).toBe(false);
  });
});

describe('confirmOwner', () => {
  it('ok after the prompt; the prompt answer otherwise; no screen lock → asks nothing', async () => {
    const store = createLockStore();
    await expect(confirmOwner(fakeAdapter({ biometric: 'face', deviceSecure: true }).adapter, TEXT, store)).resolves.toBe('ok');
    await expect(confirmOwner(fakeAdapter({ biometric: 'face', deviceSecure: true }, 'cancel').adapter, TEXT, store)).resolves.toBe('cancel');
    const f = fakeAdapter({ biometric: null, deviceSecure: false });
    await expect(confirmOwner(f.adapter, TEXT)).resolves.toBe('no_screen_lock');
    expect(f.calls).toEqual(['capability']);
    expect(store.get().suspended).toBe(0);
  });
});
