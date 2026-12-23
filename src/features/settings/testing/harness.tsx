/**
 * Behaviour tests of the S-12…S-24 screens: real screens, real hooks and services on an in-memory database, fake files.
 * The native modules are mocked per test file (jest.mock is hoisted there) with the factories of ./mocks.
 */
import { act, type ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { markTablesChanged } from '@/db/useLive';
import { TABLE_NAMES } from '@/db/repos/data';
import { ThemeProvider, type Scheme } from '@/theme';
import { ToastHost } from '@/ui';
import { resetToast } from '@/ui/Toast';

import { resetPushGuard } from '@/navigation/push';
import { win } from './mocks';

let root: Root | null = null;

/** Views answer where they are: a `Menu` opens only once it knows its trigger's place. */
const native = jest.requireActual<{ default: { measureInWindow: jest.Mock } }>('@react-native/jest-preset/jest/MockNativeMethods').default;
const placeViews = () => native.measureInWindow.mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) => cb(300, 100, 48, 48));

export async function render(el: ReactElement, opts: { scheme?: Scheme; width?: number; height?: number; fontScale?: number } = {}): Promise<TestInstance> {
  win.width = opts.width ?? 360;
  win.height = opts.height ?? 800;
  win.fontScale = opts.fontScale ?? 1;
  await unmount();
  resetPushGuard();
  placeViews();
  root = createRoot();
  await act(async () =>
    root!.render(
      <ThemeProvider mode={opts.scheme ?? 'light'}>
        {el}
        <ToastHost />
      </ThemeProvider>,
    ),
  );
  return root.container;
}

export async function unmount(): Promise<void> {
  const r = root;
  root = null;
  if (r) await act(async () => r.unmount());
  resetToast();
}

/** Real time for effects, promises and the 16 ms grouping of live updates. */
export const settle = (ms = 40) => act(async () => void (await new Promise<void>((r) => setTimeout(r, ms))));

/** What the phone's change listener does after a write (better-sqlite3 sends no events). */
export async function written(tables: readonly string[] = TABLE_NAMES): Promise<void> {
  await act(async () => {
    markTablesChanged(tables);
    await new Promise<void>((r) => setTimeout(r, 30));
  });
}

export const flat = (style: unknown) => (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;

const textOf = (n: TestInstance | string): string => (typeof n === 'string' ? n : n.children.map((c) => textOf(c as TestInstance | string)).join(''));

/** Every text on screen, one string per Text. */
export function texts(node: TestInstance): string[] {
  const out: string[] = [];
  const walk = (n: TestInstance | string) => {
    if (typeof n === 'string') return void out.push(n);
    if (n.type === 'Text') {
      const s = textOf(n);
      if (s) out.push(s);
      return;
    }
    n.children.forEach((c) => walk(c as TestInstance | string));
  };
  walk(node);
  return out;
}

const host = (n: TestInstance) => typeof n.type === 'string';
export const allById = (c: TestInstance, id: string) => c.queryAll((n) => host(n) && n.props.testID === id);
export const allByLabel = (c: TestInstance, label: string | RegExp) =>
  c.queryAll((n) => host(n) && (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(String(n.props.accessibilityLabel ?? ''))));
export function byId(c: TestInstance, id: string): TestInstance {
  const n = allById(c, id)[0];
  if (!n) throw new Error(`no testID "${id}" in: ${texts(c).join(' | ')}`);
  return n;
}
export function byLabel(c: TestInstance, label: string | RegExp): TestInstance {
  const n = allByLabel(c, label)[0];
  if (!n) throw new Error(`no label "${label}" in: ${allByLabel(c, /./).map((x) => x.props.accessibilityLabel).join(' | ')}`);
  return n;
}

export const tap = (n: TestInstance) => act(async () => void n.props.onClick?.({ stopPropagation() {}, nativeEvent: {} }));
/** Two taps before anything re-renders. */
export const doubleTap = (n: TestInstance) =>
  act(async () => {
    n.props.onClick?.({ stopPropagation() {}, nativeEvent: {} });
    n.props.onClick?.({ stopPropagation() {}, nativeEvent: {} });
  });
/** Taps after the double-tap guard of the links ran out. */
export const tapLink = (n: TestInstance) => (resetPushGuard(), tap(n));
export const type = (n: TestInstance, text: string) => act(async () => void n.props.onChangeText(text));

/** Anything that can be pressed and says nothing to a screen reader. */
export const silentButtons = (c: TestInstance) => c.queryAll((n) => host(n) && typeof n.props.onClick === 'function' && n.props.accessible !== false && !n.props.accessibilityLabel);

/** Themes × text sizes × widths every screen has to render in. */
export const LOOKS = [
  { scheme: 'light', width: 320, fontScale: 1 },
  { scheme: 'dark', width: 320, fontScale: 2 },
  { scheme: 'light', width: 411, fontScale: 2 },
  { scheme: 'dark', width: 411, fontScale: 1 },
  { scheme: 'light', width: 1280, height: 800, fontScale: 1 },
] as const;
