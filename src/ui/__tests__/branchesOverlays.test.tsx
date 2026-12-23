/**
 * White-box, branch by branch (2026-12-23): dialogs, sheets and the leave guard — the sides src/ui's other tests do not
 * take. Each test names the branch (Overlays.tsx:line) and checks what a person sees or what their tap does.
 * Platform flags are switchable here (`mockIos`): the sheet's body scrolls differently on Android (Overlays:252).
 */
import { usePreventRemove } from 'expo-router';
import { act, useState, type ReactElement } from 'react';
import { BackHandler, Keyboard, StyleSheet, type ViewStyle } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { palettes, ThemeProvider } from '@/theme';

import { Button, ConfirmDialog, DialogCard, DialogLayer, Sheet, Txt, useDiscardGuard } from '..';

let mockIos = true;
jest.mock('../platform', () => ({
  get IS_IOS() {
    return mockIos;
  },
  get IS_ANDROID() {
    return !mockIos;
  },
}));
jest.mock('expo-router', () => ({ usePreventRemove: jest.fn(), useFocusEffect: jest.fn(), useIsFocused: () => true, router: { back: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: unknown }) => children,
  GestureHandlerRootView: ({ children }: { children: unknown }) => children,
  usePanGesture: () => ({}),
}));
const mockWin = { width: 360, height: 640, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ scale: 2, ...mockWin }) }));

