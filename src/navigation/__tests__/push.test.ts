import { router } from 'expo-router';

import { once, push, PUSH_GUARD_MS, resetPushGuard } from '../push';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

beforeEach(() => {
  resetPushGuard();
  jest.mocked(router.push).mockClear();
});

it('a second link within the guard time is dropped', () => {
  expect(push('/a' as never, 1000)).toBe(true);
  expect(push('/b' as never, 1000 + PUSH_GUARD_MS - 1)).toBe(false);
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith('/a');
});

it('a link after the guard time goes through', () => {
  expect(push('/a' as never, 1000)).toBe(true);
  expect(push('/b' as never, 1000 + PUSH_GUARD_MS)).toBe(true);
  expect(router.push).toHaveBeenCalledTimes(2);
});

it('one clock for every caller: push and once block each other', () => {
  const go = jest.fn();
  expect(once(go, 5000)).toBe(true);
  expect(push('/a' as never, 5100)).toBe(false);
  expect(once(go, 5200)).toBe(false);
  expect(go).toHaveBeenCalledTimes(1);
});

it('a clock that went back does not lock the screens', () => {
  expect(push('/a' as never, 9000)).toBe(true);
  expect(push('/b' as never, 100)).toBe(true);
});
