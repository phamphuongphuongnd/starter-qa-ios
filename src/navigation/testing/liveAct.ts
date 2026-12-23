import { act as reactAct } from 'react';

/**
 * `act` for tests that share one root, router or database. Jest only stops WAITING for a test that ran out of time: its
 * code goes on, taps and navigates in the screen of the next test and leaves React's act queue open, so one slow test
 * fails every test after it (41 of them in screens.test.tsx, 2026-12-16). With this `act` a test that is over stops at the
 * step it is in, and only that test is red.
 *
 *   import { act, endTest } from '@/navigation/testing/liveAct';
 *   afterEach(async () => { await endTest(); …unmount });
 *
 * Every wait of the test body must go through it (a timer: `act(async () => new Promise((r) => setTimeout(r, 50)))`).
 */
let test = 0;
let running: Promise<unknown> = Promise.resolve();

export async function act(step: () => Promise<void>): Promise<void> {
  const mine = test;
  const done = Promise.resolve(reactAct(step));
  running = done.catch(() => {});
  try {
    await done;
  } finally {
    // The test this step belongs to is over: never go on to its next line.
    if (mine !== test) await new Promise(() => {});
  }
}

/** First thing in afterEach: ends the test; a step still running is finished, not cut. */
export async function endTest(): Promise<void> {
  test++;
  await running;
}
