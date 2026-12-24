import { act } from 'react';
import { Appearance, Text } from 'react-native';
import { createRoot } from 'test-renderer';

import { THEMES, ThemeProvider, resolveScheme, useTheme, withAlpha } from '../ThemeProvider';
import { forceBars, resetForcedBars, useForcedBars } from '../systemBars';
import { firstContentShown, hideSplash, keepSplash, resetSplash } from '../splash';
import { atLeastScale, gridColumns, segmentedLayout, segmentedLayoutMeasured, valueRowStacked } from '../textScale';

const mockSplash = { prevent: 0, hide: 0 };
const mockSplashOptions: unknown[] = [];
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: () => (mockSplash.prevent++, Promise.resolve()),
  hideAsync: () => (mockSplash.hide++, Promise.resolve()),
  setOptions: (o: unknown) => void mockSplashOptions.push(o),
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));

function Probe() {
  const t = useTheme();
  return <Text>{`${t.scheme} ${t.colors.bg}`}</Text>;
}
const shown = (root: ReturnType<typeof createRoot>) => root.container.queryAll((n) => n.type === 'Text')[0]!.children.join('');

describe('theme', () => {
  it('follows the phone; mode forces a subtree; fixed colours are the same in both themes', async () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    const root = createRoot();
    await act(async () => root.render(<ThemeProvider mode="dark"><Probe /></ThemeProvider>));
    expect(shown(root)).toBe('dark #15131F');
    expect(THEMES.light.fixed).toBe(THEMES.dark.fixed);
  });

  it('outside a provider: the phone scheme at render time', () => {
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
    const root = createRoot();
    act(() => root.render(<Probe />));
    expect(shown(root)).toBe('dark #15131F');
  });

  it('withAlpha', () => {
    expect(withAlpha('#FF4F9A', 0.5)).toBe('rgba(255,79,154,0.5)');
    expect(withAlpha('rgba(0,0,0,1)', 0.5)).toBe('rgba(0,0,0,1)');
  });
});

describe('text scale (product.md §5.0: 200 %)', () => {
  it('grids: 2 columns, 1 from 160 % on a phone (Android float tolerance), 3 / 4 on tablets', () => {
    expect(gridColumns(360, 1)).toBe(2);
    expect(gridColumns(320, 1.5)).toBe(2);
    expect(gridColumns(411, 1.5999999)).toBe(1);
    expect(gridColumns(600, 1)).toBe(3);
    expect(gridColumns(1024, 1)).toBe(4);
    expect(gridColumns(1024, 2)).toBe(3);
    expect(atLeastScale(1.2999999, 1.3)).toBe(true);
    expect(valueRowStacked(1.5)).toBe(true);
  });

  it('segmented: a row while every label fits its share, else stacked', () => {
    expect(segmentedLayout(288, 1, 2, 9)).toBe('row'); // All | Favorites on 320 dp
    expect(segmentedLayout(358, 2, 2, 7)).toBe('row'); // Yes | Not yet at 200 % (mockup S-10)
    expect(segmentedLayout(288, 2, 2, 9)).toBe('stack');
    expect(segmentedLayout(288, 2, 1, 30)).toBe('row');
  });

  it('segmented, measured (A005-B119): the widest drawn label + 18 dp against its share of the room less 8 dp', () => {
    expect(segmentedLayout(380, 1, 2, 21)).toBe('stack'); // the guess for "Photos & videos 4,984 | Files 6"
    expect(segmentedLayoutMeasured(380, [165, 48])).toBe('row'); // what it really takes (~165 dp at 100 %)
    expect(segmentedLayoutMeasured(380, [168, 48])).toBe('row'); // exactly the share (186)
    expect(segmentedLayoutMeasured(380, [169, 48])).toBe('stack');
    expect(segmentedLayoutMeasured(380, [330, 96])).toBe('stack'); // the same at 200 %
    expect(segmentedLayoutMeasured(328, [999])).toBe('row'); // one option: nothing to share
  });
});

describe('forced system bars (Trace dark, Lightbox light)', () => {
  afterEach(resetForcedBars);

  it('newest request wins, removing it restores the previous one', () => {
    const seen: (string | null)[] = [];
    function Probe2() {
      seen.push(useForcedBars());
      return null;
    }
    const root = createRoot();
    act(() => root.render(<Probe2 />));
    let offTrace = () => {};
    let offLight = () => {};
    act(() => {
      offTrace = forceBars('dark');
    });
    act(() => {
      offLight = forceBars('light');
    });
    act(() => offLight());
    act(() => offTrace());
    expect(seen.filter((v, i) => i === 0 || v !== seen[i - 1])).toEqual([null, 'dark', 'light', 'dark', null]);
  });
});

describe('splash', () => {
  it('keep / hide run once each', () => {
    resetSplash();
    keepSplash();
    keepSplash();
    hideSplash();
    hideSplash();
    expect(mockSplash).toEqual({ prevent: 1, hide: 1 });
    expect(mockSplashOptions).toEqual([{ duration: 0, fade: false }]);
  });

  it('first content hides the splash at once (no frame wait), once', () => {
    resetSplash();
    const before = mockSplash.hide;
    firstContentShown();
    expect(mockSplash.hide).toBe(before + 1);
    firstContentShown();
    hideSplash();
    expect(mockSplash.hide).toBe(before + 1);
  });
});
