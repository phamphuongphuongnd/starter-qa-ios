/**
 * Jest stand-in for expo-notifications (jest.setup.js mocks the module with `fakeExpoNotifications()`): the permission answer,
 * what is scheduled, channels, the foreground handler, taps. Tests drive it through `expoFake` (reset in beforeEach).
 */
import type { PermissionStatusLike } from '../permissions';

type Scheduled = { identifier: string; content: Record<string, unknown>; trigger: Record<string, unknown> };
type Response = { actionIdentifier: string; notification: { date: number; request: { identifier: string; content: { data?: unknown } } } };

export const DEFAULT_ACTION = 'expo.modules.notifications.actions.DEFAULT';

const fresh = () => ({
  permission: { granted: false, canAskAgain: true, status: 'undetermined' } as PermissionStatusLike,
  /** What the system prompt answers (null = the prompt is dismissed: nothing changes). */
  answer: { granted: true, canAskAgain: true, status: 'granted' } as PermissionStatusLike | null,
  requests: 0,
  /** "Alarms & reminders" (exact alarms) allowed; what the user does on that settings page; times it was opened. */
  exact: false,
  exactAnswer: true,
  exactRequests: 0,
  scheduled: new Map<string, Scheduled>(),
  channels: new Map<string, { name: string; importance: number }>(),
  handler: null as null | { handleNotification: () => Promise<unknown> },
  lastResponse: null as Response | null,
  listeners: new Set<(r: Response) => void>(),
  /** The next call of this name rejects once. */
  failNext: new Set<string>(),
});

export const expoFake = {
  state: fresh(),
  reset() {
    this.state = fresh();
  },
  setPermission(p: Partial<PermissionStatusLike>) {
    this.state.permission = { ...this.state.permission, ...p };
  },
  grant() {
    this.setPermission({ granted: true, canAskAgain: true, status: 'granted' });
  },
  /** A tap delivered to the listener (app running), or kept as the last response (the tap that cold-starts the app). */
  response(url: unknown, id = 'app-note-1', action = DEFAULT_ACTION, date = Date.now()): Response {
    return { actionIdentifier: action, notification: { date, request: { identifier: id, content: { data: url === undefined ? undefined : { url } } } } };
  },
  tap(r: Response) {
    this.state.listeners.forEach((l) => l(r));
  },
  ids() {
    return [...this.state.scheduled.keys()];
  },
};

const maybeFail = (name: string) => {
  if (expoFake.state.failNext.delete(name)) throw new Error(`${name} failed`);
};

export function fakeExpoNotifications() {
  return {
    __esModule: true,
    AndroidImportance: { DEFAULT: 3, HIGH: 4 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    IosAuthorizationStatus: { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
    DEFAULT_ACTION_IDENTIFIER: DEFAULT_ACTION,
    getPermissionsAsync: jest.fn(async () => {
      maybeFail('getPermissionsAsync');
      return { ...expoFake.state.permission };
    }),
    requestPermissionsAsync: jest.fn(async () => {
      maybeFail('requestPermissionsAsync');
      expoFake.state.requests++;
      if (expoFake.state.answer) expoFake.state.permission = { ...expoFake.state.answer };
      return { ...expoFake.state.permission };
    }),
    getExactAlarmPermissionsAsync: jest.fn(async () => {
      maybeFail('getExactAlarmPermissionsAsync');
      return { granted: expoFake.state.exact, canAskAgain: true, status: expoFake.state.exact ? 'granted' : 'denied', expires: 'never' };
    }),
    requestExactAlarmPermissionsAsync: jest.fn(async () => {
      maybeFail('requestExactAlarmPermissionsAsync');
      expoFake.state.exactRequests++;
      expoFake.state.exact = expoFake.state.exactAnswer;
      return { granted: expoFake.state.exact, canAskAgain: true, status: expoFake.state.exact ? 'granted' : 'denied', expires: 'never' };
    }),
    scheduleNotificationAsync: jest.fn(async (req: Scheduled) => {
      maybeFail('scheduleNotificationAsync');
      expoFake.state.scheduled.set(req.identifier, req);
      return req.identifier;
    }),
    cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
      maybeFail('cancelScheduledNotificationAsync');
      expoFake.state.scheduled.delete(id);
    }),
    getAllScheduledNotificationsAsync: jest.fn(async () => {
      maybeFail('getAllScheduledNotificationsAsync');
      return [...expoFake.state.scheduled.values()];
    }),
    setNotificationHandler: jest.fn((h: { handleNotification: () => Promise<unknown> }) => {
      expoFake.state.handler = h;
    }),
    setNotificationChannelAsync: jest.fn(async (id: string, ch: { name: string; importance: number }) => {
      maybeFail('setNotificationChannelAsync');
      expoFake.state.channels.set(id, ch);
      return ch;
    }),
    getLastNotificationResponse: jest.fn(() => expoFake.state.lastResponse),
    clearLastNotificationResponse: jest.fn(() => {
      expoFake.state.lastResponse = null;
    }),
    addNotificationResponseReceivedListener: jest.fn((l: (r: Response) => void) => {
      expoFake.state.listeners.add(l);
      return { remove: () => expoFake.state.listeners.delete(l) };
    }),
  };
}