const prevent = usePreventRemove as jest.Mock;
let root: Root;
beforeEach(() => {
  jest.useFakeTimers();
  mockIos = true;
  prevent.mockClear();
  jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((() => ({ remove: () => {} })) as unknown as typeof BackHandler.addEventListener);
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = () => act(async () => void jest.advanceTimersByTime(600));
async function show(el: ReactElement) {
  await act(async () => root.render(<ThemeProvider mode="light">{el}</ThemeProvider>));
  await settle();
}
const all = () => root.container.queryAll((n) => typeof n.type === 'string');
const flat = (style: unknown) => (StyleSheet.flatten(style as ViewStyle) ?? {}) as Record<string, unknown>;
function texts(node: TestInstance | string): string[] {
  return typeof node === 'string' ? [node] : node.children.flatMap((c) => texts(c as TestInstance | string));
}
const shown = () => texts(root.container);
const button = (label: string) => all().find((n) => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')!;
const tap = (label: string) => act(async () => button(label).props.onClick());
const modal = () => root.container.queryAll((n) => typeof n.props.onRequestClose !== 'undefined' || n.props.transparent === true)[0]!;
const scrim = () => all().find((n) => n.props.accessible === false && typeof n.props.onClick === 'function' && n.props.importantForAccessibility === 'no')!;

describe('dialogs', () => {
  it('Overlays:60 a warning: red bold line under the body', async () => {
    await show(<DialogCard title="Restore?" body="Replaces your notes." warning="This backup has no photos." confirmLabel="Restore" onCancel={() => {}} onConfirm={() => {}} />);
    const warning = all().find((n) => n.type === 'Text' && texts(n).join('') === 'This backup has no photos.')!;
    expect(flat(warning.props.style).color).toBe(palettes.light.dangerInk);
    expect(shown()).toEqual(['Restore?', 'Replaces your notes.', 'This backup has no photos.', 'Cancel', 'Cancel', 'Restore', 'Restore']);
  });

  it('Overlays:79 a clear layer: no scrim colour, a tap outside still cancels', async () => {
    const cancel = jest.fn();
    await show(
      <DialogLayer clear onCancel={cancel}>
        <Txt>Card</Txt>
      </DialogLayer>,
    );
    expect(flat(scrim().props.style).backgroundColor).toBe('transparent');
    await act(async () => scrim().props.onClick());
    expect(cancel).toHaveBeenCalled();
  });

  it('Overlays:90 busy: Back and a tap outside do nothing while the action runs', async () => {
    const cancel = jest.fn();
    const confirm = jest.fn();
    await show(<ConfirmDialog visible busy title="Deleting…" confirmLabel="Delete" onCancel={cancel} onConfirm={confirm} />);
    expect(modal().props.onRequestClose).toBeUndefined();
    await act(async () => scrim().props.onClick());
    expect(button('Cancel').props.accessibilityState.disabled).toBe(true);
    expect([cancel.mock.calls.length, confirm.mock.calls.length]).toEqual([0, 0]);
  });

  it('Overlays:90 single ("OK" only): Back and a tap outside are the OK, there is no Cancel', async () => {
    const confirm = jest.fn();
    await show(<ConfirmDialog visible single title="Can't open this file" confirmLabel="OK" onCancel={() => {}} onConfirm={confirm} />);
    expect(shown()).not.toContain('Cancel');
    await act(async () => modal().props.onRequestClose());
    await act(async () => scrim().props.onClick());
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('useDiscardGuard', () => {
  function Screen({ dirty, onLeft }: { dirty: boolean; onLeft: () => void }) {
    const guard = useDiscardGuard(dirty);
    return (
      <>
        <Txt>Form</Txt>
        <Button label="Nothing" onPress={() => {}} />
        {guard}
        <Txt>{dirty ? 'dirty' : 'clean'}</Txt>
        <Button label="Left" onPress={onLeft} />
      </>
    );
  }
  const guardOn = () => prevent.mock.calls.at(-1)![0] as boolean;
  const block = () => act(async () => (prevent.mock.calls.at(-1)![1] as (e: { repeat: () => void }) => void)({ repeat: repeatSpy }));
  const repeatSpy = jest.fn();
  beforeEach(() => repeatSpy.mockClear());

  it('Overlays:123 nothing changed: leaving is not stopped, nothing asked', async () => {
    await show(<Screen dirty={false} onLeft={() => {}} />);
    expect(guardOn()).toBe(false);
    expect(shown()).not.toContain('Discard changes?');
  });

  it('Overlays:107/109/123 unsaved changes: Back asks with the default words; Keep editing stays, Discard leaves and turns the guard off', async () => {
    await show(<Screen dirty onLeft={() => {}} />);
    expect(guardOn()).toBe(true);
    await block();
    expect(shown()).toEqual(expect.arrayContaining(['Discard changes?', 'Keep editing', 'Discard']));
    await tap('Keep editing');
    expect(shown()).not.toContain('Discard changes?');
    expect(repeatSpy).not.toHaveBeenCalled();
    await block();
    await tap('Discard');
    expect(repeatSpy).toHaveBeenCalledTimes(1);
    // Still dirty, but leaving: the repeated navigation is not stopped again.
    expect(guardOn()).toBe(false);
  });
});

describe('Sheet', () => {
  function Host({ onClose, dirty }: { onClose: () => void; dirty?: boolean }) {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button label="Hide" onPress={() => setOpen(false)} />
        <Sheet visible={open} title="Pick" onClose={onClose} dirty={dirty}>
          <Txt>Choices</Txt>
        </Sheet>
      </>
    );
  }

  it('Overlays:273 dirty left out: a tap outside closes without asking', async () => {
    const onClose = jest.fn();
    await show(
      <Sheet visible title="Pick" onClose={onClose}>
        <Txt>Choices</Txt>
      </Sheet>,
    );
    await act(async () => all().find((n) => n.props.testID === 'sheet-scrim')!.props.onClick());
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(shown()).not.toContain('Discard changes?');
  });

  it('Overlays:107/109 dirty without own words: asks "Discard changes?" with "Keep editing"', async () => {
    const onClose = jest.fn();
    await show(<Host onClose={onClose} dirty />);
    await act(async () => all().find((n) => n.props.testID === 'sheet-scrim')!.props.onClick());
    await settle();
    expect(shown()).toEqual(expect.arrayContaining(['Discard changes?', 'Keep editing']));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Overlays:194 the screen hides the sheet while it slides away: onClose does not run for the sheet that is gone', async () => {
    const onClose = jest.fn();
    await show(<Host onClose={onClose} />);
    await act(async () => all().find((n) => n.props.testID === 'sheet-scrim')!.props.onClick());
    // Hidden before the slide's end comes back (the jest native driver ends a slide 16 ms later).
    await tap('Hide');
    await settle();
    expect(shown()).not.toContain('Choices');
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'interactive'],
    [false, 'on-drag'],
  ])('Overlays:252 iOS %s: the keyboard goes with the drag of the body (%s)', async (ios, mode) => {
    mockIos = ios;
    await show(
      <Sheet visible title="Pick" onClose={() => {}}>
        <Txt>Choices</Txt>
      </Sheet>,
    );
    expect(all().find((n) => n.type === 'RCTScrollView')!.props.keyboardDismissMode).toBe(mode);
  });
});
