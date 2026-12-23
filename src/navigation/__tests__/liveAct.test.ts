import { act, endTest } from '../testing/liveAct';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

it('a test that is over stops at its step, the step itself is finished first, the next test goes on', async () => {
  const log: string[] = [];
  const slow = (async () => {
    await act(async () => {
      await wait(40);
      log.push('slow: step');
    });
    log.push('slow: next line');
  })();
  void slow;
  await endTest();
  log.push('cleanup');
  await act(async () => wait(1));
  log.push('next test');
  await wait(30);
  expect(log).toEqual(['slow: step', 'cleanup', 'next test']);
});

it('an error in a step reaches its own test, not the next one', async () => {
  const fail = () => act(async () => Promise.reject(new Error('boom')));
  await expect(fail()).rejects.toThrow('boom');
  const over = jest.fn();
  void fail().then(over, over);
  await endTest();
  await wait(10);
  expect(over).not.toHaveBeenCalled();
});
