/** openOutsideApp (A009 B-46): a link / the phone's Settings resolve when the other screen STARTS, not when the user is back. */
import { AppState } from 'react-native';

import { createLockStore, lockStore } from '../controller';
import { LEAVE_GRACE_MS, openOutsideApp, withLockSuspended, type AppStatePort } from '../outside';

function fakeAppState(initial = 'active') {
  let state = initial;
  const subs = new Set<(s: string) => void>();
  const port: AppStatePort = {
    current: () => state,
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  return {
    port,
    subs,
    set(s: string) {
      state = s;
      subs.forEach((cb) => cb(s));
    },
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('re-exports withLockSuspended for the other blocks', () => {
  expect(typeof withLockSuspended).toBe('function');
});

it('held until the app has left and come back', async () => {
  const store = createLockStore();
  const app = fakeAppState();
  await expect(openOutsideApp(async () => 'opened', { store, appState: app.port, graceMs: 100 })).resolves.toBe('opened');
  expect(store.get().suspended).toBe(1);
  app.set('background');
  jest.advanceTimersByTime(10_000); // away long: the grace timer was dropped
  expect(store.get().suspended).toBe(1);
  app.set('active');
  expect(store.get().suspended).toBe(0);
  expect(app.subs.size).toBe(0);
  app.set('background'); // no longer listening
  app.set('active');
  expect(store.get().suspended).toBe(0);
});

it('the app left before `open` resolved: no grace timer, released on return', async () => {
  const store = createLockStore();
  const app = fakeAppState();
  const p = openOutsideApp(
    async () => {
      app.set('background');
      return 1;
    },
    { store, appState: app.port },
  );
  await p;
  jest.advanceTimersByTime(LEAVE_GRACE_MS * 2);
  expect(store.get().suspended).toBe(1);
  app.set('active');
  expect(store.get().suspended).toBe(0);
});

it('the app never left: released after the grace time (an `inactive` only does not count as back)', async () => {
  const store = createLockStore();
  const app = fakeAppState();
  await openOutsideApp(async () => null, { store, appState: app.port, graceMs: 100 });
  app.set('active'); // never away: not a return
  expect(store.get().suspended).toBe(1);
  jest.advanceTimersByTime(99);
  expect(store.get().suspended).toBe(1);
  jest.advanceTimersByTime(1);
  expect(store.get().suspended).toBe(0);
});

it('the app was already away (open called from the background): released on return', async () => {
  const store = createLockStore();
  const app = fakeAppState('background');
  await openOutsideApp(async () => 0, { store, appState: app.port });
  app.set('active');
  expect(store.get().suspended).toBe(0);
});

it('open fails: released at once, the error passed on; released twice is harmless', async () => {
  const store = createLockStore();
  const app = fakeAppState();
  await expect(openOutsideApp(() => Promise.reject(new Error('no app')), { store, appState: app.port })).rejects.toThrow('no app');
  expect(store.get().suspended).toBe(0);
  expect(app.subs.size).toBe(0);
});

it('open fails late, after the user already came back: released once', async () => {
  const store = createLockStore();
  const app = fakeAppState();
  const p = openOutsideApp(
    async () => {
      app.set('background');
      app.set('active');
      throw new Error('late');
    },
    { store, appState: app.port },
  );
  await expect(p).rejects.toThrow('late');
  expect(store.get().suspended).toBe(0);
  store.dispatch({ type: 'suspend' });
  expect(store.get().suspended).toBe(1); // nothing resumed twice behind our back
});

it('defaults: the app store, the phone AppState, LEAVE_GRACE_MS', async () => {
  const remove = jest.fn();
  const listen = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove } as never);
  const was = AppState.currentState;
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
  await openOutsideApp(async () => 'x');
  expect(lockStore.get().suspended).toBe(1);
  expect(listen).toHaveBeenCalledWith('change', expect.any(Function));
  jest.advanceTimersByTime(LEAVE_GRACE_MS);
  expect(lockStore.get().suspended).toBe(0);
  expect(remove).toHaveBeenCalled();
  Object.defineProperty(AppState, 'currentState', { value: was, configurable: true, writable: true });
  listen.mockRestore();
});

it('defaults: AppState.currentState missing counts as active', async () => {
  const listen = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove() {} } as never);
  const was = AppState.currentState;
  Object.defineProperty(AppState, 'currentState', { value: null, configurable: true, writable: true });
  await openOutsideApp(async () => 'x');
  jest.advanceTimersByTime(LEAVE_GRACE_MS);
  expect(lockStore.get().suspended).toBe(0);
  Object.defineProperty(AppState, 'currentState', { value: was, configurable: true, writable: true });
  listen.mockRestore();
});
