/**
 * Branch coverage of src/theme: the cases the app's screens never hit in Jest (Android line scaling chosen at load, the
 * default arguments, a font load error, a theme read outside the provider). Each names the branch (file:line) and what
 * the user sees.
 */
import { act, type ReactElement } from 'react';
import { Appearance, Platform } from 'react-native';
import { createRoot } from 'test-renderer';

const mockFonts: { loaded: boolean; error: Error | null } = { loaded: false, error: null };
jest.mock('expo-font', () => ({ useFonts: () => [mockFonts.loaded, mockFonts.error] }));

/* eslint-disable import/first -- after the mocks */
import { luminance } from '../contrast';
import { useAppFonts } from '../fonts';
import { androidDp, roomyLineHeight } from '../lineRoom';
import { cellBasis, gridColumns, segmentedLayout } from '../textScale';
import { THEMES, useTheme } from '../ThemeProvider';
/* eslint-enable import/first */

function hookValue<T>(hook: () => T): T {
  let v!: T;
  function Probe(): ReactElement | null {
    v = hook();
    return null;
  }
  const root = createRoot();
  act(() => root.render(<Probe />));
  act(() => root.unmount());
  return v;
}

describe('contrast.ts', () => {
  it.each(['#fff', 'red', '#12345g', ''])('contrast.ts:10 true: "%s" is refused with the colour named (a token typo fails the contrast test loudly)', (hex) => {
    expect(() => luminance(hex)).toThrow(`luminance: "${hex}" is not #rrggbb`);
  });
});

describe('fonts.ts — useAppFonts', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => (warn = jest.spyOn(console, 'warn').mockImplementation(() => {})));
  afterEach(() => warn.mockRestore());

  it('fonts.ts:24 false, :25 `loaded` false → `!!error` false: still loading, the splash stays', () => {
    Object.assign(mockFonts, { loaded: false, error: null });
    expect(hookValue(useAppFonts)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('fonts.ts:25 `loaded` true: fonts drawn, the app opens', () => {
    Object.assign(mockFonts, { loaded: true, error: null });
    expect(hookValue(useAppFonts)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it('fonts.ts:24 true, :25 `!!error` true: a font that cannot load still opens the app (system font), with a warning', () => {
    Object.assign(mockFonts, { loaded: false, error: new Error('no file') });
    expect(hookValue(useAppFonts)).toBe(true);
    expect(warn).toHaveBeenCalledWith('[fonts] load failed, using system font');
  });
});

describe('ThemeProvider.tsx — useTheme outside a provider', () => {
  it.each([
    ['light', 'light'],
    [null, 'light'],
  ] as const)('ThemeProvider.tsx:45 false: the phone says %s → the light theme (never a crash)', (phone, scheme) => {
    const get = jest.spyOn(Appearance, 'getColorScheme').mockReturnValue(phone);
    expect(hookValue(useTheme)).toBe(THEMES[scheme]);
    get.mockRestore();
  });
});

describe('lineRoom.ts', () => {
  it('lineRoom.ts:25 true: a size above the last table point keeps the slope of the last segment', () => {
    expect(androidDp(120, 1)).toBeCloseTo(120, 5);
    // At 200 %: 30 sp → 38, 100 sp → 100, so 120 sp → 100 + 20 × 62 / 70.
    expect(androidDp(120, 2)).toBeCloseTo(100 + (20 * 62) / 70, 5);
  });

  it('lineRoom.ts:53 default `maxScale` = 2, default `phone` = the test phone (iOS): the line height is left alone', () => {
    expect(Platform.OS).toBe('ios');
    expect(roomyLineHeight(24, 30, 2)).toBe(30);
  });

  describe('lineRoom.ts:45 — how the phone scales a line, read once at load', () => {
    // A fresh module registry: the Platform object lineRoom reads at load is the one set here.
    const loadOn = (v: number) => {
      let m!: typeof import('../lineRoom');
      jest.isolateModules(() => {
        /* eslint-disable @typescript-eslint/no-require-imports */
        const { Platform: P } = require('react-native') as typeof import('react-native');
        P.OS = 'android';
        Object.defineProperty(P, 'Version', { value: v, configurable: true });
        m = require('../lineRoom');
        /* eslint-enable @typescript-eslint/no-require-imports */
      });
      return m;
    };
    // 21 sp / 28 line at 200 %, capped at 150 %: iOS, old and new Android all differ.
    const args = [21, 28, 2, 1.5] as const;

    it('lineRoom.ts:45 Android 14+ (API 34) → "table": the line follows the non-linear table', () => {
      const m = loadOn(34);
      expect(m.roomyLineHeight(...args)).toBe(roomyLineHeight(...args, 'table'));
      expect(m.roomyLineHeight(...args)).not.toBe(roomyLineHeight(...args, 'linear'));
    });

    it('lineRoom.ts:45 Android 13 (API 33) → "linear": the line scales with the text', () => {
      const m = loadOn(33);
      expect(m.roomyLineHeight(...args)).toBe(roomyLineHeight(...args, 'linear'));
      expect(m.roomyLineHeight(...args)).not.toBe(roomyLineHeight(...args, 'table'));
    });
  });
});

describe('textScale.ts', () => {
  it('textScale.ts:21 true: a tablet (600–839 dp) at 160 %+ text gets 2 columns', () => {
    expect(gridColumns(700, 1.6)).toBe(2);
    expect(gridColumns(700, 1.5999)).toBe(2); // Android's 1.6 read as 1.5999…
    expect(gridColumns(700, 1.5)).toBe(3);
  });

  it('textScale.ts:26 default `base` = 120: a dialog cell asks for 120 dp, more with bigger text, never less', () => {
    expect(cellBasis(1)).toBe(120);
    expect(cellBasis(0.85)).toBe(120);
    expect(cellBasis(1.5)).toBe(180);
  });

  it('textScale.ts:40 default `longest` = 8 letters: 3 options fit a phone at 100 %, stack at 200 %', () => {
    expect(segmentedLayout(328, 1, 3)).toBe('row');
    expect(segmentedLayout(328, 2, 3)).toBe('stack');
  });
});
