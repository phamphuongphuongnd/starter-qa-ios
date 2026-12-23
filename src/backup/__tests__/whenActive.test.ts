/** @jest-environment node */
import { runWhenActive, type AppStateLike } from '../whenActive';

/**
 * A008 B-76 / A010: the Android background task never runs offline, so the weekly backup also runs whenever the app
 * comes back to the front. Every branch of src/backup/whenActive.ts runs both ways.
 */
function fakeAppState() {
  const listeners = new Set<(s: string) => void>();
  const appState: AppStateLike = {
    addEventListener: (_t, l) => {
      listeners.add(l);
      return { remove: () => listeners.delete(l) };
    },
  };
  return { appState, emit: (s: string) => listeners.forEach((l) => l(s)), count: () => listeners.size };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('runWhenActive', () => {
  it('runs on "active" only (background, inactive, unknown do nothing)', () => {
    const a = fakeAppState();
    const run = jest.fn(() => Promise.resolve());
    runWhenActive(run, a.appState);
    for (const s of ['background', 'inactive', 'unknown', 'extension']) a.emit(s);
    expect(run).not.toHaveBeenCalled();
    a.emit('active');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('one run at a time: "active" again while it runs is ignored; after it ends it runs again', async () => {
    const a = fakeAppState();
    let finish: () => void = () => {};
    const run = jest.fn(() => new Promise<void>((r) => (finish = r)));
    runWhenActive(run, a.appState);
    a.emit('active');
    a.emit('background');
    a.emit('active');
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await settle();
    a.emit('active');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a failing run is swallowed (no unhandled rejection) and does not block the next one', async () => {
    const a = fakeAppState();
    const run = jest.fn(() => Promise.reject(new Error('folder gone')));
    runWhenActive(run, a.appState);
    a.emit('active');
    await settle();
    a.emit('active');
    await settle();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('the returned function unsubscribes: later "active" never runs', () => {
    const a = fakeAppState();
    const run = jest.fn(() => Promise.resolve());
    const stop = runWhenActive(run, a.appState);
    expect(a.count()).toBe(1);
    stop();
    expect(a.count()).toBe(0);
    a.emit('active');
    expect(run).not.toHaveBeenCalled();
  });
});
