/**
 * The tabs are built ahead a moment after Home (src/navigation/tabPreload.ts): by the clock, so in the middle of a test on a
 * slow machine. Off by default; its own test uses the real one, screens.test.tsx calls it by hand.
 */
jest.mock('@/navigation/tabPreload', () => ({ ...jest.requireActual('@/navigation/tabPreload'), preloadTabs: jest.fn(() => () => {}) }));

/** The system date / time pickers (src/ui/DateField.tsx): a test double that records the Android dialog (src/ui/testing/datePicker.ts). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-community/datetimepicker', () => require('./src/ui/testing/datePicker').datePickerMock());

/** Notifications block (src/notifications): a controllable expo-notifications (`expoFake` in src/notifications/testing/fakeExpo.ts). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('expo-notifications', () => require('./src/notifications/testing/fakeExpo').fakeExpoNotifications());
