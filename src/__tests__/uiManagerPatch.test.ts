/**
 * patches/react-native+0.88.1.patch (cold start, 2026-12-10): BridgelessUIManager no longer builds the UIManager
 * constants of every view manager at module load. Before the patch, importing UIManager cost 1 full-constants call
 * (every eager view manager) + 48 getConstantsForViewManager calls (one per lazy view manager, through the
 * `{...UIManagerImpl}` spread in UIManager.js) — ~120 ms of JS thread on an emulator, before index.ts ran.
 * If this fails after an npm install / RN upgrade: the patch did not apply (postinstall) or must be redone.
 */
type G = typeof globalThis & Record<string, unknown>;
const g = globalThis as G;

describe('react-native UIManager patch (no eager view manager constants)', () => {
  let full: jest.Mock;
  let perView: jest.Mock;

  beforeEach(() => {
    jest.resetModules();
    full = jest.fn(() => ({ RCTView: { from: 'full' }, ViewManagerNames: ['RNSVGPath'], LazyViewManagersEnabled: true }));
    perView = jest.fn((name: string) => ({ from: 'perView', name }));
    g.RN$LegacyInterop_UIManager_getConstants = full;
    g.RN$LegacyInterop_UIManager_getConstantsForViewManager = perView;
    g.RN$LegacyInterop_UIManager_getDefaultEventTypes = jest.fn(() => ({}));
    jest.doMock('react-native/Libraries/Utilities/Platform', () => ({
      __esModule: true,
      default: { OS: 'android', select: (o: Record<string, unknown>) => o.android },
    }));
  });

  afterEach(() => {
    delete g.RN$LegacyInterop_UIManager_getConstants;
    delete g.RN$LegacyInterop_UIManager_getConstantsForViewManager;
    delete g.RN$LegacyInterop_UIManager_getDefaultEventTypes;
  });

  // A fresh module per test (after jest.resetModules + the globals above): a static import would load it once.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const load = () => require('react-native/Libraries/ReactNative/BridgelessUIManager').default;

  it('importing it (and spreading it like UIManager.js) calls no native constants', () => {
    const ui = load();
    void { ...ui };
    expect(full).not.toHaveBeenCalled();
    expect(perView).not.toHaveBeenCalled();
  });

  it('getViewManagerConfig asks native for that one view manager only, once', () => {
    const ui = load();
    expect(ui.getViewManagerConfig('RNSScreen')).toEqual({ from: 'perView', name: 'RNSScreen' });
    ui.getViewManagerConfig('RNSScreen');
    expect(perView).toHaveBeenCalledTimes(1);
    expect(full).not.toHaveBeenCalled();
  });

  it('getConstants() still returns the full map (built once) and then serves view configs from it', () => {
    const ui = load();
    expect(ui.getConstants().ViewManagerNames).toEqual(['RNSVGPath']);
    ui.getConstants();
    expect(full).toHaveBeenCalledTimes(1);
    expect(ui.getViewManagerConfig('RCTView')).toEqual({ from: 'full' });
    expect(perView).not.toHaveBeenCalled();
  });
});
