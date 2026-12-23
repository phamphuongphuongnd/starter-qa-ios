/**
 * STARTER BB-93: the phone's text size changed while the app is open → the app root lays every open screen out again
 * (Fabric re-measures the text only on a layout pass), without remounting anything (an unsaved form stays).
 */
import { act, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

const mockWin = { width: 360, height: 800, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ ...mockWin }) }));
jest.mock('@/theme/fonts', () => ({ ...jest.requireActual('@/theme/fonts'), useAppFonts: () => true }));
jest.mock('@/theme/systemBars', () => ({ ...jest.requireActual('@/theme/systemBars'), SystemBars: () => null, useAppNightMode: () => {} }));
jest.mock('@/theme/splash', () => ({ ...jest.requireActual('@/theme/splash'), hideSplash: () => {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));

/* eslint-disable import/first -- after the mocks */
import { AppRoot } from '@/ui/AppRoot';

import { RELAYOUT_DELAYS_MS, relayoutStyle, requestRelayout, useFontScaleRelayout, useRelayoutEpoch } from '../fontScaleRelayout';
/* eslint-enable import/first */

let root: Root;
beforeEach(() => {
  jest.useFakeTimers();
  mockWin.fontScale = 1;
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const LAST = RELAYOUT_DELAYS_MS[RELAYOUT_DELAYS_MS.length - 1]!;

function Probe(): ReactElement {
  useFontScaleRelayout();
  return <Text testID="epoch">{String(useRelayoutEpoch())}</Text>;
}
const draw = (el: ReactElement) => act(async () => root.render(el));
/** The relayout count Probe drew last. */
const seenNow = () => Number(root.container.queryAll((n) => n.props.testID === 'epoch')[0]!.children.join(''));

describe('useFontScaleRelayout', () => {
  it('first render and redraws at the same text size: no relayout', async () => {
    await draw(<Probe />);
    const start = seenNow();
    await wait(LAST + 10);
    await draw(<Probe />);
    await wait(LAST + 10);
    expect(seenNow()).toBe(start);
  });

  it('a new text size: one relayout at once, then one at each later delay (the JS value and the native size come in either order)', async () => {
    await draw(<Probe />);
    const start = seenNow();
    mockWin.fontScale = 2;
    await draw(<Probe />);
    await wait(0);
    expect(seenNow()).toBe(start + 1);
    await wait(RELAYOUT_DELAYS_MS[1]!);
    expect(seenNow()).toBe(start + 2);
    await wait(LAST);
    expect(seenNow()).toBe(start + RELAYOUT_DELAYS_MS.length);
    await wait(5000);
    expect(seenNow()).toBe(start + RELAYOUT_DELAYS_MS.length); // no more after the last delay
  });

  it('changed again before the last relayout: the old schedule is dropped, the new one runs in full', async () => {
    await draw(<Probe />);
    const start = seenNow();
    mockWin.fontScale = 1.3;
    await draw(<Probe />);
    await wait(0); // +1
    mockWin.fontScale = 2;
    await draw(<Probe />);
    await wait(LAST + 10);
    expect(seenNow()).toBe(start + 1 + RELAYOUT_DELAYS_MS.length);
  });

  it('requestRelayout can be cancelled', async () => {
    await draw(<Probe />);
    const start = seenNow();
    act(() => requestRelayout()());
    await wait(LAST + 10);
    expect(seenNow()).toBe(start);
  });
});

describe('relayoutStyle', () => {
  it('differs from one relayout to the next and never changes what is drawn (minWidth 0 on a flex: 1 view)', () => {
    expect(relayoutStyle(0)).toBeUndefined();
    expect(relayoutStyle(1)).toEqual({ minWidth: 0 });
    expect(relayoutStyle(2)).toBeUndefined();
    expect(relayoutStyle(3)).toEqual({ minWidth: 0 });
  });
});

describe('AppRoot', () => {
  let mounts = 0;
  function Draft(): ReactElement {
    const [text] = useState(() => {
      mounts += 1;
      return 'unsaved draft';
    });
    return <Text>{text}</Text>;
  }
  const rootStyle = () => {
    const v = root.container.queryAll((n) => n.props.testID === 'app-root')[0]!;
    return Object.assign({}, ...[v.props.style].flat(Infinity).filter(Boolean)) as Record<string, unknown>;
  };
  const app = () => (
    <AppRoot ready>
      <View>
        <Draft />
      </View>
    </AppRoot>
  );

  it('BB-93: a text-size change re-lays the root out on every relayout; the screen below is not mounted again (the draft stays)', async () => {
    await draw(app());
    const before = rootStyle().minWidth;
    expect(mounts).toBe(1);
    mockWin.fontScale = 2;
    await draw(app());
    await wait(0);
    const after1 = rootStyle().minWidth;
    expect(after1).not.toBe(before);
    await wait(RELAYOUT_DELAYS_MS[1]!);
    expect(rootStyle().minWidth).toBe(before);
    await wait(LAST);
    expect(rootStyle().minWidth).toBe(after1);
    expect(mounts).toBe(1);
    expect(root.container.queryAll((n) => n.type === 'Text').map((n) => n.children.join(''))).toContain('unsaved draft');
  });
});
