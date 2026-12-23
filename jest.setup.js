/**
 * The tabs are built ahead a moment after Home (src/navigation/tabPreload.ts): by the clock, so in the middle of a test on a
 * slow machine. Off by default; its own test uses the real one, screens.test.tsx calls it by hand.
 */
jest.mock('@/navigation/tabPreload', () => ({ ...jest.requireActual('@/navigation/tabPreload'), preloadTabs: jest.fn(() => () => {}) }));
