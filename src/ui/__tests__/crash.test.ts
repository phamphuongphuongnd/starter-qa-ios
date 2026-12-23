import { clearCrash, installCrashHandler, isCrashed } from '../Crash';

function fakeUtils() {
  const original = jest.fn();
  let handler: (e: unknown, fatal?: boolean) => void = original;
  return {
    original,
    utils: {
      getGlobalHandler: () => handler,
      setGlobalHandler: (h: typeof handler) => {
        handler = h;
      },
    },
    fire: (e: unknown, fatal?: boolean) => handler(e, fatal),
  };
}

afterEach(() => clearCrash());

it('release: a fatal error outside rendering shows the crash screen instead of closing the app; its text is not logged', () => {
  const f = fakeUtils();
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  const off = installCrashHandler(f.utils, false);
  f.fire(new TypeError('Failed query: select … params: 42, "LKS-55612"'), true);
  expect(f.original).not.toHaveBeenCalled();
  expect(isCrashed()).toBe(true);
  expect(errors.mock.calls.flat().join(' ')).not.toContain('LKS-55612');
  errors.mockRestore();
  off();
  clearCrash();
  expect(isCrashed()).toBe(false);
});

it('release: a non-fatal error still goes to React Native; development keeps the red box', () => {
  const f = fakeUtils();
  const off = installCrashHandler(f.utils, false);
  f.fire(new Error('soft'), false);
  expect(f.original).toHaveBeenCalledTimes(1);
  expect(isCrashed()).toBe(false);
  off();
  const g = fakeUtils();
  const off2 = installCrashHandler(g.utils, true);
  g.fire(new Error('dev'), true);
  expect(g.original).toHaveBeenCalledTimes(1);
  expect(isCrashed()).toBe(false);
  off2();
});
